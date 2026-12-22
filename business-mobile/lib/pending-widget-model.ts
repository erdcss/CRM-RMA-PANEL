export const PENDING_APPLICATIONS_PATH = "/api/admin/business-widget/pending-applications";
export function canShowPendingApplications(role: unknown) {
  return role === "super_admin" || role === "admin";
}
export function parsePendingApplicationCount(payload: unknown): number | null {
  const count = (payload as {count?: unknown} | null)?.count;
  return typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : null;
}
export function isPendingApplicationsWidgetUrl(url: string | null | undefined) {
  return url === "caliskanbusiness://pending-applications" || url === "caliskanbusiness-dev://pending-applications";
}

/** UserDefaults only accepts property-list values; -1 means unavailable, not zero. */
export const UNAVAILABLE_WIDGET_COUNT = -1;
export function pendingWidgetTimeline(count: number | null, scheme: string, now = Date.now(), credential?:string) {
  const valid = typeof count === "number" && Number.isSafeInteger(count) && count >= 0;
  const current = valid ? count : UNAVAILABLE_WIDGET_COUNT;
  const shared = typeof credential === "string" && /^[a-f0-9]{64}$/.test(credential) ? {credential} : {};
  const entry = {date:new Date(now),props:{count:current,scheme,...shared}};
  return valid ? [entry,{date:new Date(now+6*60*60*1000),props:{count:UNAVAILABLE_WIDGET_COUNT,scheme,...shared}}] : [entry];
}
