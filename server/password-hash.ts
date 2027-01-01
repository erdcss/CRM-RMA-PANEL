import { randomBytes, scryptSync, timingSafeEqual } from "crypto";

// Stored format: "scrypt" + 32 hex salt + 128 hex hash (166 chars).
// "scrypt$salt$hash" is also accepted for older/test fixtures.
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt${salt}${hash}`;
}

function parseStoredHash(stored: string): { salt: string; expectedHex: string } | null {
  let salt = "";
  let expectedHex = "";
  if (stored.startsWith("scrypt$")) {
    const parts = stored.split("$");
    salt = parts[1] || "";
    expectedHex = parts[2] || "";
  } else if (stored.startsWith("scrypt") && stored.length === 166) {
    salt = stored.slice(6, 38);
    expectedHex = stored.slice(38);
  } else {
    return null;
  }
  if (!/^[0-9a-f]{32}$/i.test(salt) || !/^[0-9a-f]{128}$/i.test(expectedHex)) return null;
  return { salt, expectedHex };
}

/** True when the stored value is a scrypt hash this module can verify. */
export function isPasswordHash(stored: unknown): boolean {
  return typeof stored === "string" && parseStoredHash(stored) !== null;
}

/**
 * Verifies a password against a scrypt hash. Plain-text stored values are
 * never accepted: upgradeLegacyPasswords() hashes them once at startup.
 */
export function verifyPassword(password: string, stored: string): boolean {
  if (typeof password !== "string" || typeof stored !== "string") return false;
  const parsed = parseStoredHash(stored);
  if (!parsed) return false;
  const actual = scryptSync(password, parsed.salt, 64);
  const expected = Buffer.from(parsed.expectedHex, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** A hash of a random secret nobody knows: the account cannot be used with a password. */
export function unusablePasswordHash(): string {
  return hashPassword(randomBytes(32).toString("hex"));
}
