import { getBusinessSession, getBusinessToken } from "./auth";
import { businessReadCache } from "./read-cache";
import { getBusinessReviewFixture } from "./review-fixtures";
import { isSupplierDemoPath, supplierDemo } from "./supplier-demo";

const API = (process.env.EXPO_PUBLIC_API_URL || "https://admin.ecalisgan.com").replace(/\/$/, "");

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const session = await getBusinessSession();
  if (!session?.token) throw new Error("Oturum bulunamadı");
  if (session.user.role === "business_reviewer") {
    // Use the exact production screen components with isolated sample data.
    // The server already rejects reviewer access to real APIs. Never make a
    // privileged HTTP request for this account, including GET requests.
    const method = String(init.method || "GET").toUpperCase();
    // Supplier demo edits are kept in memory only and never leave the phone.
    if (isSupplierDemoPath(path)) return supplierDemo(path, method, init.body) as T;
    if (method !== "GET") {
      throw new Error("İnceleme hesabında veri değiştirilemez. Bu işlemler yalnızca yetkili işletme hesabında kullanılabilir.");
    }
    return getBusinessReviewFixture(path) as T;
  }

  const mutation = !["GET", "HEAD"].includes(String(init.method || "GET").toUpperCase());
  if (mutation) businessReadCache.clear();
  try {
  const response = await fetch(`${API}${path.startsWith("/") ? path : `/${path}`}`, {
    ...init,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.token}`,
      ...(init.headers || {}),
    },
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) businessReadCache.clear();
    throw new Error(payload?.error || payload?.message || `İstek başarısız (HTTP ${response.status})`);
  }

  return payload as T;
  } finally {
    if (mutation) businessReadCache.clear();
  }
}

// Only explicitly opted-in list/dashboard reads are shared. Details, messages,
// financial operations and other sensitive requests keep the existing live API.
export const BUSINESS_PRODUCTS_PATH = "/api/admin/b2b-products?view=business-list&images=deferred";
export const BUSINESS_ORDERS_PATH = "/api/admin/orders?view=business-list";
const cachedReads = new Set([
  BUSINESS_PRODUCTS_PATH, BUSINESS_ORDERS_PATH, "/api/admin/dashboard-overview", "/api/admin/orders",
  "/api/admin/b2b-applications",
]);
// Only catalog metadata can stay visible while a newer request is in flight.
// Stock/prices are refreshed by apiRead using the usual 10-second freshness.
export function productCardImageOrigin() { return API; }
export function peekBusinessRead<T>(path: string): T | undefined {
  return cachedReads.has(path) ? businessReadCache.peek<T>(getBusinessToken(), path, path === BUSINESS_PRODUCTS_PATH ? 5 * 60 * 1000 : undefined) : undefined;
}
export function apiRead<T>(path: string, force = false): Promise<T> {
  if (!cachedReads.has(path)) return apiFetch<T>(path);
  return businessReadCache.read<T>(getBusinessToken(), path, async () => {
    if (path !== BUSINESS_PRODUCTS_PATH) return apiFetch<T>(path);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const result = await apiFetch<T>(path, {signal: controller.signal});
      if (controller.signal.aborted) throw new Error("Ürün yükleme zaman aşımına uğradı. Tekrar deneyin.");
      if (!Array.isArray(result)) throw new Error("Ürün listesi alınamadı. Tekrar deneyin.");
      return result;
    } catch (error) {
      if (controller.signal.aborted) throw new Error("Ürün yükleme zaman aşımına uğradı. Tekrar deneyin.");
      throw error;
    } finally { clearTimeout(timer); }
  }, force);
}

