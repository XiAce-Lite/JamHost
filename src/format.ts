import type { PartId, RequiredOrder, Role, SongStatus } from "./types";

export const ORDER_OPTIONS: { value: RequiredOrder; label: string }[] = [
  { value: "1drink", label: "1ドリンク" },
  { value: "1drink-or-food", label: "1ドリンク or 1フード" },
  { value: "1food", label: "1フード" },
  { value: "none", label: "オーダー不要" },
];

export const PART_OPTIONS: { id: PartId; label: string }[] = [
  { id: "Vo", label: "ボーカル (Vo)" },
  { id: "Cho", label: "コーラス (Cho)" },
  { id: "Gt1", label: "ギター1 (Gt1)" },
  { id: "Gt2", label: "ギター2 (Gt2)" },
  { id: "Ba", label: "ベース (Ba)" },
  { id: "Drs", label: "ドラム (Drs)" },
  { id: "Key1", label: "キーボード1 (Key1)" },
  { id: "Key2", label: "キーボード2 (Key2)" },
  { id: "Other", label: "その他" },
];

export const STANDARD_PARTS = PART_OPTIONS.filter((part) => part.id !== "Other");

export const STATUS_LABEL: Record<SongStatus, string> = {
  open: "希望",
  accepted: "採用",
  confirmed: "成立",
  played: "演奏済",
  declined: "見送り",
};

export const ROLE_LABEL: Record<Role, string> = {
  organizer: "主催",
  "co-organizer": "共同管理者",
  participant: "参加者",
};

export function orderLabel(value: RequiredOrder): string {
  return ORDER_OPTIONS.find((item) => item.value === value)?.label ?? value;
}

/** 便乗解禁日未設定なら true。設定時は日本時間のカレンダー日で当日を含む。 */
export function isJoinUnlocked(joinUnlockDate: string | null | undefined, now = new Date()): boolean {
  const day = typeof joinUnlockDate === "string" ? joinUnlockDate.trim() : "";
  if (!day) return true;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return today >= day;
}

export function costSummary(fee: number | null, drink: number | null, order: RequiredOrder): {
  headline: string;
  total: string;
} {
  const yen = (value: number) => `${value.toLocaleString("ja-JP")}円`;
  const feeText = fee === null ? "未設定" : yen(fee);
  const includesDrink = order === "1drink" || order === "1drink-or-food";
  let extra = orderLabel(order);
  if (includesDrink) extra = drink === null ? "1ドリンク" : `1ドリンク ${yen(drink)}`;
  if (order === "1food") extra = "1フード";
  if (order === "none") extra = "オーダー不要";
  const known = fee !== null && (!includesDrink || drink !== null);
  const totalValue = (fee ?? 0) + (includesDrink ? (drink ?? 0) : 0);
  return {
    headline: `${feeText} + ${extra}`,
    total: known ? yen(totalValue) : "未設定",
  };
}

export function formatJapaneseDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const utc = new Date(Date.UTC(y, m - 1, d));
  const week = "日月火水木金土"[utc.getUTCDay()] ?? "";
  return `${y}年${m}月${d}日（${week}）`;
}

export function formatYen(value: number | null): string {
  if (value === null || value === undefined) return "未設定";
  if (value === 0) return "無料";
  return `${value.toLocaleString("ja-JP")}円`;
}

export function partKey(part: PartId, otherLabel?: string | null): string {
  if (part === "Other") return `Other:${(otherLabel ?? "").trim().toLowerCase()}`;
  return part;
}

export function partDisplayLabel(part: PartId, otherLabel?: string | null): string {
  return part === "Other" ? (otherLabel?.trim() || "その他") : part;
}

export function isLocalDevHost(hostname = typeof window !== "undefined" ? window.location.hostname : ""): boolean {
  return /^(localhost|127\.0\.0\.1)$/.test(hostname);
}

export function defaultEventDate(): string {
  const jst = new Date(Date.now() + 9 * 60 * 60 * 1000 + 7 * 24 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10);
}

export function safeReturnPath(value: string | null): string {
  if (!value) return "/";
  let path = value;
  if (/^https?:\/\//i.test(path)) {
    try {
      const url = new URL(path);
      if (typeof window === "undefined" || url.origin !== window.location.origin) return "/";
      path = `${url.pathname}${url.search}`;
    } catch {
      return "/";
    }
  }
  if (!path.startsWith("/") || path.startsWith("//")) return "/";
  return path;
}
