import crypto from "node:crypto";

/**
 * Password hashing for team-member logins.
 *
 * Uses Node's built-in scrypt (no external dependency): a random 16-byte salt
 * per password and a 64-byte derived key. Stored format:
 *   scrypt:<saltHex>:<hashHex>
 */

const KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, KEYLEN);
  return `scrypt:${salt.toString("hex")}:${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored) return false;
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const salt = Buffer.from(parts[1], "hex");
  const expected = Buffer.from(parts[2], "hex");
  if (salt.length === 0 || expected.length !== KEYLEN) return false;
  const actual = crypto.scryptSync(password, salt, KEYLEN);
  return crypto.timingSafeEqual(expected, actual);
}

/** Login-ready accounts need a hash; a missing hash means "cannot sign in yet". */
export function isPasswordSet(stored: string | null | undefined): boolean {
  return Boolean(stored && stored.startsWith("scrypt:"));
}
