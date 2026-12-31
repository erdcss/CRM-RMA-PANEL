import { useQuery } from "@tanstack/react-query";

export type BrandingConfig = {
  admin_logo?: string | null;
  admin_favicon?: string | null;
  b2b_logo?: string | null;
  b2b_favicon?: string | null;
  b2b_footer_banner?: string | null;
  b2b_mobile_logo?: string | null;
  b2b_mobile_android_icon?: string | null;
  b2b_mobile_splash?: string | null;
  business_mobile_logo?: string | null;
  business_mobile_splash?: string | null;
  dukkan_logo?: string | null;
  dukkan_splash?: string | null;
};

const STORAGE_KEY = "caliskan-branding-v1";

async function fetchBranding(): Promise<BrandingConfig> {
  const response = await fetch("/api/public/branding", { credentials: "include" });
  if (!response.ok) return {};
  const branding = await response.json() as BrandingConfig;
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(branding)); } catch { /* optional */ }
  return branding;
}

/** Last visit's logo addresses, so the cached logo is shown at once and downloaded once. */
function rememberedBranding(): BrandingConfig | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
    return value && typeof value === "object" && !Array.isArray(value) ? value as BrandingConfig : undefined;
  } catch { return undefined; }
}

export function useBranding() {
  return useQuery<BrandingConfig>({
    queryKey: ["/api/public/branding"],
    queryFn: fetchBranding,
    staleTime: 60_000,
    placeholderData: rememberedBranding,
  });
}
