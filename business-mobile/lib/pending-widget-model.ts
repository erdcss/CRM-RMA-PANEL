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
