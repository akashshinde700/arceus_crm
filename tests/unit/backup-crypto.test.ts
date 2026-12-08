import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BACKUP_MAGIC, backupKeyMaterial, decryptBackup, encryptBackup, isEncryptedBackup } from "@/lib/backup-crypto";

const KEY = "unit-test-backup-key";

describe("backup-crypto: at-rest encryption for nightly backups", () => {
  it("round-trips arbitrary bytes", () => {
    const plain = Buffer.from("contacts: 42, deals: 7 - PII \u{1F600}", "utf8");
    const enc = encryptBackup(plain, KEY);
    assert.deepEqual(decryptBackup(enc, KEY), plain);
  });

  it("produces a different file every time (fresh salt + iv)", () => {
    const plain = Buffer.from("same input");
    const a = encryptBackup(plain, KEY);
    const b = encryptBackup(plain, KEY);
    assert.equal(isEncryptedBackup(a), true);
    assert.equal(isEncryptedBackup(b), true);
    assert.equal(a.equals(b), false);
    // both decrypt to the same plaintext
    assert.equal(decryptBackup(a, KEY).toString(), "same input");
    assert.equal(decryptBackup(b, KEY).toString(), "same input");
  });

  it("never leaks plaintext bytes in the ciphertext region", () => {
    const secret = "very-secret-customer-phone 9822012345";
    const enc = encryptBackup(Buffer.from(secret), KEY);
    assert.equal(enc.includes(Buffer.from(secret)), false);
    assert.ok(enc.subarray(0, BACKUP_MAGIC.length).equals(BACKUP_MAGIC));
  });

  it("rejects the wrong key and any tampering (GCM tag)", () => {
    const enc = encryptBackup(Buffer.from("payload"), KEY);
    assert.throws(() => decryptBackup(enc, "wrong-key"));
    const tampered = Buffer.from(enc);
    tampered[tampered.length - 1] ^= 0xff;
    assert.throws(() => decryptBackup(tampered, KEY));
  });

  it("rejects files that are not Arceus backups", () => {
    assert.equal(isEncryptedBackup(Buffer.from("plain json backup")), false);
    assert.throws(() => decryptBackup(Buffer.from("plain json backup"), KEY));
  });

  it("key material: dedicated BACKUP_ENCRYPTION_KEY wins, CRM_API_SECRET is the fallback, neither means dev-plaintext", () => {
    assert.equal(backupKeyMaterial({}), null);
    assert.equal(backupKeyMaterial({ CRM_API_SECRET: "crm" }), "crm");
    assert.equal(backupKeyMaterial({ CRM_API_SECRET: "crm", BACKUP_ENCRYPTION_KEY: "dedicated" }), "dedicated");
    assert.equal(backupKeyMaterial({ BACKUP_ENCRYPTION_KEY: "   ", CRM_API_SECRET: "crm" }), "crm");
  });
});
