import { randomBytes, randomUUID } from "crypto";
import { isSiteAdminUserId, parseSiteAdminUserIds } from "../auth/siteAdmin";
import type { AuthUser } from "../domain/types";
import {
  HttpError,
  PART_TRANSFER_TOPIC_ID,
  PART_TRANSFER_TOPIC_TITLE,
  type ClaimedPart,
  type EventRecord,
  type Invite,
  type Membership,
  type PartClaimInput,
  type PushSubscriptionRecord,
  type Role,
  type Song,
  type UserProfile,
} from "../domain/types";
import { getVapidConfig, hashEndpoint, parsePushSubscriptionBody, sendMentionPushes } from "../push/webPush";
import {
  addMinutesToClock,
  emailsEqual,
  eventEndMs,
  parseClockTime,
  isJoinUnlocked,
  isManagerRole,
  normalizeTitle,
  parseDisplayName,
  parseEmail,
  parseEventInput,
  parsePartClaims,
  parseSongInput,
  parseSongUpdate,
  partKey,
  partLabel,
} from "../domain/text";
import type { Store } from "../store/types";

export interface MeView extends UserProfile {
  siteAdmin: boolean;
}

export interface EventView extends EventRecord {
  myRole: Role;
  isPast: boolean;
  memberCount: number;
}

export interface EventSummary {
  id: string;
  title: string;
  date: string;
  openTime: string;
  startTime: string;
  endTime: string;
  venueName: string;
  myRole: Role;
  isPast: boolean;
  memberCount: number;
}

export interface ParticipantView {
  userId: string;
  displayName: string;
  role: Role;
  joinedAt: string;
  email?: string;
}

export interface InviteView {
  token: string;
  createdAt: string;
  expiresAt: string | null;
  maxUses: number | null;
  useCount: number;
  revokedAt: string | null;
  emailRestriction: string | null;
  active: boolean;
}

export interface InvitePreview {
  token: string;
  emailRestriction: string | null;
  emailAllowed: boolean;
  alreadyJoined: boolean;
  full: boolean;
  isPast: boolean;
  expiresAt: string | null;
  organizerName: string;
  memberCount: number;
  event: Omit<EventRecord, "organizerId" | "status" | "createdAt" | "updatedAt">;
}

const ROLE_RANK: Record<Role, number> = { organizer: 0, "co-organizer": 1, participant: 2 };

function sortSongs(songs: Song[]): Song[] {
  return [...songs].sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
}

export class JamService {
  private readonly siteAdminUserIds: ReadonlySet<string>;

  constructor(
    private readonly store: Store,
    private readonly now: () => Date = () => new Date(),
    siteAdminUserIds?: Iterable<string> | string,
  ) {
    if (typeof siteAdminUserIds === "string") {
      this.siteAdminUserIds = parseSiteAdminUserIds(siteAdminUserIds);
    } else if (siteAdminUserIds) {
      this.siteAdminUserIds = new Set([...siteAdminUserIds].map((id) => id.trim()).filter(Boolean));
    } else {
      this.siteAdminUserIds = parseSiteAdminUserIds(process.env.SITE_ADMIN_USER_IDS);
    }
  }

  private clock = 0;

  private isSiteAdmin(userId: string): boolean {
    return isSiteAdminUserId(userId, this.siteAdminUserIds);
  }

  private toMe(user: UserProfile): MeView {
    return { ...user, siteAdmin: this.isSiteAdmin(user.id) };
  }

  private iso(): string {
    this.clock += 1;
    return new Date(this.now().getTime() + this.clock).toISOString();
  }

  private isPast(event: { date: string; startTime: string; endTime: string }): boolean {
    return eventEndMs(event) < this.now().getTime();
  }

  private assertMutable(event: EventRecord): void {
    if (event.status === "deleted") throw new HttpError(404, "セッションが見つかりません", "not_found");
    if (this.isPast(event)) throw new HttpError(409, "終了したセッションは変更できません", "past");
  }

  private async ensureUser(auth: AuthUser): Promise<UserProfile> {
    const existing = await this.store.getUser(auth.id);
    if (existing) {
      if (auth.email && existing.email !== auth.email) {
        existing.email = auth.email;
        existing.updatedAt = this.iso();
        await this.store.upsertUser(existing);
      }
      return existing;
    }
    const created: UserProfile = {
      id: auth.id,
      email: auth.email,
      displayName: auth.name || (auth.email.includes("@") ? auth.email.split("@")[0] : "") || "ユーザー",
      updatedAt: this.iso(),
    };
    await this.store.upsertUser(created);
    return created;
  }

  private async requireActiveEvent(eventId: string): Promise<EventRecord> {
    const event = await this.store.getEvent(eventId);
    if (!event || event.status === "deleted") throw new HttpError(404, "セッションが見つかりません", "not_found");
    return event;
  }

  private async requireMember(eventId: string, userId: string): Promise<{ event: EventRecord; membership: Membership }> {
    const event = await this.requireActiveEvent(eventId);
    const membership = await this.store.getMembership(eventId, userId);
    if (membership) {
      if (this.isSiteAdmin(userId) && membership.role !== "organizer") {
        return { event, membership: { ...membership, role: "organizer" } };
      }
      return { event, membership };
    }
    if (!this.isSiteAdmin(userId)) throw new HttpError(404, "セッションが見つかりません", "not_found");
    const user = await this.store.getUser(userId);
    return {
      event,
      membership: {
        eventId,
        userId,
        role: "organizer",
        email: user?.email ?? "",
        displayName: user?.displayName ?? "サイト管理者",
        joinedAt: event.createdAt,
      },
    };
  }

  private requireManager(membership: Membership): void {
    if (!isManagerRole(membership.role)) throw new HttpError(403, "この操作は管理者だけができます", "forbidden");
  }

  private requireOrganizer(membership: Membership): void {
    if (membership.role !== "organizer") throw new HttpError(403, "この操作は主催者だけができます", "forbidden");
  }

