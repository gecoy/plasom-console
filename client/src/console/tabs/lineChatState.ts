export const LINE_TEXT_LIMIT = 5000;

export function uniqueById<T extends { id: string }>(items: T[]) {
  const seen = new Set<string>();
  return items.filter(({ id }) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export function mergeLatestById<T extends { id: string }>(items: T[], latest: T[]) {
  const merged = new Map(items.map((item) => [item.id, item]));
  latest.forEach((item) => merged.set(item.id, item));
  return Array.from(merged.values());
}

export function mergeLineHistory<T extends { id: string }>(pages: { items: T[] }[]) {
  const merged = new Map<string, T>();
  pages.slice().reverse().flatMap((page) => page.items).forEach((item) => merged.set(item.id, item));
  return Array.from(merged.values());
}

export function mergeLineConversations<T extends { id: string; lastMessageAt: string | null }>(
  existing: T[],
  refreshed: T[],
) {
  const merged = new Map(existing.map((item) => [item.id, item]));
  refreshed.forEach((item) => merged.set(item.id, item));
  return Array.from(merged.values()).sort((a, b) => {
    const timeA = a.lastMessageAt ? Date.parse(a.lastMessageAt) : Number.NEGATIVE_INFINITY;
    const timeB = b.lastMessageAt ? Date.parse(b.lastMessageAt) : Number.NEGATIVE_INFINITY;
    const safeTimeA = Number.isNaN(timeA) ? Number.NEGATIVE_INFINITY : timeA;
    const safeTimeB = Number.isNaN(timeB) ? Number.NEGATIVE_INFINITY : timeB;
    return safeTimeB - safeTimeA || b.id.localeCompare(a.id);
  });
}
