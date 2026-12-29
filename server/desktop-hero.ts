import type { Express, RequestHandler } from "express";
import { randomBytes } from "node:crypto";
import { DESKTOP_HERO_MAX_BANNERS, normalizeHeroGradient, type DesktopHero, type DesktopHeroBanner } from "../shared/desktop-hero";
import { pool } from "./db";
import { ensurePrivateProductSchema } from "./b2b-private-products";
import { safeBannerLink } from "./homepage-media";

// Kept outside b2b_home_layout: the mobile app and other services rewrite that
// record as a whole and would drop fields they do not know.
const HERO_KEY = "b2b_desktop_hero";
const validId = /^[a-f0-9]{32}$/;
const pixels = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0 && Number(value) <= 16384 ? Number(value) : undefined;

export function normalizeDesktopHero(raw: any): DesktopHero {
  const input = raw && typeof raw === "object" ? raw : {};
  const interval = Number(input.intervalMs);
  const banners: DesktopHeroBanner[] = (Array.isArray(input.banners) ? input.banners : [])
    .filter((item: any) => validId.test(String(item?.imageId || "")))
    .slice(0, DESKTOP_HERO_MAX_BANNERS)
    .map((item: any) => ({
      id: validId.test(String(item.id || "")) ? String(item.id) : randomBytes(16).toString("hex"),
      title: typeof item.title === "string" ? item.title.trim().slice(0, 120) : "",
      imageId: String(item.imageId),
      imageWidth: pixels(item.imageWidth),
      imageHeight: pixels(item.imageHeight),
      gradient: normalizeHeroGradient(item.gradient),
      showButtons: item.showButtons === true,
      ...safeBannerLink(item),
    }));
  return {
    enabled: input.enabled !== false,
    autoPlay: input.autoPlay !== false,
    intervalMs: Number.isFinite(interval) && interval > 0 ? Math.min(15000, Math.max(2500, Math.round(interval))) : 5000,
    banners,
  };
}

export async function getDesktopHero(): Promise<DesktopHero> {
  if (!pool) return normalizeDesktopHero({});
  const result = await pool.query("SELECT value FROM platform_settings WHERE key=$1", [HERO_KEY]);
  try {
    return normalizeDesktopHero(JSON.parse(String(result.rows[0]?.value || "{}")));
  } catch {
    return normalizeDesktopHero({});
  }
}

export function registerDesktopHeroRoutes(app: Express, requireAdmin: RequestHandler) {
  app.get("/api/public/desktop-hero", async (_req, res) => {
    try {
      const hero = await getDesktopHero();
      // A product reserved for one customer must not be linked from the public page.
      const productIds = hero.banners.filter(item => item.linkType === "product").map(item => String(item.productId));
      if (pool && productIds.length) {
        await ensurePrivateProductSchema();
        const reserved = await pool.query(
          "SELECT id::text AS id FROM b2b_products WHERE assigned_customer_id IS NOT NULL AND id::text = ANY($1::text[])", [productIds]);
        const hidden = new Set(reserved.rows.map(row => String(row.id)));
        hero.banners = hero.banners.filter(item => item.linkType !== "product" || !hidden.has(String(item.productId)));
      }
      res.setHeader("Cache-Control", "no-store, max-age=0");
      return res.json(hero);
    } catch (error) {
      console.error("Desktop hero load failed:", error);
      return res.status(500).json({ error: "Üst alan yüklenemedi" });
    }
  });

  app.get("/api/admin/desktop-hero", requireAdmin, async (_req, res) => {
    try {
      return res.json(await getDesktopHero());
    } catch (error) {
      console.error("Admin desktop hero load failed:", error);
      return res.status(500).json({ error: "Masaüstü üst alan ayarları alınamadı" });
    }
  });

  app.put("/api/admin/desktop-hero", requireAdmin, async (req, res) => {
    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    try {
      const hero = normalizeDesktopHero(req.body);
      await pool.query(
        `INSERT INTO platform_settings (key,value,updated_at) VALUES ($1,$2,NOW())
         ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()`,
        [HERO_KEY, JSON.stringify(hero)],
      );
      return res.json(hero);
    } catch (error) {
      console.error("Admin desktop hero save failed:", error);
      return res.status(500).json({ error: "Masaüstü üst alan kaydedilemedi" });
    }
  });
}
