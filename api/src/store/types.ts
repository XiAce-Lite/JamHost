import type {
  BoardMessage,
  BoardRead,
  BoardTopic,
  EventRecord,
  Invite,
  Membership,
  PushSubscriptionRecord,
  Song,
  UserProfile,
} from "../domain/types";

export interface Store {
  /** 同一プロセス内の読み書きを直列化し、パートの取り合いを失わないようにする。 */
  transaction<T>(fn: () => Promise<T>): Promise<T>;

  getUser(id: string): Promise<UserProfile | null>;
  upsertUser(user: UserProfile): Promise<void>;

  getEvent(id: string): Promise<EventRecord | null>;
  listEvents(): Promise<EventRecord[]>;
  upsertEvent(event: EventRecord): Promise<void>;

  getMembership(eventId: string, userId: string): Promise<Membership | null>;
  listMembershipsByUser(userId: string): Promise<Membership[]>;
  listMembershipsByEvent(eventId: string): Promise<Membership[]>;
  upsertMembership(membership: Membership): Promise<void>;
  deleteMembership(eventId: string, userId: string): Promise<void>;

  getInvite(token: string): Promise<Invite | null>;
  listInvitesByEvent(eventId: string): Promise<Invite[]>;
  upsertInvite(invite: Invite): Promise<void>;

  listSongs(eventId: string): Promise<Song[]>;
  getSong(eventId: string, songId: string): Promise<Song | null>;
  upsertSong(song: Song): Promise<void>;
  deleteSong(eventId: string, songId: string): Promise<void>;

  listTopics(eventId: string): Promise<BoardTopic[]>;
  getTopic(eventId: string, topicId: string): Promise<BoardTopic | null>;
  upsertTopic(topic: BoardTopic): Promise<void>;
  listMessages(eventId: string): Promise<BoardMessage[]>;
  upsertMessage(message: BoardMessage): Promise<void>;
  listReads(eventId: string, userId: string): Promise<BoardRead[]>;
  upsertRead(read: BoardRead): Promise<void>;
  deleteTopicBundle(eventId: string, topicId: string): Promise<void>;

  listPushSubscriptions(userId: string): Promise<PushSubscriptionRecord[]>;
  upsertPushSubscription(sub: PushSubscriptionRecord): Promise<void>;
  deletePushSubscription(userId: string, endpointHash: string): Promise<void>;
}
