/**
 * Encryption at rest for the nightly backups in db/backups/.
 *
 * Key hierarchy (first match wins):
 *   1. BACKUP_ENCRYPTION_KEY  - dedicated key, set this if you want backups to
 *      survive CRM_API_SECRET rotation (recommended for production).
 *   2. CRM_API_SECRET         - zero-config fallback; encrypting with the app
 *      secret beats writing plaintext PII to disk.
 *   3. neither set            - development single-user mode: plaintext, as before.
 *
 * Format of a .enc backup:
 *   MAGIC ("ARCEUSBK1\n") | salt (16B) | iv (12B) | GCM tag (16B) | ciphertext
 * Key = scrypt(keyMaterial, salt, 32) — a fresh random salt per file, so each
 * backup encrypts under its own derived key.
 *
 * Restore: node scripts/backup-decrypt.mjs <backup.enc> <output-path>
 */
import crypto from "node:crypto";

export const BACKUP_MAGIC = Buffer.from("ARCEUSBK1\n");
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;

/** Which key material to use, or null when neither secret is configured. */
export function backupKeyMaterial(env: Record<string, string | undefined> = process.env): string | null {
  const dedicated = (env.BACKUP_ENCRYPTION_KEY || "").trim();
  if (dedicated) return dedicated;
  const crm = (env.CRM_API_SECRET || "").trim();
  if (crm) return crm;
  return null;
}

/** True when a file buffer looks like an encrypted backup. */
export function isEncryptedBackup(buf: Buffer): boolean {
  return buf.length > BACKUP_MAGIC.length + SALT_LEN + IV_LEN + TAG_LEN && buf.subarray(0, BACKUP_MAGIC.length).equals(BACKUP_MAGIC);
}

export function encryptBackup(plain: Buffer, keyMaterial: string): Buffer {
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = crypto.scryptSync(keyMaterial, salt, 32);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(BACKUP_MAGIC);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([BACKUP_MAGIC, salt, iv, cipher.getAuthTag(), ciphertext]);
}

/** Throws on wrong key, bad magic, or truncated/tampered input. */
export function decryptBackup(enc: Buffer, keyMaterial: string): Buffer {
  if (!isEncryptedBackup(enc)) throw new Error("Not an encrypted Arceus backup (bad magic or truncated file).");
  let off = BACKUP_MAGIC.length;
  const salt = enc.subarray(off, (off += SALT_LEN));
  const iv = enc.subarray(off, (off += IV_LEN));
  const tag = enc.subarray(off, (off += TAG_LEN));
  const ciphertext = enc.subarray(off);
  const key = crypto.scryptSync(keyMaterial, salt, 32);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(BACKUP_MAGIC);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}
