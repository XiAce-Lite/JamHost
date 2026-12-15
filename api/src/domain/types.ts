export const MAX_CAPACITY = 30;

export const PART_IDS = ["Vo", "Cho", "Gt1", "Gt2", "Ba", "Drs", "Key1", "Key2", "Other"] as const;
export type PartId = (typeof PART_IDS)[number];

export const STANDARD_PARTS: PartId[] = ["Vo", "Cho", "Gt1", "Gt2", "Ba", "Drs", "Key1", "Key2"];

export const REQUIRED_ORDERS = ["1drink", "1drink-or-food", "1food", "none"] as const;
export type RequiredOrder = (typeof REQUIRED_ORDERS)[number];

export const SONG_STATUSES = ["open", "accepted", "confirmed", "played", "declined"] as const;
export type SongStatus = (typeof SONG_STATUSES)[number];

export type Role = "organizer" | "co-organizer" | "participant";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  roles: string[];
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  updatedAt: string;
}

export interface EventRecord {
  id: string;
  title: string;
  date: string;
  openTime: string;
  startTime: string;
  endTime: string;
  venueName: string;
  address: string;
  lat: number | null;
  lon: number | null;
  participationFee: number | null;
  firstDrinkPrice: number | null;
  requiredOrder: RequiredOrder;
  otherFees: string;
  description: string;
  organizerId: string;
  capacity: number;
  status: "active" | "deleted";
  /** 管理者が固定トピックを削除したあとは、掲示板表示では作り直さない。 */
  transferTopicRemoved?: boolean;
  estimatedSongMinutes?: number;
  /**
   * 便乗解禁日（YYYY-MM-DD）。未設定・null なら常時便乗可。
   * その日の 0:00（日本時間）以降に便乗できる（当日を含む）。
   */
  joinUnlockDate?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Membership {
  eventId: string;
  userId: string;
  role: Role;
  email: string;
  displayName: string;
  joinedAt: string;
}

export interface Invite {
  token: string;
  eventId: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  maxUses: number | null;
  useCount: number;
  revokedAt: string | null;
  emailRestriction: string | null;
}

export interface ClaimedPart {
  part: PartId;
  otherLabel: string | null;
  userId: string;
  displayName: string;
  transferable: boolean;
  claimedAt: string;
}

export interface Song {
  id: string;
  eventId: string;
  title: string;
  artist: string;
  musicalKey: string;
  notes: string;
  referenceUrl: string;
  chordSheetUrl?: string;
  status: SongStatus;
  sortOrder: number;
  setlistOrder?: number;
  plannedStartTime?: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  parts: ClaimedPart[];
}

export interface EventInput {
  title: string;
  date: string;
  openTime: string;
  startTime: string;
  endTime: string;
  venueName: string;
  address: string;
  lat: number | null;
  lon: number | null;
  participationFee: number | null;
  firstDrinkPrice: number | null;
  requiredOrder: RequiredOrder;
  otherFees: string;
  description: string;
  capacity: number;
  estimatedSongMinutes?: number;
  joinUnlockDate?: string | null;
}

export interface PartClaimInput {
  part: PartId;
  otherLabel?: string | null;
  transferable?: boolean;
}

export interface SongInput {
  title: string;
  artist: string;
  musicalKey: string;
  notes: string;
  referenceUrl: string;
  chordSheetUrl: string;
  parts: PartClaimInput[];
}

export interface SongUpdate {
  title?: string;
  artist?: string;
  musicalKey?: string;
  notes?: string;
  referenceUrl?: string;
  status?: SongStatus;
}

export const PART_TRANSFER_TOPIC_ID = "part-transfer";
export const PART_TRANSFER_TOPIC_TITLE = "パート譲渡の相談";

export interface BoardTopic {
  id: string;
  eventId: string;
  title: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface BoardMessage {
  id: string;
  eventId: string;
  topicId: string;
  userId: string;
  displayName: string;
  body: string;
  mentionUserIds: string[];
  createdAt: string;
}

export interface BoardRead {
  eventId: string;
  userId: string;
  topicId: string;
  lastReadAt: string;
}

/** Web Push の購読（端末ごと）。endpoint のハッシュを行キーにする。 */
export interface PushSubscriptionRecord {
  userId: string;
  endpoint: string;
  endpointHash: string;
  p256dh: string;
  auth: string;
  userAgent: string;
  createdAt: string;
  updatedAt: string;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "HttpError";
  }
}