  private async memberCount(eventId: string): Promise<number> {
    const members = await this.store.listMembershipsByEvent(eventId);
    return members.length;
  }

  private async toView(event: EventRecord, myRole: Role): Promise<EventView> {
    return {
      ...event,
      myRole,
      isPast: this.isPast(event),
      memberCount: await this.memberCount(event.id),
    };
  }

  private toSummary(view: EventView): EventSummary {
    return {
      id: view.id,
      title: view.title,
      date: view.date,
      openTime: view.openTime,
      startTime: view.startTime,
      endTime: view.endTime,
      venueName: view.venueName,
      myRole: view.myRole,
      isPast: view.isPast,
      memberCount: view.memberCount,
    };
  }

  private inviteActive(invite: Invite): boolean {
    if (invite.revokedAt) return false;
    if (invite.expiresAt && Date.parse(invite.expiresAt) <= this.now().getTime()) return false;
    if (invite.maxUses !== null && invite.useCount >= invite.maxUses) return false;
    return true;
  }

  private async requireLiveInvite(token: string): Promise<{ invite: Invite; event: EventRecord }> {
    const invite = await this.store.getInvite(token);
    if (!invite || !this.inviteActive(invite)) throw new HttpError(404, "招待が見つかりません", "not_found");
    const event = await this.store.getEvent(invite.eventId);
    if (!event || event.status === "deleted") throw new HttpError(404, "招待が見つかりません", "not_found");
    return { invite, event };
  }

  private applyClaims(song: Song, user: UserProfile, claims: PartClaimInput[]): void {
    for (const claim of claims) {
      const key = partKey(claim.part, claim.otherLabel ?? null);
      const index = song.parts.findIndex((part) => partKey(part.part, part.otherLabel) === key);
      const next: ClaimedPart = {
        part: claim.part,
        otherLabel: claim.part === "Other" ? (claim.otherLabel ?? "").trim() : null,
        userId: user.id,
        displayName: user.displayName,
        transferable: Boolean(claim.transferable),
        claimedAt: this.iso(),
      };
      if (index < 0) {
        song.parts.push(next);
        continue;
      }
      const current = song.parts[index];
      if (current.userId === user.id) {
        current.transferable = Boolean(claim.transferable);
        current.displayName = user.displayName;
        continue;
      }
      throw new HttpError(
        409,
        current.transferable
          ? `${partLabel(claim.part, claim.otherLabel)}は譲渡可能です。掲示板で相談してください`
          : `${partLabel(claim.part, claim.otherLabel)}はすでに埋まっています`,
        "part_taken",
      );
    }
  }

  private assertNoDuplicate(songs: Song[], title: string, exceptId?: string): void {
    const norm = normalizeTitle(title);
    const existing = songs.find(
      (song) => song.id !== exceptId && song.status !== "declined" && normalizeTitle(song.title) === norm,
    );
    if (existing) {
      throw new HttpError(409, "すでに希望曲としてリストアップされています", "duplicate", {
        existingSongId: existing.id,
      });
    }
  }

  async getMe(auth: AuthUser): Promise<MeView> {
    return this.store.transaction(async () => this.toMe(await this.ensureUser(auth)));
  }

  async updateDisplayName(auth: AuthUser, displayNameRaw: unknown): Promise<MeView> {
    return this.store.transaction(async () => {
      const displayName = parseDisplayName(displayNameRaw);
      const user = await this.ensureUser(auth);
      user.displayName = displayName;
      user.updatedAt = this.iso();
      await this.store.upsertUser(user);
      const memberships = await this.store.listMembershipsByUser(auth.id);
      for (const membership of memberships) {
        membership.displayName = displayName;
        await this.store.upsertMembership(membership);
        const songs = await this.store.listSongs(membership.eventId);
        for (const song of songs) {
          let changed = false;
          if (song.createdBy === auth.id && song.createdByName !== displayName) {
            song.createdByName = displayName;
            changed = true;
          }
          for (const part of song.parts) {
            if (part.userId === auth.id && part.displayName !== displayName) {
              part.displayName = displayName;
              changed = true;
            }
          }
          if (changed) {
            song.updatedAt = this.iso();
            await this.store.upsertSong(song);
          }
        }
      }
      return this.toMe(user);
    });
  }

