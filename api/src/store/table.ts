import { RestError, TableClient } from "@azure/data-tables";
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

const TABLES = {
  users: "JamUsers",
  events: "JamEvents",
  members: "JamMembers",
  userMembers: "JamUserMembers",
  invites: "JamInvites",
  eventInvites: "JamEventInvites",
  songs: "JamSongs",
  topics: "JamBoardTopics",
  messages: "JamBoardMessages",
  reads: "JamBoardReads",
  pushSubscriptions: "JamPushSubscriptions",
} as const;

function key(value: string): string {
  return encodeURIComponent(value);
}

function notFound(error: unknown): boolean {
  return error instanceof RestError && error.statusCode === 404;
}

function alreadyExists(error: unknown): boolean {
  return error instanceof RestError && error.statusCode === 409;
}

export class TableStore implements Store {
  private readonly tables = new Map<string, TableClient>();
  private readonly ready: Promise<void>;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(connectionString: string) {
    for (const name of Object.values(TABLES)) {
      this.tables.set(name, TableClient.fromConnectionString(connectionString, name));
    }
    this.ready = this.createTables();
  }

  private async createTables(): Promise<void> {
    await Promise.all(
      [...this.tables.values()].map(async (client) => {
        try {
          await client.createTable();
        } catch (error) {
          if (!alreadyExists(error)) throw error;
        }
      }),
    );
  }

  transaction<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.tail.then(async () => {
      await this.ready;
      return fn();
    });
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private client(name: string): TableClient {
    const client = this.tables.get(name);
    if (!client) throw new Error(`unknown table ${name}`);
    return client;
  }

  private async readJson<T>(table: string, partitionKey: string, rowKey: string): Promise<T | null> {
    try {
      const entity = await this.client(table).getEntity<{ json: string }>(partitionKey, rowKey);
      return JSON.parse(entity.json) as T;
    } catch (error) {
      if (notFound(error)) return null;
      throw error;
    }
  }

  private async writeJson(table: string, partitionKey: string, rowKey: string, value: unknown): Promise<void> {
    await this.client(table).upsertEntity(
      { partitionKey, rowKey, json: JSON.stringify(value) },
      "Replace",
    );
  }

  private async listJson<T>(table: string, partitionKey: string): Promise<T[]> {
    const items: T[] = [];
    const filter = `PartitionKey eq '${partitionKey}'`;
    for await (const entity of this.client(table).listEntities<{ json: string }>({
      queryOptions: { filter },
    })) {
      if (typeof entity.json === "string") items.push(JSON.parse(entity.json) as T);
    }
    return items;
  }

  private async remove(table: string, partitionKey: string, rowKey: string): Promise<void> {
    try {
      await this.client(table).deleteEntity(partitionKey, rowKey);
    } catch (error) {
      if (!notFound(error)) throw error;
    }
  }

  async getUser(id: string): Promise<UserProfile | null> {
    return this.readJson<UserProfile>(TABLES.users, "user", key(id));
  }

  async upsertUser(user: UserProfile): Promise<void> {
    await this.writeJson(TABLES.users, "user", key(user.id), user);
  }

  async getEvent(id: string): Promise<EventRecord | null> {
    return this.readJson<EventRecord>(TABLES.events, "event", key(id));
  }

  async listEvents(): Promise<EventRecord[]> {
    return this.listJson<EventRecord>(TABLES.events, "event");
  }

  async upsertEvent(event: EventRecord): Promise<void> {
    await this.writeJson(TABLES.events, "event", key(event.id), event);
  }

  async getMembership(eventId: string, userId: string): Promise<Membership | null> {
    return this.readJson<Membership>(TABLES.members, key(eventId), key(userId));
  }

  async listMembershipsByUser(userId: string): Promise<Membership[]> {
    return this.listJson<Membership>(TABLES.userMembers, key(userId));
  }

  async listMembershipsByEvent(eventId: string): Promise<Membership[]> {
    return this.listJson<Membership>(TABLES.members, key(eventId));
  }

