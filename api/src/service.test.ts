import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { describe, it } from "node:test";
import * as webpush from "web-push";
import { encodePrincipal } from "./auth/principal";
import { HttpError, type AuthUser } from "./domain/types";
import { handleApi } from "./http/handle";
import { JamService } from "./service/jam";
import { FileStore } from "./store/file";
import { PART_TRANSFER_TOPIC_ID, PART_TRANSFER_TOPIC_TITLE } from "./domain/types";
import { MemoryStore } from "./store/memory";
import { hashEndpoint } from "./push/webPush";

class LegacyStore extends MemoryStore {
  async dropTopics(eventId: string) {
    this.topics = this.topics.filter((topic) => topic.eventId !== eventId);
  }
}

const NOW = new Date("2026-12-11T12:00:00+09:00");

const organizer: AuthUser = { id: "org-1", email: "organizer@example.com", name: "主催太郎", roles: ["authenticated"] };
const member: AuthUser = { id: "mem-1", email: "member@example.com", name: "参加花", roles: ["authenticated"] };
const other: AuthUser = { id: "mem-2", email: "other@example.com", name: "次郎", roles: ["authenticated"] };
const stranger: AuthUser = { id: "str-1", email: "stranger@example.com", name: "他人", roles: ["authenticated"] };

function service(store = new MemoryStore(), now = NOW, siteAdmins: string[] = []): JamService {
  return new JamService(store, () => now, siteAdmins);
}

const futureEvent = {
  title: "金曜ジャム",
  date: "2026-12-20",
  openTime: "18:30",
  startTime: "19:00",
  endTime: "22:00",
  venueName: "渋谷スタジオ",
  address: "東京都渋谷区道玄坂2-1",
  lat: 35.658,
  lon: 139.698,
  participationFee: 1500,
  firstDrinkPrice: 600,
  requiredOrder: "1drink",
  otherFees: "機材 500円",
  description: "初心者歓迎",
  capacity: 30,
};

async function rejects(promise: Promise<unknown>, status: number, code?: string): Promise<HttpError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof HttpError);
    assert.equal(error.status, status);
    if (code) assert.equal(error.code, code);
    return error;
  }
  assert.fail(`expected HTTP ${status}`);
}

