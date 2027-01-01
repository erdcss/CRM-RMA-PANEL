import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, isPasswordHash, unusablePasswordHash, verifyPassword } from "./password-hash";
import { resolveMobileAuthSecret, resolveSessionSecret, safeEqualStrings } from "./auth-hardening";

test("hashed passwords verify, plain-text stored values never do", () => {
  const stored = hashPassword("Güçlü-Şifre-2026");
  assert.equal(isPasswordHash(stored), true);
  assert.equal(verifyPassword("Güçlü-Şifre-2026", stored), true);
  assert.equal(verifyPassword("yanlış", stored), false);
  assert.equal(verifyPassword("admin123", "admin123"), false);
  assert.equal(isPasswordHash("admin123"), false);
});

test("legacy separator format still verifies", () => {
  const compact = hashPassword("abc");
  const salt = compact.slice(6, 38);
  const hash = compact.slice(38);
  assert.equal(verifyPassword("abc", `scrypt$${salt}$${hash}`), true);
});

test("unusable hash cannot be matched by obvious guesses", () => {
  const stored = unusablePasswordHash();
  for (const guess of ["", "admin", "admin123", "system"]) assert.equal(verifyPassword(guess, stored), false);
});

test("safeEqualStrings compares exactly", () => {
  assert.equal(safeEqualStrings("abc", "abc"), true);
  assert.equal(safeEqualStrings("abc", "abd"), false);
  assert.equal(safeEqualStrings("abc", "abcd"), false);
});

test("secrets never fall back to the public default in production", () => {
  const saved = { ...process.env };
  try {
    process.env.NODE_ENV = "production";
    delete process.env.SESSION_SECRET;
    delete process.env.MOBILE_AUTH_SECRET;
    assert.throws(() => resolveSessionSecret());
    assert.throws(() => resolveMobileAuthSecret());
    process.env.MOBILE_AUTH_SECRET = "mobile-secret";
    const derived = resolveSessionSecret();
    assert.notEqual(derived, "local-rma-panel-session-secret");
    assert.notEqual(derived, "mobile-secret");
    process.env.SESSION_SECRET = "explicit";
    assert.equal(resolveSessionSecret(), "explicit");
  } finally {
    process.env = saved;
  }
});