  async upsertMembership(membership: Membership): Promise<void> {
    await this.writeJson(TABLES.members, key(membership.eventId), key(membership.userId), membership);
    await this.writeJson(TABLES.userMembers, key(membership.userId), key(membership.eventId), membership);
  }

  async deleteMembership(eventId: string, userId: string): Promise<void> {
    await this.remove(TABLES.members, key(eventId), key(userId));
    await this.remove(TABLES.userMembers, key(userId), key(eventId));
  }

  async getInvite(token: string): Promise<Invite | null> {
    return this.readJson<Invite>(TABLES.invites, "invite", key(token));
  }

  async listInvitesByEvent(eventId: string): Promise<Invite[]> {
    return this.listJson<Invite>(TABLES.eventInvites, key(eventId));
  }

  async upsertInvite(invite: Invite): Promise<void> {
    await this.writeJson(TABLES.invites, "invite", key(invite.token), invite);
    await this.writeJson(TABLES.eventInvites, key(invite.eventId), key(invite.token), invite);
  }

  async listSongs(eventId: string): Promise<Song[]> {
    return this.listJson<Song>(TABLES.songs, key(eventId));
  }

  async getSong(eventId: string, songId: string): Promise<Song | null> {
    return this.readJson<Song>(TABLES.songs, key(eventId), key(songId));
  }

  async upsertSong(song: Song): Promise<void> {
    await this.writeJson(TABLES.songs, key(song.eventId), key(song.id), song);
  }

  async deleteSong(eventId: string, songId: string): Promise<void> {
    await this.remove(TABLES.songs, key(eventId), key(songId));
  }

  async listTopics(eventId: string): Promise<BoardTopic[]> {
    return this.listJson<BoardTopic>(TABLES.topics, key(eventId));
  }

  async getTopic(eventId: string, topicId: string): Promise<BoardTopic | null> {
    return this.readJson<BoardTopic>(TABLES.topics, key(eventId), key(topicId));
  }

  async upsertTopic(topic: BoardTopic): Promise<void> {
    await this.writeJson(TABLES.topics, key(topic.eventId), key(topic.id), topic);
  }

  async listMessages(eventId: string): Promise<BoardMessage[]> {
    return this.listJson<BoardMessage>(TABLES.messages, key(eventId));
  }

  async upsertMessage(message: BoardMessage): Promise<void> {
    await this.writeJson(TABLES.messages, key(message.eventId), key(message.id), message);
  }

  async listReads(eventId: string, userId: string): Promise<BoardRead[]> {
    return (await this.listJson<BoardRead>(TABLES.reads, key(eventId))).filter((item) => item.userId === userId);
  }

  async upsertRead(read: BoardRead): Promise<void> {
    await this.writeJson(TABLES.reads, key(read.eventId), key(`${read.userId}:${read.topicId}`), read);
  }

  async deleteTopicBundle(eventId: string, topicId: string): Promise<void> {
    await this.remove(TABLES.topics, key(eventId), key(topicId));
    const messages = await this.listJson<BoardMessage>(TABLES.messages, key(eventId));
    for (const message of messages) {
      if (message.topicId === topicId) await this.remove(TABLES.messages, key(eventId), key(message.id));
    }
    const reads = await this.listJson<BoardRead>(TABLES.reads, key(eventId));
    for (const read of reads) {
      if (read.topicId === topicId) {
        await this.remove(TABLES.reads, key(eventId), key(`${read.userId}:${read.topicId}`));
      }
    }
  }

  async listPushSubscriptions(userId: string): Promise<PushSubscriptionRecord[]> {
    return this.listJson<PushSubscriptionRecord>(TABLES.pushSubscriptions, key(userId));
  }

  async upsertPushSubscription(sub: PushSubscriptionRecord): Promise<void> {
    await this.writeJson(TABLES.pushSubscriptions, key(sub.userId), key(sub.endpointHash), sub);
  }

  async deletePushSubscription(userId: string, endpointHash: string): Promise<void> {
    await this.remove(TABLES.pushSubscriptions, key(userId), key(endpointHash));
  }
}
