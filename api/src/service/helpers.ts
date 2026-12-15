import { HttpError, type ClaimedPart, type PartId, type Song } from "../domain/types";
import { partKey } from "../domain/text";

export function asRecord(body: unknown): Record<string, unknown> {
  return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
}

export function parseIdList(raw: Record<string, unknown>, emptyMessage: string): string[] {
  if (!Array.isArray(raw.ids) || raw.ids.some((id) => typeof id !== "string")) {
    throw new HttpError(400, emptyMessage, "validation");
  }
  return raw.ids as string[];
}

export function findPartIndex(song: Song, part: PartId, otherLabel?: string | null): number {
  const key = partKey(part, otherLabel ?? null);
  return song.parts.findIndex((item) => partKey(item.part, item.otherLabel) === key);
}

export function findPart(song: Song, part: PartId, otherLabel?: string | null): ClaimedPart | undefined {
  const index = findPartIndex(song, part, otherLabel);
  return index < 0 ? undefined : song.parts[index];
}

export function reorderSongsByIds(
  songs: Song[],
  ids: string[],
  assignOrder: (song: Song, index: number) => void,
  mismatchMessage: string,
  unknownMessage: string,
): Song[] {
  if (ids.length !== songs.length || new Set(ids).size !== ids.length) {
    throw new HttpError(400, mismatchMessage, "validation");
  }
  const byId = new Map(songs.map((song) => [song.id, song]));
  const next: Song[] = [];
  ids.forEach((id, index) => {
    const song = byId.get(id);
    if (!song) throw new HttpError(400, unknownMessage, "validation");
    assignOrder(song, index);
    next.push(song);
  });
  return next;
}
