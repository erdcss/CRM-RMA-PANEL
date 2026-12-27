import type { Express, RequestHandler } from "express";
import { pool } from "./db";
import { parseStockAlertProduct } from "./b2b-stock-alerts";

let ready: Promise<void> | null = null;
function ensureFavorites(): Promise<void> {
  if (!pool) return Promise.reject(new Error("Veritabanı bağlantısı yok"));
  if (!ready) {
    ready = pool.query(`CREATE TABLE IF NOT EXISTS b2b_favorites (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_kind TEXT NOT NULL CHECK(product_kind IN ('b2b','marketplace')),
      product_id TEXT NOT NULL CHECK(length(product_id) BETWEEN 1 AND 80),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY(user_id,product_kind,product_id))`).then(() => undefined).catch(error => { ready = null; throw error; });
  }
  return ready;
}

/** Favourite products of the signed-in customer. */
export function registerB2BFavoriteRoutes(app: Express, requireB2B: RequestHandler) {
  app.get("/api/b2b/favorites", requireB2B, async (_req, res) => {
    try {
      await ensureFavorites();
      const rows = await pool!.query(
        "SELECT product_kind AS kind,product_id AS id FROM b2b_favorites WHERE user_id=$1 ORDER BY created_at DESC LIMIT 2000",
        [(res.locals as any).b2bUser.id]);
      res.setHeader("Cache-Control", "private, no-store");
      return res.json(rows.rows);
    } catch (error) {
      console.error("Favourites load failed", error);
      return res.status(503).json({ error: "Favorileriniz alınamadı" });
    }
  });
  const change = (sql: string, favorite: boolean): RequestHandler => async (req, res) => {
    const ref = parseStockAlertProduct(req.params.kind, req.params.id);
    if (!ref) return res.status(400).json({ error: "Ürün bilgisi geçersiz" });
    try {
      await ensureFavorites();
      await pool!.query(sql, [(res.locals as any).b2bUser.id, ref.kind, ref.id]);
      return res.json({ favorite });
    } catch (error) {
      console.error("Favourite change failed", error);
      return res.status(503).json({ error: "Favori kaydedilemedi. Lütfen tekrar deneyin." });
    }
  };
  app.put("/api/b2b/favorites/:kind/:id", requireB2B, change(
    "INSERT INTO b2b_favorites(user_id,product_kind,product_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", true));
  app.delete("/api/b2b/favorites/:kind/:id", requireB2B, change(
    "DELETE FROM b2b_favorites WHERE user_id=$1 AND product_kind=$2 AND product_id=$3", false));
}
