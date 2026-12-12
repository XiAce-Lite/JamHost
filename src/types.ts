export type Role = "organizer" | "co-organizer" | "participant";
export type PartId = "Vo" | "Cho" | "Gt1" | "Gt2" | "Ba" | "Drs" | "Key1" | "Key2" | "Other";
export type RequiredOrder = "1drink" | "1drink-or-food" | "1food" | "none";
export type SongStatus = "open" | "accepted" | "confirmed" | "played" | "declined";

export interface ClientPrincipal {
  userId: string;
  userDetails?: string;
  userRoles?: string[];
}

export interface Profile {
  id: string;
  email: string;
  displayName: string;
  updatedAt: string;
  siteAdmin?: boolean;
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

export interface EventDetail {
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
  estimatedSongMinutes?: number;
  /** 便乗解禁日（YYYY-MM-DD）。未設定なら常時便乗可。 */
  joinUnlockDate?: string | null;
  status: "active" | "deleted";
  createdAt: string;
  updatedAt: string;
  myRole: Role;
  isPast: boolean;
  memberCount: number;
}

export interface EventLists {
  organizing: EventSummary[];
  participating: EventSummary[];
}

export interface Participant {
  userId: string;
  displayName: string;
  role: Role;
  joinedAt: string;
  email?: string;
}

export interface Invite {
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
  event: {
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
    capacity: number;
    joinUnlockDate?: string | null;
  };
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

export interface GeoHit {
  lat: number;
  lon: number;
  displayName: string;
}