describe("authorization and jam flow", () => {
  it("hides events from anyone who was not invited", async () => {
    const app = service();
    const created = await app.createEvent(organizer, futureEvent);
    const strangerList = await app.listEvents(stranger, true);
    assert.equal(strangerList.organizing.length, 0);
    assert.equal(strangerList.participating.length, 0);
    await rejects(app.getEvent(stranger, created.id), 404, "not_found");
    await rejects(app.listSongs(stranger, created.id), 404);
    await rejects(app.updateEvent(stranger, created.id, futureEvent), 404);
    await rejects(app.listInvites(stranger, created.id), 404);
    await rejects(
      app.createSong(stranger, created.id, { title: "夜に駆ける", artist: "", musicalKey: "", notes: "", referenceUrl: "", parts: [{ part: "Vo" }] }),
      404,
    );
  });

  it("saves and removes push subscriptions when VAPID keys are set", async () => {
    const previous = {
      publicKey: process.env.VAPID_PUBLIC_KEY,
      privateKey: process.env.VAPID_PRIVATE_KEY,
      subject: process.env.VAPID_SUBJECT,
    };
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    const bare = service();
    assert.throws(() => bare.getVapidPublicKey(), (error: unknown) => error instanceof HttpError && error.status === 503);

    const keys = webpush.generateVAPIDKeys();
    process.env.VAPID_PUBLIC_KEY = keys.publicKey;
    process.env.VAPID_PRIVATE_KEY = keys.privateKey;
    process.env.VAPID_SUBJECT = "mailto:test@example.com";
    const store = new MemoryStore();
    const app = service(store);
    assert.equal(app.getVapidPublicKey().publicKey, keys.publicKey);
    await app.savePushSubscription(member, {
      endpoint: "https://example.com/push/abc",
      keys: { p256dh: "dGVzdA", auth: "YXV0aA" },
    });
    assert.equal((await app.listMyPushSubscriptions(member)).count, 1);
    assert.equal((await store.listPushSubscriptions(member.id))[0]?.endpointHash, hashEndpoint("https://example.com/push/abc"));
    await app.deletePushSubscription(member, { endpoint: "https://example.com/push/abc" });
    assert.equal((await app.listMyPushSubscriptions(member)).count, 0);

    if (previous.publicKey === undefined) delete process.env.VAPID_PUBLIC_KEY;
    else process.env.VAPID_PUBLIC_KEY = previous.publicKey;
    if (previous.privateKey === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = previous.privateKey;
    if (previous.subject === undefined) delete process.env.VAPID_SUBJECT;
    else process.env.VAPID_SUBJECT = previous.subject;
  });

  it("lets a site admin see and manage every event without joining the roster", async () => {
    const store = new MemoryStore();
    const app = service(store, NOW, [stranger.id]);
    const created = await app.createEvent(organizer, futureEvent);
    const me = await app.getMe(stranger);
    assert.equal(me.siteAdmin, true);
    assert.equal(me.id, stranger.id);

    const lists = await app.listEvents(stranger, false);
    assert.equal(lists.organizing.length, 1);
    assert.equal(lists.organizing[0]?.id, created.id);
    assert.equal(lists.organizing[0]?.myRole, "organizer");
    assert.equal(lists.participating.length, 0);

    const view = await app.getEvent(stranger, created.id);
    assert.equal(view.myRole, "organizer");
    const people = await app.listParticipants(stranger, created.id);
    assert.equal(
      people.some((person) => person.userId === stranger.id),
      false,
    );
    assert.equal(view.memberCount, 1);

    const invite = await app.createInvite(stranger, created.id, {});
    assert.ok(invite.token);
    await app.updateEvent(stranger, created.id, { ...futureEvent, title: "管理者が直した" });
    assert.equal((await app.getEvent(organizer, created.id)).title, "管理者が直した");
    await app.deleteEvent(stranger, created.id);
    await rejects(app.getEvent(organizer, created.id), 404);
  });

  it("blocks ride-along until the join unlock date (Japan calendar day, inclusive)", async () => {
    const store = new MemoryStore();
    const locked = service(store, NOW);
    const created = await locked.createEvent(organizer, { ...futureEvent, joinUnlockDate: "2026-12-15" });
    const invite = await locked.createInvite(organizer, created.id, {});
    await locked.acceptInvite(member, invite.token);
    const song = await locked.createSong(member, created.id, {
      title: "夜に駆ける",
      artist: "YOASOBI",
      musicalKey: "C",
      notes: "",
      referenceUrl: "",
      parts: [{ part: "Vo" }],
    });
    await rejects(
      locked.joinSong(organizer, created.id, song.id, { parts: [{ part: "Ba" }] }),
      409,
      "join_locked",
    );

    const unlocked = service(store, new Date("2026-12-15T00:00:00+09:00"));
    const joined = await unlocked.joinSong(organizer, created.id, song.id, { parts: [{ part: "Ba" }] });
    assert.ok(joined.parts.some((part) => part.part === "Ba" && part.userId === organizer.id));

    const open = service(new MemoryStore(), NOW);
    const always = await open.createEvent(organizer, futureEvent);
    assert.equal(always.joinUnlockDate ?? null, null);
    const openInvite = await open.createInvite(organizer, always.id, {});
    await open.acceptInvite(member, openInvite.token);
    const openSong = await open.createSong(member, always.id, {
      title: "群青",
      artist: "",
      musicalKey: "",
      notes: "",
      referenceUrl: "",
      parts: [{ part: "Vo" }],
    });
    const ride = await open.joinSong(organizer, always.id, openSong.id, { parts: [{ part: "Ba" }] });
    assert.ok(ride.parts.some((part) => part.part === "Ba"));
  });

  it("lets an invited user join, request a song, and ride along on an empty part", async () => {
    const store = new MemoryStore();
    const app = service(store);
    const created = await app.createEvent(organizer, futureEvent);
    const invite = await app.createInvite(organizer, created.id, {});
    const preview = await app.previewInvite(member, invite.token);
    assert.equal(preview.event.title, "金曜ジャム");
    assert.equal(preview.alreadyJoined, false);
    const accepted = await app.acceptInvite(member, invite.token);
    assert.equal(accepted.eventId, created.id);

    const visible = await app.getEvent(member, created.id);
    assert.equal(visible.myRole, "participant");
    const lists = await app.listEvents(member, false);
    assert.equal(lists.participating.length, 1);
    assert.equal(lists.organizing.length, 0);
    const orgLists = await app.listEvents(organizer, false);
    assert.equal(orgLists.organizing.length, 1);

    const song = await app.createSong(member, created.id, {
      title: "夜に駆ける",
      artist: "YOASOBI",
      musicalKey: "Am",
      notes: "サビは一緒に",
      referenceUrl: "https://example.com/yoru",
      parts: [
        { part: "Vo", transferable: false },
        { part: "Gt1", transferable: true },
      ],
    });
    assert.equal(song.parts.length, 2);
    assert.equal(song.status, "accepted");

    const joined = await app.joinSong(organizer, created.id, song.id, {
      parts: [{ part: "Ba", transferable: false }],
    });
    assert.ok(joined.parts.some((part) => part.part === "Ba" && part.userId === organizer.id));

    await rejects(
      app.joinSong(organizer, created.id, song.id, { parts: [{ part: "Vo" }] }),
      409,
      "part_taken",
    );
    await rejects(
      app.joinSong(organizer, created.id, song.id, { parts: [{ part: "Gt1" }] }),
      409,
      "part_taken",
    );
    const handed = await app.handoffPart(member, created.id, song.id, { part: "Gt1", toUserId: organizer.id });
    assert.equal(handed.parts.find((part) => part.part === "Gt1")?.userId, organizer.id);
    await rejects(app.handoffPart(member, created.id, song.id, { part: "Gt1", toUserId: member.id }), 403);
  });

  it("rejects revoked, expired, exhausted, and email-restricted invites", async () => {
    const store = new MemoryStore();
    const app = service(store);
    const created = await app.createEvent(organizer, { ...futureEvent, capacity: 2 });
    const invite = await app.createInvite(organizer, created.id, { email: "member@example.com", expiresInDays: 3, maxUses: 1 });

    await rejects(app.acceptInvite(other, invite.token), 403, "email_restricted");
    await app.acceptInvite(member, invite.token);
    await rejects(app.previewInvite(other, invite.token), 404);

    const second = await app.createInvite(organizer, created.id, {});
    await app.revokeInvite(organizer, created.id, second.token);
    await rejects(app.acceptInvite(other, second.token), 404);
    const listed = await app.listInvites(organizer, created.id);
    assert.equal(listed.some((invite) => invite.token === second.token), false);
    assert.ok(listed.every((invite) => invite.active));

    const expiring = await app.createInvite(organizer, created.id, { expiresInDays: 1 });
    const later = service(store, new Date("2026-12-20T00:00:00+09:00"));
    await rejects(later.acceptInvite(other, expiring.token), 404);

    await rejects(app.previewInvite(stranger, "not-a-real-token"), 404);
  });

  it("enforces capacity and does not let participants manage the event", async () => {
    const app = service();
    const created = await app.createEvent(organizer, { ...futureEvent, capacity: 2 });
    const invite = await app.createInvite(organizer, created.id, {});
    await app.acceptInvite(member, invite.token);
    await rejects(app.acceptInvite(other, invite.token), 409, "full");

    await rejects(app.updateEvent(member, created.id, futureEvent), 403, "forbidden");
    await rejects(app.createInvite(member, created.id, {}), 403);
    await rejects(app.deleteEvent(member, created.id), 403);
    await app.setParticipantRole(organizer, created.id, member.id, "co-organizer");
    const edited = await app.updateEvent(member, created.id, { ...futureEvent, title: "共同管理ジャム", capacity: 2 });
    assert.equal(edited.title, "共同管理ジャム");
    await rejects(app.deleteEvent(member, created.id), 403);
    await rejects(app.setParticipantRole(member, created.id, organizer.id, "participant"), 403);
  });

  it("checks duplicate titles and blocks changes after the event has ended", async () => {
    const store = new MemoryStore();
    const early = service(store, new Date("2026-12-01T10:00:00+09:00"));
    const created = await early.createEvent(organizer, futureEvent);
    const invite = await early.createInvite(organizer, created.id, {});
    await early.acceptInvite(member, invite.token);
    await early.createSong(member, created.id, {
      title: "夜に 駆ける",
      artist: "YOASOBI",
      musicalKey: "",
      notes: "",
      referenceUrl: "",
      parts: [{ part: "Vo" }],
    });
    const duplicate = await rejects(
      early.createSong(organizer, created.id, {
        title: "夜に駆ける",
        artist: "別の人",
        musicalKey: "",
        notes: "",
        referenceUrl: "",
        parts: [],
      }),
      409,
      "duplicate",
    );
    assert.equal(duplicate.message, "すでに希望曲としてリストアップされています");
    assert.equal(typeof duplicate.extra?.existingSongId, "string");
    const listed = await early.listSongs(member, created.id);
    assert.equal(listed.some((song) => song.title === "夜に 駆ける" && song.status === "accepted"), true);
    await rejects(
      early.createSong(member, created.id, {
        title: "別の曲",
        artist: "",
        musicalKey: "",
        notes: "",
        referenceUrl: "",
        parts: [{ part: "Other" }],
      }),
      400,
    );

    const later = service(store, new Date("2026-12-21T10:00:00+09:00"));
    const view = await later.getEvent(member, created.id);
    assert.equal(view.isPast, true);
    const hidden = await later.listEvents(member, false);
    assert.equal(hidden.participating.length, 0);
    const shown = await later.listEvents(member, true);
    assert.equal(shown.participating.length, 1);
    await rejects(
      later.createSong(member, created.id, {
        title: "別の曲",
        artist: "",
        musicalKey: "",
        notes: "",
        referenceUrl: "",
        parts: [{ part: "Cho" }],
      }),
      409,
      "past",
    );
    await rejects(later.acceptInvite(other, invite.token), 409, "past");
    await later.deleteEvent(organizer, created.id);
    await rejects(later.getEvent(organizer, created.id), 404);
    await rejects(later.getEvent(member, created.id), 404);
  });

  it("allows the creator to edit an open song and the organizer to reorder and decline", async () => {
    const app = service();
    const created = await app.createEvent(organizer, futureEvent);
    const invite = await app.createInvite(organizer, created.id, {});
    await app.acceptInvite(member, invite.token);
    const song = await app.createSong(member, created.id, {
      title: "Pretender",
      artist: "Official髭男dism",
      musicalKey: "C",
      notes: "",
      referenceUrl: "",
      parts: [{ part: "Key1", transferable: false }],
    });
    const edited = await app.updateSong(member, created.id, song.id, { musicalKey: "D", notes: "原曲キー" });
    assert.equal(edited.musicalKey, "D");
    await rejects(app.updateSong(member, created.id, song.id, { status: "played" }), 403);

    const second = await app.createSong(organizer, created.id, {
      title: "虹",
      artist: "",
      musicalKey: "",
      notes: "",
      referenceUrl: "",
      parts: [],
    });
    const ordered = await app.reorderSongs(organizer, created.id, { ids: [second.id, song.id] });
    assert.deepEqual(
      ordered.map((item) => item.id),
      [second.id, song.id],
    );
    await rejects(app.reorderSongs(member, created.id, { ids: [song.id, second.id] }), 403);

    const declined = await app.updateSong(organizer, created.id, song.id, { status: "declined" });
    assert.equal(declined.status, "declined");
    await app.createSong(member, created.id, {
      title: "Pretender",
      artist: "",
      musicalKey: "",
      notes: "",
      referenceUrl: "",
      parts: [{ part: "Vo" }],
    });
    await rejects(app.joinSong(organizer, created.id, song.id, { parts: [{ part: "Ba" }] }), 409, "declined");
  });

  it("releases a part and toggles transferable", async () => {
    const app = service();
    const created = await app.createEvent(organizer, futureEvent);
    const invite = await app.createInvite(organizer, created.id, {});
    await app.acceptInvite(member, invite.token);
    const song = await app.createSong(member, created.id, {
      title: "残酷な天使のテーゼ",
      artist: "",
      musicalKey: "Em",
      notes: "",
      referenceUrl: "",
      parts: [{ part: "Drs", transferable: false }, { part: "Other", otherLabel: "Perc", transferable: true }],
    });
    await rejects(
      app.joinSong(organizer, created.id, song.id, { parts: [{ part: "Drs" }] }),
      409,
      "part_taken",
    );
    const flagged = await app.setPartTransferable(member, created.id, song.id, { part: "Drs", transferable: true });
    assert.equal(flagged.parts.find((part) => part.part === "Drs")?.transferable, true);
    const released = await app.releasePart(member, created.id, song.id, { part: "Drs" });
    assert.equal(released.parts.some((part) => part.part === "Drs"), false);
    const filled = await app.joinSong(organizer, created.id, song.id, { parts: [{ part: "Drs", transferable: false }] });
    assert.equal(filled.parts.find((part) => part.part === "Drs")?.userId, organizer.id);
    await rejects(app.releasePart(member, created.id, song.id, { part: "Drs" }), 403);
  });

  it("accepts 5-minute times and rejects 01:00-07:00", async () => {
    const app = service();
    const created = await app.createEvent(organizer, {
      ...futureEvent,
      openTime: "18:35",
      startTime: "19:05",
      endTime: "22:10",
    });
    assert.equal(created.openTime, "18:35");
    assert.equal(created.startTime, "19:05");
    await rejects(app.createEvent(organizer, { ...futureEvent, title: "不正", openTime: "18:07", startTime: "19:00", endTime: "22:00" }), 400);
    await rejects(app.createEvent(organizer, { ...futureEvent, title: "深夜帯", openTime: "02:00", startTime: "03:00", endTime: "04:00" }), 400);
    await rejects(app.createEvent(organizer, { ...futureEvent, title: "七時", openTime: "07:00", startTime: "08:00", endTime: "09:00" }), 400);
    const overnight = await app.createEvent(organizer, {
      ...futureEvent,
      title: "深夜ジャム",
      openTime: "22:00",
      startTime: "23:00",
      endTime: "00:30",
    });
    assert.equal(overnight.endTime, "00:30");
    const morning = await app.createEvent(organizer, {
      ...futureEvent,
      title: "朝ジャム",
      openTime: "07:05",
      startTime: "08:10",
      endTime: "09:55",
    });
    assert.equal(morning.startTime, "08:10");
  });

  it("keeps the bulletin invite-only and counts unread mentions", async () => {
    const app = service();
    const created = await app.createEvent(organizer, futureEvent);
    const invite = await app.createInvite(organizer, created.id, {});
    await app.acceptInvite(member, invite.token);
    await rejects(app.listBoard(stranger, created.id), 404);
    await rejects(app.createTopic(stranger, created.id, { title: "全体連絡", body: "こんにちは" }), 404);
    const createdTopic = await app.createTopic(organizer, created.id, {
      title: "パート譲渡の相談",
      body: `@${member.name} ギターを譲っていただけますか？`,
    });
    assert.equal(createdTopic.topic.title, "パート譲渡の相談");
    assert.ok(createdTopic.message?.mentionUserIds.includes(member.id));
    const unread = await app.listBoard(member, created.id);
    assert.equal(unread.unreadCount, 1);
    assert.deepEqual(unread.unreadTopicIds, [createdTopic.topic.id]);
    await app.markTopicRead(member, created.id, createdTopic.topic.id);
    const cleared = await app.listBoard(member, created.id);
    assert.equal(cleared.unreadCount, 0);
    const reply = await app.postMessage(member, created.id, createdTopic.topic.id, {
      body: "大丈夫です",
      mentionUserIds: [organizer.id],
    });
    assert.equal(reply.mentionUserIds.includes(organizer.id), true);
    const organizerUnread = await app.listBoard(organizer, created.id);
    assert.equal(organizerUnread.unreadCount, 1);
  });

  it("deletes topics by role and does not restore a removed fixed topic until transfer consult", async () => {
    const store = new LegacyStore();
    const app = service(store);
    const created = await app.createEvent(organizer, futureEvent);
    const invite = await app.createInvite(organizer, created.id, {});
    await app.acceptInvite(member, invite.token);
    await app.acceptInvite(other, invite.token);

    const general = await app.createTopic(member, created.id, { title: "全体連絡", body: "こんにちは" });
    await app.postMessage(organizer, created.id, general.topic.id, { body: `@${member.name} 了解` });
    await app.markTopicRead(member, created.id, general.topic.id);
    await rejects(app.deleteTopic(stranger, created.id, general.topic.id), 404);
    await rejects(app.deleteTopic(other, created.id, general.topic.id), 403);
    await app.deleteTopic(member, created.id, general.topic.id);
    assert.equal((await store.listMessages(created.id)).some((message) => message.topicId === general.topic.id), false);
    assert.equal((await store.listReads(created.id, member.id)).some((read) => read.topicId === general.topic.id), false);
    await rejects(app.listMessages(member, created.id, general.topic.id), 404);

    const again = await app.createTopic(member, created.id, { title: "全体連絡", body: "もう一度" });
    await app.setParticipantRole(organizer, created.id, other.id, "co-organizer");
    await app.deleteTopic(other, created.id, again.topic.id);

    await store.dropTopics(created.id);
    const asMember = await app.listBoard(member, created.id);
    assert.equal(asMember.topics.find((topic) => topic.id === PART_TRANSFER_TOPIC_ID)?.createdBy, member.id);
    await rejects(app.deleteTopic(member, created.id, PART_TRANSFER_TOPIC_ID), 403);
    await app.deleteTopic(organizer, created.id, PART_TRANSFER_TOPIC_ID);
    const stayed = await app.listBoard(organizer, created.id);
    assert.equal(stayed.topics.some((topic) => topic.title === PART_TRANSFER_TOPIC_TITLE), false);
    const stayedAgain = await app.listBoard(member, created.id);
    assert.equal(stayedAgain.topics.some((topic) => topic.id === PART_TRANSFER_TOPIC_ID), false);
    const restored = await app.openTransferTopic(member, created.id);
    assert.equal(restored.id, PART_TRANSFER_TOPIC_ID);
    const visible = await app.listBoard(member, created.id);
    assert.equal(visible.topics.filter((topic) => topic.id === PART_TRANSFER_TOPIC_ID).length, 1);
  });

  it("keeps a single fixed transfer topic for new and existing events", async () => {
    const store = new LegacyStore();
    const app = service(store);
    const created = await app.createEvent(organizer, futureEvent);
    const createdTopics = await app.listBoard(organizer, created.id);
    assert.equal(createdTopics.topics.filter((topic) => topic.title === PART_TRANSFER_TOPIC_TITLE).length, 1);
    assert.equal(createdTopics.topics[0]?.id, PART_TRANSFER_TOPIC_ID);
    const again = await app.listBoard(organizer, created.id);
    assert.equal(again.topics.filter((topic) => topic.id === PART_TRANSFER_TOPIC_ID).length, 1);

    await store.dropTopics(created.id);
    const restored = await app.listBoard(organizer, created.id);
    assert.equal(restored.topics.filter((topic) => topic.id === PART_TRANSFER_TOPIC_ID).length, 1);
    const secondRead = await app.listBoard(organizer, created.id);
    assert.equal(secondRead.topics.filter((topic) => topic.title === PART_TRANSFER_TOPIC_TITLE).length, 1);

    const extra = await app.createTopic(organizer, created.id, { title: "全体連絡", body: "よろしく" });
    assert.notEqual(extra.topic.id, PART_TRANSFER_TOPIC_ID);
    const reused = await app.createTopic(organizer, created.id, {
      title: PART_TRANSFER_TOPIC_TITLE,
      body: "同じトピックです",
    });
    assert.equal(reused.topic.id, PART_TRANSFER_TOPIC_ID);
    const listed = await app.listBoard(organizer, created.id);
    assert.equal(listed.topics[0]?.id, PART_TRANSFER_TOPIC_ID);
    assert.equal(listed.topics.filter((topic) => topic.title === PART_TRANSFER_TOPIC_TITLE).length, 1);
    assert.equal(listed.topics.some((topic) => topic.title === "全体連絡"), true);
  });

  it("renames the user on existing parts", async () => {
    const app = service();
    const created = await app.createEvent(organizer, futureEvent);
    const general = await app.createTopic(organizer, created.id, { title: "全体連絡", body: "よろしく" });
    const song = await app.createSong(organizer, created.id, {
      title: "テスト",
      artist: "",
      musicalKey: "",
      notes: "",
      referenceUrl: "",
      parts: [{ part: "Cho" }],
    });
    assert.equal(song.parts[0]?.displayName, "主催太郎");
    const profile = await app.updateDisplayName(organizer, "太郎");
    assert.equal(profile.displayName, "太郎");
    const songs = await app.listSongs(organizer, created.id);
    assert.equal(songs[0]?.parts[0]?.displayName, "太郎");
    assert.equal(songs[0]?.createdByName, "太郎");
    const board = await app.listBoard(organizer, created.id);
    const fixed = board.topics.find((topic) => topic.id === PART_TRANSFER_TOPIC_ID);
    const regular = board.topics.find((topic) => topic.id === general.topic.id);
    assert.equal(fixed?.createdByName, "");
    assert.equal(regular?.createdByName, "太郎");
    const thread = await app.listMessages(organizer, created.id, general.topic.id);
    assert.equal(thread.topic.createdByName, "太郎");
    assert.equal(thread.messages[0]?.displayName, "太郎");
  });

  it("persists through the file store and the HTTP handler", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jam-"));
    const file = path.join(dir, "db.json");
    const store = new FileStore(file);
    const created = await handleApi(
      {
        method: "POST",
        pathname: "/api/events",
        query: new URLSearchParams(),
        principalHeader: encodePrincipal(organizer),
        body: { ...futureEvent, date: "2027-12-20" },
      },
      store,
    );
    assert.equal(created.status, 201);
    const eventId = (created.body as { id: string }).id;

    const denied = await handleApi(
      {
        method: "GET",
        pathname: `/api/events/${eventId}`,
        query: new URLSearchParams(),
        principalHeader: encodePrincipal(stranger),
        body: undefined,
      },
      store,
    );
    assert.equal(denied.status, 404);

    const unauthenticated = await handleApi(
      {
        method: "GET",
        pathname: "/api/events",
        query: new URLSearchParams(),
        principalHeader: null,
        body: undefined,
      },
      store,
    );
    assert.equal(unauthenticated.status, 401);

    const invite = await handleApi(
      {
        method: "POST",
        pathname: `/api/events/${eventId}/invites`,
        query: new URLSearchParams(),
        principalHeader: encodePrincipal(organizer),
        body: {},
      },
      store,
    );
    assert.equal(invite.status, 201);
    const token = (invite.body as { token: string }).token;

    const reloaded = new FileStore(file);
    const accepted = await handleApi(
      {
        method: "POST",
        pathname: `/api/invites/${token}/accept`,
        query: new URLSearchParams(),
        principalHeader: encodePrincipal(member),
        body: {},
      },
      reloaded,
    );
    assert.equal(accepted.status, 200);

    const song = await handleApi(
      {
        method: "POST",
        pathname: `/api/events/${eventId}/songs`,
        query: new URLSearchParams(),
        principalHeader: encodePrincipal(member),
        body: {
          title: "フラッシュバックス",
          artist: "",
          musicalKey: "G",
          notes: "",
          referenceUrl: "",
          parts: [{ part: "Gt2", transferable: false }],
        },
      },
      reloaded,
    );
    assert.equal(song.status, 201);

    const stillHidden = await handleApi(
      {
        method: "GET",
        pathname: "/api/events?includePast=true",
        query: new URLSearchParams("includePast=true"),
        principalHeader: encodePrincipal(stranger),
        body: undefined,
      },
      reloaded,
    );
    assert.equal(stillHidden.status, 200);
    const body = stillHidden.body as { organizing: unknown[]; participating: unknown[] };
    assert.equal(body.organizing.length, 0);
    assert.equal(body.participating.length, 0);

    const participantList = await handleApi(
      {
        method: "GET",
        pathname: `/api/events/${eventId}/participants`,
        query: new URLSearchParams(),
        principalHeader: encodePrincipal(member),
        body: undefined,
      },
      reloaded,
    );
    const people = participantList.body as { email?: string }[];
    assert.equal(people.length, 2);
    assert.equal(people.every((person) => person.email === undefined), true);

    const managerList = await handleApi(
      {
        method: "GET",
        pathname: `/api/events/${eventId}/participants`,
        query: new URLSearchParams(),
        principalHeader: encodePrincipal(organizer),
        body: undefined,
      },
      reloaded,
    );
    const managersView = managerList.body as { email?: string }[];
    assert.equal(managersView.every((person) => person.email === undefined), true);
  });

  it("mentions every participant except the author when the message contains @all", async () => {
    const app = service();
    const created = await app.createEvent(organizer, futureEvent);
    const invite = await app.createInvite(organizer, created.id, {});
    await app.acceptInvite(member, invite.token);
    await app.acceptInvite(other, invite.token);
    const topic = await app.createTopic(organizer, created.id, { title: "全体連絡", body: "@ALL 集合です" });
    assert.ok(topic.message);
    assert.equal(topic.message.mentionUserIds.includes(member.id), true);
    assert.equal(topic.message.mentionUserIds.includes(other.id), true);
    assert.equal(topic.message.mentionUserIds.includes(organizer.id), false);
    const memberBoard = await app.listBoard(member, created.id);
    const otherBoard = await app.listBoard(other, created.id);
    const organizerBoard = await app.listBoard(organizer, created.id);
    assert.equal(memberBoard.unreadCount, 1);
    assert.equal(otherBoard.unreadCount, 1);
    assert.equal(organizerBoard.unreadCount, 0);
  });

  it("saves a chord sheet URL and confirms songs with a cascading timetable", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jam-set-"));
    const store = new FileStore(path.join(dir, "db.json"));
    const app = service(store);
    const created = await app.createEvent(organizer, futureEvent);
    assert.equal(created.estimatedSongMinutes, 10);
    const invite = await app.createInvite(organizer, created.id, {});
    await app.acceptInvite(member, invite.token);
    await app.acceptInvite(other, invite.token);

    const song = await app.createSong(member, created.id, {
      title: "参考つき",
      artist: "Artist",
      musicalKey: "C",
      notes: "",
      referenceUrl: "https://example.com/audio",
      chordSheetUrl: "https://example.com/chords",
      parts: [{ part: "Vo" }],
    });
    assert.equal(song.referenceUrl, "https://example.com/audio");
    assert.equal(song.chordSheetUrl, "https://example.com/chords");
    const edited = await app.updateSong(member, created.id, song.id, {
      chordSheetUrl: "https://example.com/chords-2",
    });
    assert.equal(edited.chordSheetUrl, "https://example.com/chords-2");
    await rejects(app.updateSong(member, created.id, song.id, { chordSheetUrl: "ftp://example.com/x" }), 400);

    const titles = ["1曲目", "2曲目", "3曲目", "4曲目", "5曲目"];
    const songs = [];
    for (const title of titles) {
      songs.push(
        await app.createSong(member, created.id, {
          title,
          artist: "",
          musicalKey: "",
          notes: "",
          referenceUrl: "",
          parts: [{ part: "Gt1" }],
        }),
      );
    }
    await rejects(app.updateSong(member, created.id, songs[0].id, { status: "confirmed" }), 403, "forbidden");
    await rejects(app.setEstimatedSongMinutes(member, created.id, { estimatedSongMinutes: 10 }), 403, "forbidden");
    await rejects(app.reorderConfirmed(member, created.id, { ids: songs.map((item) => item.id) }), 403, "forbidden");
    await rejects(app.setPlannedStart(member, created.id, songs[0].id, { plannedStartTime: "14:00" }), 403, "forbidden");

    for (const item of songs) {
      await app.updateSong(organizer, created.id, item.id, { status: "confirmed" });
    }
    await app.setParticipantRole(organizer, created.id, other.id, "co-organizer");
    const withMinutes = await app.setEstimatedSongMinutes(other, created.id, { estimatedSongMinutes: 10 });
    assert.equal(withMinutes.estimatedSongMinutes, 10);
    const kept = await app.updateEvent(organizer, created.id, futureEvent);
    assert.equal(kept.estimatedSongMinutes, 10);

    const firstPass = await app.setPlannedStart(organizer, created.id, songs[0].id, { plannedStartTime: "14:00" });
    assert.deepEqual(
      firstPass.map((item) => item.plannedStartTime),
      ["14:00", "14:10", "14:20", "14:30", "14:40"],
    );
    const secondPass = await app.setPlannedStart(organizer, created.id, songs[2].id, { plannedStartTime: "15:00" });
    assert.deepEqual(
      secondPass.map((item) => item.plannedStartTime),
      ["14:00", "14:10", "15:00", "15:10", "15:20"],
    );

    const wrapped = await app.createSong(member, created.id, {
      title: "日付をまたぐ",
      artist: "",
      musicalKey: "",
      notes: "",
      referenceUrl: "",
      parts: [{ part: "Ba" }],
    });
    const late = await app.createSong(member, created.id, {
      title: "翌日の頭",
      artist: "",
      musicalKey: "",
      notes: "",
      referenceUrl: "",
      parts: [{ part: "Key1" }],
    });
    await app.updateSong(organizer, created.id, wrapped.id, { status: "confirmed" });
    await app.updateSong(organizer, created.id, late.id, { status: "confirmed" });
    const overnight = await app.setPlannedStart(organizer, created.id, wrapped.id, { plannedStartTime: "23:55" });
    const overnightById = new Map(overnight.map((item) => [item.id, item.plannedStartTime]));
    assert.equal(overnightById.get(wrapped.id), "23:55");
    assert.equal(overnightById.get(late.id), "00:05");
    assert.equal(overnightById.get(songs[0].id), "14:00");
    assert.equal(overnightById.get(songs[4].id), "15:20");

    const order = [songs[1].id, songs[0].id, songs[2].id, songs[3].id, songs[4].id, wrapped.id, late.id];
    const reordered = await app.reorderConfirmed(other, created.id, { ids: order });
    assert.deepEqual(
      reordered.map((item) => item.id),
      order,
    );
    assert.deepEqual(
      reordered.map((item) => item.setlistOrder),
      [10, 20, 30, 40, 50, 60, 70],
    );
    assert.equal(reordered[0].plannedStartTime, "14:10");
    assert.equal(reordered[1].plannedStartTime, "14:00");

    const reloaded = new FileStore(path.join(dir, "db.json"));
    const persisted = await service(reloaded).listSongs(organizer, created.id);
    const persistedChord = persisted.find((item) => item.id === song.id);
    const persistedFirst = persisted.find((item) => item.id === songs[0].id);
    const persistedLate = persisted.find((item) => item.id === late.id);
    assert.equal(persistedChord?.chordSheetUrl, "https://example.com/chords-2");
    assert.equal(persistedFirst?.status, "confirmed");
    assert.equal(persistedFirst?.plannedStartTime, "14:00");
    assert.equal(persistedLate?.plannedStartTime, "00:05");
    assert.equal(persistedLate?.setlistOrder, 70);
    const reloadedEvent = await service(reloaded).getEvent(organizer, created.id);
    assert.equal(reloadedEvent.estimatedSongMinutes, 10);
  });
});
