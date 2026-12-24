/**
 * Recent searches and viewed products, kept only in this browser.
 * Lists are separated per customer so accounts on a shared device never mix.
 * Only product IDs are stored: price, stock and visibility always come from
 * the live catalog.
 */
export type B2BRecentKind = "searches" | "products";

const LIMITS: Record<B2BRecentKind, number> = { searches: 10, products: 20 };

function storageKey(kind: B2BRecentKind, customerId?: number | null): string {
  return `caliskan-b2b-recent-${kind}-v1:${customerId ?? "guest"}`;
}

/** Newest first, without case-insensitive (Turkish) duplicates. */
export function withRecent(list: readonly string[], value: string, limit: number): string[] {
  const clean = value.trim().replace(/\s+/g, " ").slice(0, 100);
  if (!clean) return [...list];
  const key = clean.toLocaleLowerCase("tr-TR");
  return [clean, ...list.filter(item => item.toLocaleLowerCase("tr-TR") !== key)].slice(0, limit);
}

export function readRecent(kind: B2BRecentKind, customerId?: number | null): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(storageKey(kind, customerId)) || "[]");
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, LIMITS[kind]) : [];
  } catch {
    return [];
  }
}

export function saveRecent(kind: B2BRecentKind, values: readonly string[], customerId?: number | null): void {
  try {
    window.localStorage.setItem(storageKey(kind, customerId), JSON.stringify(values));
  } catch {
    // Storage may be full or blocked; search keeps working without history.
  }
}

export function addRecent(kind: B2BRecentKind, value: string, customerId?: number | null): void {
  saveRecent(kind, withRecent(readRecent(kind, customerId), value, LIMITS[kind]), customerId);
}
