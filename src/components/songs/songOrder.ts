export function reorderIds(ids: string[], dragId: string, overId: string, place: "before" | "after"): string[] {
  if (dragId === overId) return ids;
  const next = ids.filter((id) => id !== dragId);
  let index = next.indexOf(overId);
  if (index < 0) return ids;
  if (place === "after") index += 1;
  next.splice(index, 0, dragId);
  return next;
}