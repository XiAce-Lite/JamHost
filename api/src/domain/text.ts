import {
  MAX_CAPACITY,
  PART_IDS,
  REQUIRED_ORDERS,
  SONG_STATUSES,
  type EventInput,
  type PartClaimInput,
  type PartId,
  type RequiredOrder,
  type SongStatus,
} from "./types";
import { HttpError } from "./types";

export function normalizeTitle(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\u3000・･·\-‐−–—_]/g, "")
    .replace(/[！!？?。．.、,，]/g, "");
}

export function partKey(part: PartId, otherLabel: string | null | undefined): string {
  if (part === "Other") return `Other:${(otherLabel ?? "").trim().toLowerCase()}`;
  return part;
}

export function partLabel(part: PartId, otherLabel?: string | null): string {
  const labels: Record<PartId, string> = {
    Vo: "ボーカル",
    Cho: "コーラス",
    Gt1: "ギター1",
    Gt2: "ギター2",
    Ba: "ベース",
    Drs: "ドラム",
    Key1: "キーボード1",
    Key2: "キーボード2",
    Other: otherLabel?.trim() ? `その他（${otherLabel.trim()}）` : "その他",
  };
  return labels[part];
}

export function emailsEqual(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function clockMinutes(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  const minute = Number(match[2]);
  if (minute % 5 !== 0) return null;
  return Number(match[1]) * 60 + minute;
}

/** 10:00 を先頭にした並び。01:00〜07:00 は選べない。 */
export function sessionTimeRank(value: string): number {
  const minutes = clockMinutes(value);
  if (minutes === null || (minutes >= 60 && minutes <= 7 * 60)) return Number.POSITIVE_INFINITY;
  const ten = 10 * 60;
  return minutes >= ten ? minutes - ten : minutes + (24 * 60 - ten);
}

export function eventEndMs(event: { date: string; startTime: string; endTime: string }): number {
  const end = event.endTime || event.startTime || "23:55";
  const start = event.startTime || end;
  const startMin = clockMinutes(start);
  const endMin = clockMinutes(end);
  let day = event.date;
  if (startMin !== null && endMin !== null && endMin < startMin) {
    const [year, month, date] = event.date.split("-").map(Number);
    day = new Date(Date.UTC(year, month - 1, date + 1)).toISOString().slice(0, 10);
  }
  return Date.parse(`${day}T${end}:00+09:00`);
}

/** 便乗解禁日未設定なら常に true。設定時は日本時間その日 0:00 以降（当日含む）。 */
export function isJoinUnlocked(event: { joinUnlockDate?: string | null }, now: Date): boolean {
  const day = typeof event.joinUnlockDate === "string" ? event.joinUnlockDate.trim() : "";
  if (!day) return true;
  return now.getTime() >= Date.parse(`${day}T00:00:00+09:00`);
}

function bad(message: string): never {
  throw new HttpError(400, message, "validation");
}

function trimmed(value: unknown, label: string, max: number, required: boolean): string {
  if (typeof value !== "string") bad(`${label}を入力してください`);
  const text = value.trim();
  if (required && !text) bad(`${label}を入力してください`);
  if (text.length > max) bad(`${label}は${max}文字以内にしてください`);
  return text;
}

function optionalText(value: unknown, label: string, max: number): string {
  if (value === undefined || value === null || value === "") return "";
  return trimmed(value, label, max, false);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isAllowedSessionTime(value: string): boolean {
  return Number.isFinite(sessionTimeRank(value));
}

export function isIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function money(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 1_000_000) {
    bad(`${label}は0以上の整数（円）で入力してください`);
  }
  return value;
}

function coord(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "number" || !Number.isFinite(value)) bad(`${label}の形式が正しくありません`);
  return value;
}

function httpUrl(value: string): string {
  if (!value) return "";
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    bad("参考URLは http または https で入力してください");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    bad("参考URLは http または https で入力してください");
  }
  return value;
}

