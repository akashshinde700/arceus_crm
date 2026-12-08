import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword, isPasswordSet } from "@/lib/password";

describe("password: scrypt hashing", () => {
  it("round-trips and never stores the plaintext", () => {
    const stored = hashPassword("correct horse battery staple");
    assert.ok(stored.startsWith("scrypt:"));
    assert.ok(!stored.includes("correct horse battery staple"));
    assert.equal(verifyPassword("correct horse battery staple", stored), true);
  });

  it("rejects wrong passwords and malformed hashes", () => {
    const stored = hashPassword("hunter2-not-really");
    assert.equal(verifyPassword("hunter3", stored), false);
    assert.equal(verifyPassword("hunter2-not-really", "not-a-hash"), false);
    assert.equal(verifyPassword("hunter2-not-really", "scrypt:zz:zz"), false);
    assert.equal(verifyPassword("hunter2-not-really", null), false);
  });

  it("isPasswordSet only accepts real scrypt hashes", () => {
    assert.equal(isPasswordSet(hashPassword("x".repeat(12))), true);
    assert.equal(isPasswordSet(""), false);
    assert.equal(isPasswordSet(null), false);
    assert.equal(isPasswordSet("bcrypt:abc"), false);
  });
});