  async listEvents(auth: AuthUser, includePast: boolean): Promise<{ organizing: EventSummary[]; participating: EventSummary[] }> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const organizing: EventSummary[] = [];
      const participating: EventSummary[] = [];
      const byDate = (a: EventSummary, b: EventSummary) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime);

      if (this.isSiteAdmin(auth.id)) {
        for (const event of await this.store.listEvents()) {
          if (event.status === "deleted") continue;
          if (this.isPast(event) && !includePast) continue;
          organizing.push(this.toSummary(await this.toView(event, "organizer")));
        }
        organizing.sort(byDate);
        return { organizing, participating };
      }

      const memberships = await this.store.listMembershipsByUser(auth.id);
      for (const membership of memberships) {
        const event = await this.store.getEvent(membership.eventId);
        if (!event || event.status === "deleted") continue;
        const past = this.isPast(event);
        if (past && !includePast) continue;
        const summary = this.toSummary(await this.toView(event, membership.role));
        if (isManagerRole(membership.role)) organizing.push(summary);
        else participating.push(summary);
      }
      organizing.sort(byDate);
      participating.sort(byDate);
      return { organizing, participating };
    });
  }

  async getEvent(auth: AuthUser, eventId: string): Promise<EventView> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      return this.toView(event, membership.role);
    });
  }

  async createEvent(auth: AuthUser, body: unknown): Promise<EventView> {
    return this.store.transaction(async () => {
      const user = await this.ensureUser(auth);
      const input = parseEventInput(body, { now: this.now() });
      const timestamp = this.iso();
      const event: EventRecord = {
        id: randomUUID(),
        ...input,
        organizerId: user.id,
        estimatedSongMinutes: input.estimatedSongMinutes ?? 10,
        status: "active",
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      const membership: Membership = {
        eventId: event.id,
        userId: user.id,
        role: "organizer",
        email: user.email,
        displayName: user.displayName,
        joinedAt: timestamp,
      };
      await this.store.upsertEvent(event);
      await this.store.upsertMembership(membership);
      await this.ensureTransferTopic(event.id, user);
      return this.toView(event, "organizer");
    });
  }

  async updateEvent(auth: AuthUser, eventId: string, body: unknown): Promise<EventView> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      this.requireManager(membership);
      this.assertMutable(event);
      const input = parseEventInput(body, { allowPast: true, now: this.now() });
      const updated: EventRecord = {
        ...event,
        ...input,
        estimatedSongMinutes: input.estimatedSongMinutes ?? event.estimatedSongMinutes ?? 10,
        updatedAt: this.iso(),
      };
      await this.store.upsertEvent(updated);
      return this.toView(updated, membership.role);
    });
  }

  async deleteEvent(auth: AuthUser, eventId: string): Promise<void> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      try {
        this.requireOrganizer(membership);
      } catch {
        throw new HttpError(403, "削除できるのは主催者だけです", "forbidden");
      }
      event.status = "deleted";
      event.updatedAt = this.iso();
      await this.store.upsertEvent(event);
    });
  }

  async listParticipants(auth: AuthUser, eventId: string): Promise<ParticipantView[]> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { membership } = await this.requireMember(eventId, auth.id);
      const manager = isManagerRole(membership.role);
      const members = await this.store.listMembershipsByEvent(eventId);
      return members
        .sort((a, b) => ROLE_RANK[a.role] - ROLE_RANK[b.role] || a.displayName.localeCompare(b.displayName, "ja"))
        .map((item) => ({
          userId: item.userId,
          displayName: item.displayName,
          role: item.role,
          joinedAt: item.joinedAt,
          ...(manager ? { email: item.email } : {}),
        }));
    });
  }

  async setParticipantRole(auth: AuthUser, eventId: string, userId: string, roleRaw: unknown): Promise<void> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      this.assertMutable(event);
      try {
        this.requireOrganizer(membership);
      } catch {
        throw new HttpError(403, "共同管理者の変更は主催者だけができます", "forbidden");
      }
      if (roleRaw !== "co-organizer" && roleRaw !== "participant") {
        throw new HttpError(400, "役割は共同管理者か参加者を選んでください", "validation");
      }
      if (userId === auth.id) throw new HttpError(400, "自分の役割は変更できません", "validation");
      const target = await this.store.getMembership(eventId, userId);
      if (!target) throw new HttpError(404, "参加者が見つかりません", "not_found");
      if (target.role === "organizer") throw new HttpError(400, "主催者の役割は変更できません", "validation");
      target.role = roleRaw;
      await this.store.upsertMembership(target);
    });
  }

  async removeParticipant(auth: AuthUser, eventId: string, userId: string): Promise<void> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      this.assertMutable(event);
      const target = await this.store.getMembership(eventId, userId);
      if (!target) throw new HttpError(404, "参加者が見つかりません", "not_found");
      if (target.role === "organizer") throw new HttpError(400, "主催者は外せません", "validation");
      const self = userId === auth.id;
      if (self) {
        await this.store.deleteMembership(eventId, userId);
        return;
      }
      if (membership.role === "organizer") {
        await this.store.deleteMembership(eventId, userId);
        return;
      }
      if (membership.role === "co-organizer" && target.role === "participant") {
        await this.store.deleteMembership(eventId, userId);
        return;
      }
      throw new HttpError(403, "この参加者を外す権限がありません", "forbidden");
    });
  }

  async createInvite(
    auth: AuthUser,
    eventId: string,
    body: unknown,
  ): Promise<InviteView> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      this.requireManager(membership);
      this.assertMutable(event);
      const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
      let expiresAt: string | null = null;
      if (raw.expiresInDays !== undefined && raw.expiresInDays !== null && raw.expiresInDays !== "") {
        if (typeof raw.expiresInDays !== "number" || !Number.isInteger(raw.expiresInDays) || raw.expiresInDays < 1 || raw.expiresInDays > 60) {
          throw new HttpError(400, "有効期限は1〜60日で指定してください", "validation");
        }
        expiresAt = new Date(this.now().getTime() + raw.expiresInDays * 86_400_000).toISOString();
      }
      let maxUses: number | null = null;
      if (raw.maxUses !== undefined && raw.maxUses !== null && raw.maxUses !== "") {
        if (typeof raw.maxUses !== "number" || !Number.isInteger(raw.maxUses) || raw.maxUses < 1 || raw.maxUses > 30) {
          throw new HttpError(400, "使用回数の上限は1〜30です", "validation");
        }
        maxUses = raw.maxUses;
      }
      const emailRestriction = parseEmail(raw.email);
      const invite: Invite = {
        token: randomBytes(24).toString("base64url"),
        eventId,
        createdBy: auth.id,
        createdAt: this.iso(),
        expiresAt,
        maxUses,
        useCount: 0,
        revokedAt: null,
        emailRestriction,
      };
      await this.store.upsertInvite(invite);
      return this.toInviteView(invite);
    });
  }

  private toInviteView(invite: Invite): InviteView {
    return {
      token: invite.token,
      createdAt: invite.createdAt,
      expiresAt: invite.expiresAt,
      maxUses: invite.maxUses,
      useCount: invite.useCount,
      revokedAt: invite.revokedAt,
      emailRestriction: invite.emailRestriction,
      active: this.inviteActive(invite),
    };
  }

  async listInvites(auth: AuthUser, eventId: string): Promise<InviteView[]> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { membership } = await this.requireMember(eventId, auth.id);
      const manager = isManagerRole(membership.role);
      const invites = await this.store.listInvitesByEvent(eventId);
      return invites
        .filter((invite) => manager || (this.inviteActive(invite) && !invite.emailRestriction))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((invite) => this.toInviteView(invite));
    });
  }

  async revokeInvite(auth: AuthUser, eventId: string, token: string): Promise<void> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      this.requireManager(membership);
      this.assertMutable(event);
      const invite = await this.store.getInvite(token);
      if (!invite || invite.eventId !== eventId) throw new HttpError(404, "招待が見つかりません", "not_found");
      if (!invite.revokedAt) {
        invite.revokedAt = this.iso();
        await this.store.upsertInvite(invite);
      }
    });
  }

  async previewInvite(auth: AuthUser, token: string): Promise<InvitePreview> {
    return this.store.transaction(async () => {
      const user = await this.ensureUser(auth);
      const { invite, event } = await this.requireLiveInvite(token);
      const members = await this.store.listMembershipsByEvent(event.id);
      const organizer = members.find((member) => member.role === "organizer");
      const membership = members.find((member) => member.userId === user.id) ?? null;
      return {
        token,
        emailRestriction: invite.emailRestriction,
        emailAllowed: !invite.emailRestriction || emailsEqual(invite.emailRestriction, user.email),
        alreadyJoined: Boolean(membership),
        full: members.length >= event.capacity,
        isPast: this.isPast(event),
        expiresAt: invite.expiresAt,
        organizerName: organizer?.displayName ?? "",
        memberCount: members.length,
        event: {
          id: event.id,
          title: event.title,
          date: event.date,
          openTime: event.openTime,
          startTime: event.startTime,
          endTime: event.endTime,
          venueName: event.venueName,
          address: event.address,
          lat: event.lat,
          lon: event.lon,
          participationFee: event.participationFee,
          firstDrinkPrice: event.firstDrinkPrice,
          requiredOrder: event.requiredOrder,
          otherFees: event.otherFees,
          description: event.description,
          capacity: event.capacity,
          joinUnlockDate: event.joinUnlockDate ?? null,
        },
      };
    });
  }

  async acceptInvite(auth: AuthUser, token: string): Promise<{ eventId: string }> {
    return this.store.transaction(async () => {
      const user = await this.ensureUser(auth);
      const { invite, event } = await this.requireLiveInvite(token);
      if (this.isPast(event)) throw new HttpError(409, "このセッションは終了しています", "past");
      if (invite.emailRestriction && !emailsEqual(invite.emailRestriction, user.email)) {
        throw new HttpError(403, "この招待は別のメールアドレス宛です", "email_restricted");
      }
      const existing = await this.store.getMembership(event.id, user.id);
      if (existing) return { eventId: event.id };
      const members = await this.store.listMembershipsByEvent(event.id);
      if (members.length >= event.capacity) throw new HttpError(409, "定員に達しています", "full");
      await this.store.upsertMembership({
        eventId: event.id,
        userId: user.id,
        role: "participant",
        email: user.email,
        displayName: user.displayName,
        joinedAt: this.iso(),
      });
      invite.useCount += 1;
      await this.store.upsertInvite(invite);
      return { eventId: event.id };
    });
  }

  async listSongs(auth: AuthUser, eventId: string): Promise<Song[]> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      await this.requireMember(eventId, auth.id);
      return sortSongs(await this.store.listSongs(eventId));
    });
  }

  async createSong(auth: AuthUser, eventId: string, body: unknown): Promise<Song> {
    return this.store.transaction(async () => {
      const user = await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      this.assertMutable(event);
      const input = parseSongInput(body);
      if (input.parts.length === 0 && !isManagerRole(membership.role)) {
        throw new HttpError(400, "担当するパートを1つ以上選んでください", "validation");
      }
      const songs = await this.store.listSongs(eventId);
      this.assertNoDuplicate(songs, input.title);
      const song: Song = {
        id: randomUUID(),
        eventId,
        title: input.title,
        artist: input.artist,
        musicalKey: input.musicalKey,
        notes: input.notes,
        referenceUrl: input.referenceUrl,
        chordSheetUrl: input.chordSheetUrl,
        status: "accepted",
        sortOrder: songs.reduce((max, item) => Math.max(max, item.sortOrder), 0) + 1,
        setlistOrder: 0,
        plannedStartTime: null,
        createdBy: user.id,
        createdByName: user.displayName,
        createdAt: this.iso(),
        updatedAt: this.iso(),
        parts: [],
      };
      this.applyClaims(song, user, input.parts);
      await this.store.upsertSong(song);
      return song;
    });
  }

  async updateSong(auth: AuthUser, eventId: string, songId: string, body: unknown): Promise<Song> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      this.assertMutable(event);
      const song = await this.store.getSong(eventId, songId);
      if (!song) throw new HttpError(404, "曲が見つかりません", "not_found");
      const update = parseSongUpdate(body);
      const manager = isManagerRole(membership.role);
      if (update.status && !manager) throw new HttpError(403, "曲の状態は管理者だけが変更できます", "forbidden");
      const metadataKeys = ["title", "artist", "musicalKey", "notes", "referenceUrl", "chordSheetUrl"] as const;
      const touchesMeta = metadataKeys.some((key) => key in update);
      const creatorEditingOpen = song.createdBy === auth.id && (song.status === "accepted" || song.status === "open");
      if (touchesMeta && !manager && !creatorEditingOpen) {
        throw new HttpError(403, "この曲を編集する権限がありません", "forbidden");
      }
      if (update.title && update.title !== song.title) {
        this.assertNoDuplicate(await this.store.listSongs(eventId), update.title, song.id);
        song.title = update.title;
      }
      if (update.artist !== undefined) song.artist = update.artist;
      if (update.musicalKey !== undefined) song.musicalKey = update.musicalKey;
      if (update.notes !== undefined) song.notes = update.notes;
      if (update.referenceUrl !== undefined) song.referenceUrl = update.referenceUrl;
      if (update.chordSheetUrl !== undefined) song.chordSheetUrl = update.chordSheetUrl;
      if (update.status === "confirmed" && song.status !== "confirmed") {
        const existing = await this.store.listSongs(eventId);
        song.setlistOrder = existing
          .filter((item) => item.status === "confirmed")
          .reduce((max, item) => Math.max(max, item.setlistOrder ?? 0), 0) + 1;
      }
      if (update.status && update.status !== "confirmed" && song.status === "confirmed") {
        song.plannedStartTime = null;
        song.setlistOrder = 0;
      }
      if (update.status) song.status = update.status;
      song.updatedAt = this.iso();
      await this.store.upsertSong(song);
      return song;
    });
  }

  async deleteSong(auth: AuthUser, eventId: string, songId: string): Promise<void> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      this.assertMutable(event);
      const song = await this.store.getSong(eventId, songId);
      if (!song) throw new HttpError(404, "曲が見つかりません", "not_found");
      const manager = isManagerRole(membership.role);
      const onlyMine =
        (song.status === "accepted" || song.status === "open") &&
        song.createdBy === auth.id &&
        song.parts.every((part) => part.userId === auth.id);
      if (!manager && !onlyMine) throw new HttpError(403, "この曲を削除する権限がありません", "forbidden");
      await this.store.deleteSong(eventId, songId);
    });
  }

  async reorderSongs(auth: AuthUser, eventId: string, body: unknown): Promise<Song[]> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      this.requireManager(membership);
      this.assertMutable(event);
      const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
      if (!Array.isArray(raw.ids) || raw.ids.some((id) => typeof id !== "string")) {
        throw new HttpError(400, "並び順の指定が正しくありません", "validation");
      }
      const ids = raw.ids as string[];
      const songs = await this.store.listSongs(eventId);
      if (ids.length !== songs.length || new Set(ids).size !== ids.length) {
        throw new HttpError(400, "すべての曲を一度に並べてください", "validation");
      }
      const byId = new Map(songs.map((song) => [song.id, song]));
      const next: Song[] = [];
      ids.forEach((id, index) => {
        const song = byId.get(id);
        if (!song) throw new HttpError(400, "並び順に不明な曲があります", "validation");
        song.sortOrder = (index + 1) * 10;
        song.updatedAt = this.iso();
        next.push(song);
      });
      for (const song of next) await this.store.upsertSong(song);
      return sortSongs(next);
    });
  }

  async joinSong(auth: AuthUser, eventId: string, songId: string, body: unknown): Promise<Song> {
    return this.store.transaction(async () => {
      const user = await this.ensureUser(auth);
      const { event } = await this.requireMember(eventId, auth.id);
      this.assertMutable(event);
      if (!isJoinUnlocked(event, this.now())) {
        const day = event.joinUnlockDate?.trim() || "";
        throw new HttpError(409, day ? `便乗は ${day} からできます` : "まだ便乗できません", "join_locked");
      }
      const song = await this.store.getSong(eventId, songId);
      if (!song) throw new HttpError(404, "曲が見つかりません", "not_found");
      if (song.status === "declined") throw new HttpError(409, "見送りになった曲には便乗できません", "declined");
      const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
      const claims = parsePartClaims(raw.parts);
      if (claims.length === 0) throw new HttpError(400, "担当するパートを1つ以上選んでください", "validation");
      this.applyClaims(song, user, claims);
      song.updatedAt = this.iso();
      await this.store.upsertSong(song);
      return song;
    });
  }

  async releasePart(auth: AuthUser, eventId: string, songId: string, body: unknown): Promise<Song> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      this.assertMutable(event);
      const song = await this.store.getSong(eventId, songId);
      if (!song) throw new HttpError(404, "曲が見つかりません", "not_found");
      const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
      const claims = parsePartClaims([{ part: raw.part, otherLabel: raw.otherLabel }]);
      if (claims.length !== 1) throw new HttpError(400, "外すパートを指定してください", "validation");
      const claim = claims[0];
      const key = partKey(claim.part, claim.otherLabel ?? null);
      const index = song.parts.findIndex((part) => partKey(part.part, part.otherLabel) === key);
      if (index < 0) throw new HttpError(404, "そのパートは空いています", "not_found");
      const current = song.parts[index];
      if (current.userId !== auth.id && !isManagerRole(membership.role)) {
        throw new HttpError(403, "このパートを外す権限がありません", "forbidden");
      }
      song.parts.splice(index, 1);
      song.updatedAt = this.iso();
      await this.store.upsertSong(song);
      return song;
    });
  }

  async setPartTransferable(auth: AuthUser, eventId: string, songId: string, body: unknown): Promise<Song> {
    return this.store.transaction(async () => {
      const user = await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      this.assertMutable(event);
      const song = await this.store.getSong(eventId, songId);
      if (!song) throw new HttpError(404, "曲が見つかりません", "not_found");
      const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
      const claims = parsePartClaims([{ part: raw.part, otherLabel: raw.otherLabel }]);
      const claim = claims[0];
      if (!claim) throw new HttpError(400, "パートを指定してください", "validation");
      const key = partKey(claim.part, claim.otherLabel ?? null);
      const current = song.parts.find((part) => partKey(part.part, part.otherLabel) === key);
      if (!current) throw new HttpError(404, "そのパートは空いています", "not_found");
      if (current.userId !== auth.id && !isManagerRole(membership.role)) {
        throw new HttpError(403, "譲渡の設定は担当者か管理者が変更できます", "forbidden");
      }
      current.transferable = Boolean(raw.transferable);
      current.displayName = current.userId === user.id ? user.displayName : current.displayName;
      song.updatedAt = this.iso();
      await this.store.upsertSong(song);
      return song;
    });
  }

  async setEstimatedSongMinutes(auth: AuthUser, eventId: string, body: unknown): Promise<EventView> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      this.requireManager(membership);
      this.assertMutable(event);
      const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
      const minutes = raw.estimatedSongMinutes;
      if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > 60) {
        throw new HttpError(400, "1曲あたりの想定時間は1〜60分です", "validation");
      }
      event.estimatedSongMinutes = minutes;
      event.updatedAt = this.iso();
      await this.store.upsertEvent(event);
      return this.toView(event, membership.role);
    });
  }

  async reorderConfirmed(auth: AuthUser, eventId: string, body: unknown): Promise<Song[]> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      this.requireManager(membership);
      this.assertMutable(event);
      const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
      if (!Array.isArray(raw.ids) || raw.ids.some((id) => typeof id !== "string")) {
        throw new HttpError(400, "並び順の指定が正しくありません", "validation");
      }
      const ids = raw.ids as string[];
      const confirmed = this.confirmedSongs(await this.store.listSongs(eventId));
      if (ids.length !== confirmed.length || new Set(ids).size !== ids.length || confirmed.some((song) => !ids.includes(song.id))) {
        throw new HttpError(400, "成立曲をすべて一度に並べてください", "validation");
      }
      const byId = new Map(confirmed.map((song) => [song.id, song]));
      const next: Song[] = [];
      ids.forEach((id, index) => {
        const song = byId.get(id);
        if (!song) throw new HttpError(400, "並び順に不明な曲があります", "validation");
        song.setlistOrder = (index + 1) * 10;
        song.updatedAt = this.iso();
        next.push(song);
      });
      for (const song of next) await this.store.upsertSong(song);
      return next;
    });
  }

  async setPlannedStart(auth: AuthUser, eventId: string, songId: string, body: unknown): Promise<Song[]> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      this.requireManager(membership);
      this.assertMutable(event);
      const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
      const start = parseClockTime(raw.plannedStartTime);
      const confirmed = this.confirmedSongs(await this.store.listSongs(eventId));
      const index = confirmed.findIndex((song) => song.id === songId);
      if (index < 0) throw new HttpError(404, "成立曲が見つかりません", "not_found");
      const minutes = event.estimatedSongMinutes ?? 10;
      confirmed[index].plannedStartTime = start;
      for (let cursor = index + 1; cursor < confirmed.length; cursor += 1) {
        const previous = confirmed[cursor - 1].plannedStartTime;
        if (!previous) break;
        confirmed[cursor].plannedStartTime = addMinutesToClock(previous, minutes);
      }
      const now = this.iso();
      for (let cursor = index; cursor < confirmed.length; cursor += 1) {
        confirmed[cursor].updatedAt = now;
        await this.store.upsertSong(confirmed[cursor]);
      }
      return confirmed;
    });
  }

  async handoffPart(auth: AuthUser, eventId: string, songId: string, body: unknown): Promise<Song> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      this.assertMutable(event);
      const song = await this.store.getSong(eventId, songId);
      if (!song) throw new HttpError(404, "曲が見つかりません", "not_found");
      const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
      const toUserId = typeof raw.toUserId === "string" ? raw.toUserId.trim() : "";
      if (!toUserId) throw new HttpError(400, "譲る相手を選んでください", "validation");
      const claims = parsePartClaims([{ part: raw.part, otherLabel: raw.otherLabel }]);
      const claim = claims[0];
      if (!claim) throw new HttpError(400, "パートを指定してください", "validation");
      const key = partKey(claim.part, claim.otherLabel ?? null);
      const current = song.parts.find((part) => partKey(part.part, part.otherLabel) === key);
      if (!current) throw new HttpError(404, "そのパートは空いています", "not_found");
      if (current.userId !== auth.id && !isManagerRole(membership.role)) {
        throw new HttpError(403, "このパートを譲れるのは担当者か管理者です", "forbidden");
      }
      const target = await this.store.getMembership(eventId, toUserId);
      if (!target) throw new HttpError(404, "参加者が見つかりません", "not_found");
      current.userId = target.userId;
      current.displayName = target.displayName;
      current.transferable = false;
      current.claimedAt = this.iso();
      song.updatedAt = this.iso();
      await this.store.upsertSong(song);
      return song;
    });
  }

  private mentionIds(body: string, members: Membership[], explicit: unknown, authorId: string): string[] {
    const ids = new Set<string>();
    if (Array.isArray(explicit)) {
      for (const id of explicit) {
        if (typeof id === "string" && id !== authorId && members.some((member) => member.userId === id)) ids.add(id);
      }
    }
    if (/@all\b/i.test(body)) {
      for (const member of members) {
        if (member.userId !== authorId) ids.add(member.userId);
      }
    }
    for (const member of members) {
      if (member.userId !== authorId && member.displayName && body.includes(`@${member.displayName}`)) ids.add(member.userId);
    }
    return [...ids];
  }

  private confirmedSongs(songs: Song[]): Song[] {
    return songs
      .filter((song) => song.status === "confirmed")
      .sort((a, b) => (a.setlistOrder ?? 0) - (b.setlistOrder ?? 0) || a.createdAt.localeCompare(b.createdAt));
  }

  private async boardUnread(eventId: string, userId: string) {
    const topics = await this.store.listTopics(eventId);
    const messages = await this.store.listMessages(eventId);
    const reads = await this.store.listReads(eventId, userId);
    const members = await this.store.listMembershipsByEvent(eventId);
    const memberNames = new Map(members.map((member) => [member.userId, member.displayName]));
    const membership = members.find((member) => member.userId === userId) ?? null;
    const manager = this.isSiteAdmin(userId) || (membership ? isManagerRole(membership.role) : false);
    const readAt = new Map(reads.map((read) => [read.topicId, read.lastReadAt]));
    const unreadTopicIds: string[] = [];
    let unreadCount = 0;
    const decorated = topics
      .map((topic) => {
        const last = readAt.get(topic.id) ?? "";
        const pinned = this.isFixedTopic(topic);
        const canDelete = manager || (!pinned && topic.createdBy === userId);
        const unreadMentions = messages.filter(
          (message) =>
            message.topicId === topic.id &&
            message.userId !== userId &&
            message.mentionUserIds.includes(userId) &&
            message.createdAt > last,
        ).length;
        if (unreadMentions > 0) {
          unreadCount += unreadMentions;
          unreadTopicIds.push(topic.id);
        }
        const createdByName = pinned ? "" : (memberNames.get(topic.createdBy) ?? topic.createdByName);
        return { ...topic, createdByName, unreadMentions, pinned, canDelete };
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
    return { topics: decorated, unreadCount, unreadTopicIds };
  }

  private isFixedTopic(topic: { id: string; title: string }): boolean {
    return topic.id === PART_TRANSFER_TOPIC_ID || topic.title === PART_TRANSFER_TOPIC_TITLE;
  }

  private async ensureTransferTopic(eventId: string, user: UserProfile, force = false) {
    const fixed = await this.store.getTopic(eventId, PART_TRANSFER_TOPIC_ID);
    if (fixed) return fixed;
    const named = (await this.store.listTopics(eventId)).find((topic) => topic.title === PART_TRANSFER_TOPIC_TITLE);
    if (named) return named;
    const event = await this.store.getEvent(eventId);
    if (!event || event.status === "deleted") throw new HttpError(404, "セッションが見つかりません", "not_found");
    if (event.transferTopicRemoved && !force) return null;
    if (event.transferTopicRemoved && force) {
      event.transferTopicRemoved = false;
      event.updatedAt = this.iso();
      await this.store.upsertEvent(event);
    }
    const now = this.iso();
    const topic = {
      id: PART_TRANSFER_TOPIC_ID,
      eventId,
      title: PART_TRANSFER_TOPIC_TITLE,
      createdBy: user.id,
      createdByName: "",
      createdAt: now,
      updatedAt: now,
    };
    await this.store.upsertTopic(topic);
    return topic;
  }

  async listBoard(auth: AuthUser, eventId: string) {
    return this.store.transaction(async () => {
      const user = await this.ensureUser(auth);
      await this.requireMember(eventId, auth.id);
      await this.ensureTransferTopic(eventId, user);
      return this.boardUnread(eventId, auth.id);
    });
  }

  async createTopic(auth: AuthUser, eventId: string, body: unknown) {
    const result = await this.store.transaction(async () => {
      const user = await this.ensureUser(auth);
      const { event } = await this.requireMember(eventId, auth.id);
      this.assertMutable(event);
      const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
      const title = typeof raw.title === "string" ? raw.title.trim() : "";
      if (!title || title.length > 80) throw new HttpError(400, "トピックのタイトルを80文字以内で入力してください", "validation");
      const text = typeof raw.body === "string" ? raw.body.trim() : "";
      if (text.length > 2000) throw new HttpError(400, "メッセージは2000文字以内です", "validation");
      if (title === PART_TRANSFER_TOPIC_TITLE) {
        const topic = await this.ensureTransferTopic(eventId, user, false);
        if (!topic) throw new HttpError(404, "パート譲渡の相談は削除されています", "not_found");
        let message = null;
        if (text) {
          const members = await this.store.listMembershipsByEvent(eventId);
          const now = this.iso();
          message = {
            id: randomUUID(),
            eventId,
            topicId: topic.id,
            userId: user.id,
            displayName: user.displayName,
            body: text,
            mentionUserIds: this.mentionIds(text, members, raw.mentionUserIds, user.id),
            createdAt: now,
          };
          await this.store.upsertMessage(message);
          topic.updatedAt = now;
          await this.store.upsertTopic(topic);
          await this.store.upsertRead({ eventId, userId: user.id, topicId: topic.id, lastReadAt: now });
        }
        return { topic, message, eventTitle: event.title };
      }
      const now = this.iso();
      const topic = {
        id: randomUUID(),
        eventId,
        title,
        createdBy: user.id,
        createdByName: user.displayName,
        createdAt: now,
        updatedAt: now,
      };
      await this.store.upsertTopic(topic);
      let message = null;
      if (text) {
        const members = await this.store.listMembershipsByEvent(eventId);
        message = {
          id: randomUUID(),
          eventId,
          topicId: topic.id,
          userId: user.id,
          displayName: user.displayName,
          body: text,
          mentionUserIds: this.mentionIds(text, members, raw.mentionUserIds, user.id),
          createdAt: now,
        };
        await this.store.upsertMessage(message);
        await this.store.upsertRead({ eventId, userId: user.id, topicId: topic.id, lastReadAt: now });
      }
      return { topic, message, eventTitle: event.title };
    });
    if (result.message?.mentionUserIds.length) {
      await this.notifyBoardMentions({
        eventId,
        eventTitle: result.eventTitle,
        authorName: result.message.displayName,
        messageBody: result.message.body,
        mentionUserIds: result.message.mentionUserIds,
      });
    }
    return { topic: result.topic, message: result.message };
  }

  async listMessages(auth: AuthUser, eventId: string, topicId: string) {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      await this.requireMember(eventId, auth.id);
      const topic = await this.store.getTopic(eventId, topicId);
      if (!topic) throw new HttpError(404, "トピックが見つかりません", "not_found");
      const members = await this.store.listMembershipsByEvent(eventId);
      const memberNames = new Map(members.map((member) => [member.userId, member.displayName]));
      const pinned = this.isFixedTopic(topic);
      const resolvedTopic = {
        ...topic,
        createdByName: pinned ? "" : (memberNames.get(topic.createdBy) ?? topic.createdByName),
      };
      const messages = (await this.store.listMessages(eventId))
        .filter((message) => message.topicId === topicId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((message) => ({
          ...message,
          displayName: memberNames.get(message.userId) ?? message.displayName,
        }));
      return { topic: resolvedTopic, messages };
    });
  }

  async postMessage(auth: AuthUser, eventId: string, topicId: string, body: unknown) {
    const result = await this.store.transaction(async () => {
      const user = await this.ensureUser(auth);
      const { event } = await this.requireMember(eventId, auth.id);
      this.assertMutable(event);
      const topic = await this.store.getTopic(eventId, topicId);
      if (!topic) throw new HttpError(404, "トピックが見つかりません", "not_found");
      const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
      const text = typeof raw.body === "string" ? raw.body.trim() : "";
      if (!text || text.length > 2000) throw new HttpError(400, "メッセージを2000文字以内で入力してください", "validation");
      const members = await this.store.listMembershipsByEvent(eventId);
      const now = this.iso();
      const message = {
        id: randomUUID(),
        eventId,
        topicId,
        userId: user.id,
        displayName: user.displayName,
        body: text,
        mentionUserIds: this.mentionIds(text, members, raw.mentionUserIds, user.id),
        createdAt: now,
      };
      await this.store.upsertMessage(message);
      topic.updatedAt = now;
      await this.store.upsertTopic(topic);
      await this.store.upsertRead({ eventId, userId: user.id, topicId, lastReadAt: now });
      return { message, eventTitle: event.title };
    });
    if (result.message.mentionUserIds.length) {
      await this.notifyBoardMentions({
        eventId,
        eventTitle: result.eventTitle,
        authorName: result.message.displayName,
        messageBody: result.message.body,
        mentionUserIds: result.message.mentionUserIds,
      });
    }
    return result.message;
  }

  private pushBodyPreview(authorName: string, messageBody: string): string {
    const compact = messageBody.replace(/\s+/g, " ").trim();
    const max = 60;
    const snippet = compact.length > max ? `${compact.slice(0, max)}…` : compact;
    return `${authorName}: ${snippet}`;
  }

  private async notifyBoardMentions(opts: {
    eventId: string;
    eventTitle: string;
    authorName: string;
    messageBody: string;
    mentionUserIds: string[];
  }): Promise<void> {
    try {
      const title = opts.eventTitle.trim() || "Jam Host";
      await sendMentionPushes(this.store, {
        userIds: opts.mentionUserIds,
        title: title.length > 40 ? `${title.slice(0, 40)}…` : title,
        body: this.pushBodyPreview(opts.authorName, opts.messageBody),
        url: `/events/${opts.eventId}?tab=board`,
      });
    } catch {
      // 通知失敗で投稿自体は成功のままにする
    }
  }

  getVapidPublicKey(): { publicKey: string } {
    const vapid = getVapidConfig();
    if (!vapid) throw new HttpError(503, "プッシュ通知はまだ設定されていません", "push_unconfigured");
    return { publicKey: vapid.publicKey };
  }

  async savePushSubscription(auth: AuthUser, body: unknown, userAgent = ""): Promise<{ ok: true }> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      if (!getVapidConfig()) throw new HttpError(503, "プッシュ通知はまだ設定されていません", "push_unconfigured");
      let parsed: { endpoint: string; p256dh: string; auth: string };
      try {
        parsed = parsePushSubscriptionBody(body);
      } catch {
        throw new HttpError(400, "購読情報の形式が正しくありません", "validation");
      }
      const now = this.iso();
      const existing = (await this.store.listPushSubscriptions(auth.id)).find((item) => item.endpoint === parsed.endpoint);
      const record: PushSubscriptionRecord = {
        userId: auth.id,
        endpoint: parsed.endpoint,
        endpointHash: hashEndpoint(parsed.endpoint),
        p256dh: parsed.p256dh,
        auth: parsed.auth,
        userAgent: userAgent.slice(0, 200),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await this.store.upsertPushSubscription(record);
      return { ok: true as const };
    });
  }

  async deletePushSubscription(auth: AuthUser, body: unknown): Promise<{ ok: true }> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const endpoint =
        body && typeof body === "object" && typeof (body as { endpoint?: unknown }).endpoint === "string"
          ? (body as { endpoint: string }).endpoint.trim()
          : "";
      if (!endpoint) throw new HttpError(400, "endpoint を指定してください", "validation");
      await this.store.deletePushSubscription(auth.id, hashEndpoint(endpoint));
      return { ok: true as const };
    });
  }

  async listMyPushSubscriptions(auth: AuthUser): Promise<{ count: number }> {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const subs = await this.store.listPushSubscriptions(auth.id);
      return { count: subs.length };
    });
  }

  async openTransferTopic(auth: AuthUser, eventId: string) {
    return this.store.transaction(async () => {
      const user = await this.ensureUser(auth);
      const { event } = await this.requireMember(eventId, auth.id);
      this.assertMutable(event);
      const topic = await this.ensureTransferTopic(eventId, user, true);
      if (!topic) throw new HttpError(404, "トピックが見つかりません", "not_found");
      return topic;
    });
  }

  async deleteTopic(auth: AuthUser, eventId: string, topicId: string) {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      const { event, membership } = await this.requireMember(eventId, auth.id);
      const topic = await this.store.getTopic(eventId, topicId);
      if (!topic) throw new HttpError(404, "トピックが見つかりません", "not_found");
      const fixed = this.isFixedTopic(topic);
      const manager = isManagerRole(membership.role);
      if (!(manager || (!fixed && topic.createdBy === auth.id))) {
        throw new HttpError(403, "このトピックを削除する権限がありません", "forbidden");
      }
      await this.store.deleteTopicBundle(eventId, topic.id);
      if (fixed) {
        event.transferTopicRemoved = true;
        event.updatedAt = this.iso();
        await this.store.upsertEvent(event);
      }
      return { ok: true };
    });
  }

  async markTopicRead(auth: AuthUser, eventId: string, topicId: string) {
    return this.store.transaction(async () => {
      await this.ensureUser(auth);
      await this.requireMember(eventId, auth.id);
      const topic = await this.store.getTopic(eventId, topicId);
      if (!topic) throw new HttpError(404, "トピックが見つかりません", "not_found");
      await this.store.upsertRead({ eventId, userId: auth.id, topicId, lastReadAt: this.iso() });
      return { ok: true };
    });
  }
}