export function parseEventInput(body: unknown, opts?: { allowPast?: boolean; now?: Date }): EventInput {
  if (!body || typeof body !== "object") bad("入力内容を確認してください");
  const raw = body as Record<string, unknown>;
  const title = trimmed(raw.title, "タイトル", 80, true);
  const date = trimmed(raw.date, "日付", 10, true);
  const openTime = trimmed(raw.openTime, "開場時刻", 5, true);
  const startTime = trimmed(raw.startTime, "開始時刻", 5, true);
  const endTime = trimmed(raw.endTime, "終了時刻", 5, true);
  if (!isIsoDate(date)) bad("日付の形式が正しくありません");
  for (const [label, value] of [
    ["開場時刻", openTime],
    ["開始時刻", startTime],
    ["終了時刻", endTime],
  ] as const) {
    if (!isAllowedSessionTime(value)) bad(`${label}は5分単位で、1:00〜7:00は選べません`);
  }
  if (!(sessionTimeRank(openTime) <= sessionTimeRank(startTime) && sessionTimeRank(startTime) <= sessionTimeRank(endTime))) {
    bad("時刻は 開場 → 開始 → 終了 の順にしてください");
  }
  const venueName = optionalText(raw.venueName, "会場名", 80);
  const address = optionalText(raw.address, "住所", 200);
  const lat = coord(raw.lat, "緯度");
  const lon = coord(raw.lon, "経度");
  if ((lat === null) !== (lon === null)) bad("地図の位置は緯度と経度をセットで指定してください");
  if (lat !== null && (lat < -90 || lat > 90)) bad("緯度の範囲が正しくありません");
  if (lon !== null && (lon < -180 || lon > 180)) bad("経度の範囲が正しくありません");
  const requiredOrder = raw.requiredOrder;
  if (typeof requiredOrder !== "string" || !(REQUIRED_ORDERS as readonly string[]).includes(requiredOrder)) {
    bad("オーダーの種類を選んでください");
  }
  let capacity = 30;
  if (raw.capacity !== undefined && raw.capacity !== null && raw.capacity !== "") {
    if (typeof raw.capacity !== "number" || !Number.isInteger(raw.capacity) || raw.capacity < 1 || raw.capacity > MAX_CAPACITY) {
      bad(`定員は1〜${MAX_CAPACITY}人です`);
    }
    capacity = raw.capacity;
  }
  const input: EventInput = {
    title,
    date,
    openTime,
    startTime,
    endTime,
    venueName,
    address,
    lat,
    lon,
    participationFee: money(raw.participationFee, "参加費"),
    firstDrinkPrice: money(raw.firstDrinkPrice, "1杯目の料金"),
    requiredOrder: requiredOrder as RequiredOrder,
    otherFees: optionalText(raw.otherFees, "その他の費用", 200),
    description: optionalText(raw.description, "説明", 4000),
    capacity,
    estimatedSongMinutes: parseEstimatedMinutes(raw.estimatedSongMinutes),
    joinUnlockDate: parseJoinUnlockDate(raw.joinUnlockDate),
  };
  if (!opts?.allowPast && opts?.now && eventEndMs(input) <= opts.now.getTime()) {
    bad("終了時刻が過去になっています");
  }
  return input;
}

function parseJoinUnlockDate(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") bad("便乗解禁日の形式が正しくありません");
  const day = value.trim();
  if (!isIsoDate(day)) bad("便乗解禁日の形式が正しくありません");
  return day;
}

function parseEstimatedMinutes(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 60) {
    bad("1曲あたりの想定時間は1〜60分です");
  }
  return value;
}

export function parseClockTime(value: unknown): string {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    bad("演奏開始想定時間は HH:MM で入力してください");
  }
  return value;
}

