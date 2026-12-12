/** App Setting `SITE_ADMIN_USER_IDS`（カンマ区切りの userId）を Set にする。 */
export function parseSiteAdminUserIds(raw: string | undefined | null): ReadonlySet<string> {
  if (!raw) return new Set();
  const ids = raw
    .split(/[,;\s]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  return new Set(ids);
}

export function isSiteAdminUserId(userId: string, allowed: ReadonlySet<string>): boolean {
  return Boolean(userId) && allowed.has(userId);
}
