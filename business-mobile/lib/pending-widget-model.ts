export const PENDING_APPLICATIONS_PATH = "/api/admin/business-widget/pending-applications";
export function canShowPendingApplications(role: unknown) {
  return role === "super_admin" || role === "admin";
}
export function parsePendingApplicationCount(payload: unknown): number | null {
  const count = (payload as {count?: unknown} | null)?.count;
  return typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : null;
}
/** Today's paid sales in TRY, or null when the server could not provide them. */
export function parseSalesToday(payload: unknown): number | null {
  const sales = (payload as {salesToday?: unknown} | null)?.salesToday;
  return typeof sales === "number" && Number.isFinite(sales) && sales >= 0 ? sales : null;
}
export function isPendingApplicationsWidgetUrl(url: string | null | undefined) {
  return url === "caliskanbusiness://pending-applications" || url === "caliskanbusiness-dev://pending-applications";
}

/** UserDefaults only accepts property-list values; -1 means unavailable, not zero. */
export const UNAVAILABLE_WIDGET_COUNT = -1;
/** A cold start may keep the timeline only if it belongs to the signed-in account's credential. */
export function canKeepWidgetTimeline(stored: string | undefined, own: string | undefined) {
  return typeof own === "string" && /^[a-f0-9]{64}$/.test(own) && stored === own;
}
export function pendingWidgetTimeline(count: number | null, scheme: string, now = Date.now(), credential?:string, sales: number | null = null) {
  const valid = typeof count === "number" && Number.isSafeInteger(count) && count >= 0;
  const current = valid ? count : UNAVAILABLE_WIDGET_COUNT;
  const shared = typeof credential === "string" && /^[a-f0-9]{64}$/.test(credential) ? {credential} : {};
  const today = valid && typeof sales === "number" && Number.isFinite(sales) && sales >= 0 ? sales : UNAVAILABLE_WIDGET_COUNT;
  const entry = {date:new Date(now),props:{count:current,sales:today,scheme,...shared}};
  return valid ? [entry,{date:new Date(now+6*60*60*1000),props:{count:UNAVAILABLE_WIDGET_COUNT,sales:UNAVAILABLE_WIDGET_COUNT,scheme,...shared}}] : [entry];
}
