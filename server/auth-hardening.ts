import { createHash, createHmac, timingSafeEqual } from "crypto";
import type { NextFunction, Request, Response } from "express";
import { eq } from "drizzle-orm";
import { users } from "@shared/schema";
import { hashPassword, isPasswordHash, unusablePasswordHash, verifyPassword } from "./password-hash";

const DEV_ONLY_SECRET = "local-rma-panel-session-secret";
const isProduction = () => process.env.NODE_ENV === "production";

/** Secret for signed mobile bearer tokens. Never falls back to a known value in production. */
export function resolveMobileAuthSecret(): string {
  const secret = process.env.MOBILE_AUTH_SECRET?.trim() || process.env.SESSION_SECRET?.trim();
  if (secret) return secret;
  if (isProduction()) {
    throw new Error("MOBILE_AUTH_SECRET veya SESSION_SECRET tanımlı değil; üretimde sabit anahtar kullanılamaz.");
  }
  return DEV_ONLY_SECRET;
}

/**
 * Secret for express-session cookies. SESSION_SECRET wins; otherwise a key is
 * derived from MOBILE_AUTH_SECRET so the public fallback is never used in production.
 */
export function resolveSessionSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit) return explicit;
  const mobile = process.env.MOBILE_AUTH_SECRET?.trim();
  if (mobile) {
    if (isProduction()) {
      console.warn("SESSION_SECRET tanımlı değil; oturum anahtarı MOBILE_AUTH_SECRET'tan türetiliyor. Ayrı bir SESSION_SECRET tanımlayın.");
    }
    return createHmac("sha256", mobile).update("express-session:v1").digest("base64url");
  }
  if (isProduction()) {
    throw new Error("SESSION_SECRET tanımlı değil; üretimde sabit oturum anahtarı kullanılamaz.");
  }
  return DEV_ONLY_SECRET;
}

/** Constant-time string comparison (compares SHA-256 digests so lengths never leak). */
export function safeEqualStrings(a: string, b: string): boolean {
  const x = createHash("sha256").update(String(a)).digest();
  const y = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(x, y) && String(a).length === String(b).length;
}

type Bucket = { failures: number; resetAt: number };

/**
 * In-memory failed-login limiter (each service runs a single replica).
 * Counts only responses with 401/403; a successful login clears the
 * identifier's bucket.
 */
export function createLoginRateLimiter(options?: {
  windowMs?: number;
  maxPerIdentifier?: number;
  maxPerIp?: number;
}) {
  const windowMs = options?.windowMs ?? 15 * 60 * 1000;
  const maxPerIdentifier = options?.maxPerIdentifier ?? 10;
  const maxPerIp = options?.maxPerIp ?? 50;
  const buckets = new Map<string, Bucket>();

  const read = (key: string, now: number) => {
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) return undefined;
    return bucket;
  };
  const bump = (key: string, now: number) => {
    const bucket = read(key, now);
    if (bucket) bucket.failures += 1;
    else buckets.set(key, { failures: 1, resetAt: now + windowMs });
  };

  const sweep = setInterval(() => {
    const now = Date.now();
    buckets.forEach((bucket, key) => {
      if (bucket.resetAt <= now) buckets.delete(key);
    });
  }, windowMs);
  sweep.unref?.();

  return function loginRateLimit(req: Request, res: Response, next: NextFunction) {
    const now = Date.now();
    const ip = String(req.ip || req.socket?.remoteAddress || "unknown");
    const rawIdentifier = req.body?.username ?? req.body?.email ?? "";
    const identifier = typeof rawIdentifier === "string" ? rawIdentifier.trim().toLowerCase().slice(0, 254) : "";
    const ipKey = `ip:${ip}`;
    const idKey = `id:${req.path}:${identifier}`;

    const ipBucket = read(ipKey, now);
    const idBucket = identifier ? read(idKey, now) : undefined;
    const blocked =
      (ipBucket && ipBucket.failures >= maxPerIp ? ipBucket : undefined) ||
      (idBucket && idBucket.failures >= maxPerIdentifier ? idBucket : undefined);
    if (blocked) {
      const retryAfter = Math.max(1, Math.ceil((blocked.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfter));
      return res.status(429).json({ error: "Çok fazla hatalı giriş denemesi. Lütfen birkaç dakika sonra tekrar deneyin." });
    }

    res.on("finish", () => {
      const at = Date.now();
      if (res.statusCode === 401 || res.statusCode === 403) {
        bump(ipKey, at);
        if (identifier) bump(idKey, at);
      } else if (res.statusCode >= 200 && res.statusCode < 300 && identifier) {
        buckets.delete(idKey);
      }
    });
    return next();
  };
}

/**
 * One-time startup migration:
 * - hashes any password still stored as plain text (no lock-out: same password keeps working),
 * - replaces the well-known seed credentials (admin/admin123, system/system) with unusable hashes.
 * The primary admin can still sign in with PRIMARY_ADMIN_EMAIL + PRIMARY_ADMIN_TEMP_PASSWORD or Supabase.
 */
export async function upgradeLegacyPasswords(db: any): Promise<void> {
  const rows: Array<{ id: number; username: string; password: string }> = await db
    .select({ id: users.id, username: users.username, password: users.password })
    .from(users);
  let hashed = 0;
  let disabled = 0;
  for (const row of rows) {
    if (isPasswordHash(row.password)) {
      // A hashed copy of the seed password is just as guessable.
      if (row.username === "admin" && verifyPassword("admin123", row.password)) {
        await db.update(users).set({ password: unusablePasswordHash() }).where(eq(users.id, row.id));
        disabled += 1;
      }
      continue;
    }
    const isKnownDefault =
      (row.username === "admin" && row.password === "admin123") ||
      (row.username === "system" && row.password === "system");
    const next = isKnownDefault ? unusablePasswordHash() : hashPassword(String(row.password ?? ""));
    await db.update(users).set({ password: next }).where(eq(users.id, row.id));
    if (isKnownDefault) disabled += 1;
    else hashed += 1;
  }
  if (hashed || disabled) {
    console.warn(`Şifre geçişi: ${hashed} düz metin şifre hash'lendi, ${disabled} varsayılan şifre devre dışı bırakıldı.`);
  }
}