export function addMinutesToClock(value: string, minutes: number): string {
  const [hour, minute] = value.split(":").map(Number);
  const total = (((hour * 60 + minute + minutes) % (24 * 60)) + 24 * 60) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function parseDisplayName(value: unknown): string {
  return trimmed(value, "表示名", 40, true).replace(/[\r\n]+/g, " ");
}

export function parsePartClaims(value: unknown): PartClaimInput[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) bad("パートの指定が正しくありません");
  const seen = new Set<string>();
  const claims: PartClaimInput[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") bad("パートの指定が正しくありません");
    const raw = item as Record<string, unknown>;
    const part = raw.part;
    if (typeof part !== "string" || !(PART_IDS as readonly string[]).includes(part)) {
      bad("パートの種類が正しくありません");
    }
    const otherLabel = part === "Other" ? trimmed(raw.otherLabel, "その他のパート名", 30, true) : null;
    const key = partKey(part as PartId, otherLabel);
    if (seen.has(key)) bad("同じパートが重複しています");
    seen.add(key);
    claims.push({
      part: part as PartId,
      otherLabel,
      transferable: Boolean(raw.transferable),
    });
  }
  return claims;
}

export function parseSongInput(body: unknown): {
  title: string;
  artist: string;
  musicalKey: string;
  notes: string;
  referenceUrl: string;
  chordSheetUrl: string;
  parts: PartClaimInput[];
} {
  if (!body || typeof body !== "object") bad("入力内容を確認してください");
  const raw = body as Record<string, unknown>;
  const title = trimmed(raw.title, "曲名", 80, true);
  const referenceUrl = httpUrl(optionalText(raw.referenceUrl, "参考URL", 500));
  const chordSheetUrl = httpUrl(optionalText(raw.chordSheetUrl, "参考コード譜のURL", 500));
  return {
    title,
    artist: optionalText(raw.artist, "アーティスト", 80),
    musicalKey: optionalText(raw.musicalKey, "キー", 32),
    notes: optionalText(raw.notes, "メモ", 1000),
    referenceUrl,
    chordSheetUrl,
    parts: parsePartClaims(raw.parts),
  };
}

export function parseSongUpdate(body: unknown): {
  title?: string;
  artist?: string;
  musicalKey?: string;
  notes?: string;
  referenceUrl?: string;
  chordSheetUrl?: string;
  status?: SongStatus;
} {
  if (!body || typeof body !== "object") bad("入力内容を確認してください");
  const raw = body as Record<string, unknown>;
  const update: {
    title?: string;
    artist?: string;
    musicalKey?: string;
    notes?: string;
    referenceUrl?: string;
    chordSheetUrl?: string;
    status?: SongStatus;
  } = {};
  if ("title" in raw) update.title = trimmed(raw.title, "曲名", 80, true);
  if ("artist" in raw) update.artist = optionalText(raw.artist, "アーティスト", 80);
  if ("musicalKey" in raw) update.musicalKey = optionalText(raw.musicalKey, "キー", 32);
  if ("notes" in raw) update.notes = optionalText(raw.notes, "メモ", 1000);
  if ("referenceUrl" in raw) update.referenceUrl = httpUrl(optionalText(raw.referenceUrl, "参考URL", 500));
  if ("chordSheetUrl" in raw) update.chordSheetUrl = httpUrl(optionalText(raw.chordSheetUrl, "参考コード譜のURL", 500));
  if ("status" in raw) {
    if (typeof raw.status !== "string" || !(SONG_STATUSES as readonly string[]).includes(raw.status)) {
      bad("曲の状態が正しくありません");
    }
    update.status = raw.status as SongStatus;
  }
  if (Object.keys(update).length === 0) bad("変更内容がありません");
  return update;
}

export function parseEmail(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") bad("メールアドレスの形式が正しくありません");
  const email = value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) {
    bad("メールアドレスの形式が正しくありません");
  }
  return email;
}

export function isManagerRole(role: string): boolean {
  return role === "organizer" || role === "co-organizer";
}
