import type { EventRecord, Role, UserProfile } from "../domain/types";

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
