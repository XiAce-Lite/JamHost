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
import type { Store } from "./types";

export interface DbShape {
  users: UserProfile[];
  events: EventRecord[];
  members: Membership[];
  invites: Invite[];
  songs: Song[];
  topics: BoardTopic[];
  messages: BoardMessage[];
  reads: BoardRead[];
  pushSubscriptions: PushSubscriptionRecord[];
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export class MemoryStore implements Store {
  protected users: UserProfile[] = [];
  protected events: EventRecord[] = [];
  protected members: Membership[] = [];
  protected invites: Invite[] = [];
  protected songs: Song[] = [];
  protected topics: BoardTopic[] = [];
  protected messages: BoardMessage[] = [];
  protected reads: BoardRead[] = [];
  protected pushSubscriptions: PushSubscriptionRecord[] = [];
  private tail: Promise<unknown> = Promise.resolve();

  transaction<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.tail.then(() => fn());
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  protected dump(): DbShape {
    return {
      users: this.users,
      events: this.events,
      members: this.members,
      invites: this.invites,
      songs: this.songs,
      topics: this.topics,
      messages: this.messages,
      reads: this.reads,
      pushSubscriptions: this.pushSubscriptions,
    };
  }

  protected hydrate(data: DbShape): void {
    this.users = data.users ?? [];
    this.events = data.events ?? [];
    this.members = data.members ?? [];
    this.invites = data.invites ?? [];
    this.songs = data.songs ?? [];
    this.topics = data.topics ?? [];
    this.messages = data.messages ?? [];
    this.reads = data.reads ?? [];
    this.pushSubscriptions = data.pushSubscriptions ?? [];
  }

  protected async onWrite(): Promise<void> {
    return;
  }

  async getUser(id: string): Promise<UserProfile | null> {
    return clone(this.users.find((user) => user.id === id) ?? null);
  }

  async upsertUser(user: UserProfile): Promise<void> {
    const copy = clone(user);
    const index = this.users.findIndex((item) => item.id === copy.id);
    if (index >= 0) this.users[index] = copy;
    else this.users.push(copy);
    await this.onWrite();
  }

  async getEvent(id: string): Promise<EventRecord | null> {
    return clone(this.events.find((event) => event.id === id) ?? null);
  }

  async listEvents(): Promise<EventRecord[]> {
    return clone(this.events);
  }

  async upsertEvent(event: EventRecord): Promise<void> {
    const copy = clone(event);
    const index = this.events.findIndex((item) => item.id === copy.id);
    if (index >= 0) this.events[index] = copy;
    else this.events.push(copy);
    await this.onWrite();
  }

  async getMembership(eventId: string, userId: string): Promise<Membership | null> {
    return clone(this.members.find((item) => item.eventId === eventId && item.userId === userId) ?? null);
  }

  async listMembershipsByUser(userId: string): Promise<Membership[]> {
    return clone(this.members.filter((item) => item.userId === userId));
  }

  async listMembershipsByEvent(eventId: string): Promise<Membership[]> {
    return clone(this.members.filter((item) => item.eventId === eventId));
  }

  async upsertMembership(membership: Membership): Promise<void> {
    const copy = clone(membership);
    const index = this.members.findIndex((item) => item.eventId === copy.eventId && item.userId === copy.userId);
    if (index >= 0) this.members[index] = copy;
    else this.members.push(copy);
    await this.onWrite();
  }

  async deleteMembership(eventId: string, userId: string): Promise<void> {
    this.members = this.members.filter((item) => !(item.eventId === eventId && item.userId === userId));
    await this.onWrite();
  }

  async getInvite(token: string): Promise<Invite | null> {
    return clone(this.invites.find((item) => item.token === token) ?? null);
  }

  async listInvitesByEvent(eventId: string): Promise<Invite[]> {
    return clone(this.invites.filter((item) => item.eventId === eventId));
  }

  async upsertInvite(invite: Invite): Promise<void> {
    const copy = clone(invite);
    const index = this.invites.findIndex((item) => item.token === copy.token);
    if (index >= 0) this.invites[index] = copy;
    else this.invites.push(copy);
    await this.onWrite();
  }

  async listSongs(eventId: string): Promise<Song[]> {
    return clone(this.songs.filter((item) => item.eventId === eventId));
  }

  async getSong(eventId: string, songId: string): Promise<Song | null> {
    return clone(this.songs.find((item) => item.eventId === eventId && item.id === songId) ?? null);
  }

  async upsertSong(song: Song): Promise<void> {
    const copy = clone(song);
    const index = this.songs.findIndex((item) => item.eventId === copy.eventId && item.id === copy.id);
    if (index >= 0) this.songs[index] = copy;
    else this.songs.push(copy);
    await this.onWrite();
  }

  async deleteSong(eventId: string, songId: string): Promise<void> {
    this.songs = this.songs.filter((item) => !(item.eventId === eventId && item.id === songId));
    await this.onWrite();
  }

  async listTopics(eventId: string): Promise<BoardTopic[]> {
    return clone(this.topics.filter((item) => item.eventId === eventId));
  }

  async getTopic(eventId: string, topicId: string): Promise<BoardTopic | null> {
    return clone(this.topics.find((item) => item.eventId === eventId && item.id === topicId) ?? null);
  }

  async upsertTopic(topic: BoardTopic): Promise<void> {
    const copy = clone(topic);
    const index = this.topics.findIndex((item) => item.eventId === copy.eventId && item.id === copy.id);
    if (index >= 0) this.topics[index] = copy;
    else this.topics.push(copy);
    await this.onWrite();
  }

  async listMessages(eventId: string): Promise<BoardMessage[]> {
    return clone(this.messages.filter((item) => item.eventId === eventId));
  }

  async upsertMessage(message: BoardMessage): Promise<void> {
    const copy = clone(message);
    const index = this.messages.findIndex((item) => item.id === copy.id);
    if (index >= 0) this.messages[index] = copy;
    else this.messages.push(copy);
    await this.onWrite();
  }

  async listReads(eventId: string, userId: string): Promise<BoardRead[]> {
    return clone(this.reads.filter((item) => item.eventId === eventId && item.userId === userId));
  }

  async upsertRead(read: BoardRead): Promise<void> {
    const copy = clone(read);
    const index = this.reads.findIndex(
      (item) => item.eventId === copy.eventId && item.userId === copy.userId && item.topicId === copy.topicId,
    );
    if (index >= 0) this.reads[index] = copy;
    else this.reads.push(copy);
    await this.onWrite();
  }

  async deleteTopicBundle(eventId: string, topicId: string): Promise<void> {
    this.topics = this.topics.filter((item) => !(item.eventId === eventId && item.id === topicId));
    this.messages = this.messages.filter((item) => !(item.eventId === eventId && item.topicId === topicId));
    this.reads = this.reads.filter((item) => !(item.eventId === eventId && item.topicId === topicId));
    await this.onWrite();
  }

  async listPushSubscriptions(userId: string): Promise<PushSubscriptionRecord[]> {
    return clone(this.pushSubscriptions.filter((item) => item.userId === userId));
  }

  async upsertPushSubscription(sub: PushSubscriptionRecord): Promise<void> {
    const copy = clone(sub);
    const index = this.pushSubscriptions.findIndex(
      (item) => item.userId === copy.userId && item.endpointHash === copy.endpointHash,
    );
    if (index >= 0) this.pushSubscriptions[index] = copy;
    else this.pushSubscriptions.push(copy);
    await this.onWrite();
  }

  async deletePushSubscription(userId: string, endpointHash: string): Promise<void> {
    this.pushSubscriptions = this.pushSubscriptions.filter(
      (item) => !(item.userId === userId && item.endpointHash === endpointHash),
    );
    await this.onWrite();
  }
}
