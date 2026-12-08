#!/usr/bin/env node
/**
 * Decrypt an Arceus CRM backup file (db/backups/*.enc) back to plaintext.
 *
 * Usage:
 *   node scripts/backup-decrypt.mjs <backup.enc> <output-path>
 *
 * Key material (first match wins): BACKUP_ENCRYPTION_KEY, else CRM_API_SECRET —
 * the same values the nightly maintenance used to encrypt. Writes 0600.
 * The format must stay in sync with src/lib/backup-crypto.ts.
 */
import crypto from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const MAGIC = Buffer.from("ARCEUSBK1\n");
const SALT_LEN = 16, IV_LEN = 12, TAG_LEN = 16;

const [, , input, output] = process.argv;
if (!input || !output) {
  console.error("Usage: node scripts/backup-decrypt.mjs <backup.enc> <output-path>");
  process.exit(2);
}
const keyMaterial = (process.env.BACKUP_ENCRYPTION_KEY || process.env.CRM_API_SECRET || "").trim();
if (!keyMaterial) {
  console.error("Set BACKUP_ENCRYPTION_KEY (or CRM_API_SECRET) — the same key the backup was encrypted with.");
  process.exit(2);
}
const enc = readFileSync(input);
if (enc.length <= MAGIC.length + SALT_LEN + IV_LEN + TAG_LEN || !enc.subarray(0, MAGIC.length).equals(MAGIC)) {
  console.error("Not an encrypted Arceus backup (bad magic or truncated file).");
  process.exit(1);
}
let off = MAGIC.length;
const salt = enc.subarray(off, (off += SALT_LEN));
const iv = enc.subarray(off, (off += IV_LEN));
const tag = enc.subarray(off, (off += TAG_LEN));
const ciphertext = enc.subarray(off);
const key = crypto.scryptSync(keyMaterial, salt, 32);
try {
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(MAGIC);
  decipher.setAuthTag(tag);
  writeFileSync(output, Buffer.concat([decipher.update(ciphertext), decipher.final()]), { mode: 0o600 });
  console.log(`Decrypted ${input} -> ${output} (mode 0600)`);
} catch {
  console.error("Decryption failed — wrong key or corrupt/tampered file.");
  process.exit(1);
}
