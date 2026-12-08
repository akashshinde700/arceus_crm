import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { verifyAdminToken, signSessionToken, isRequestAuthorized } from "@/lib/auth";

const SECRET = "unit-test-secret";
const DAY_MS = 86_400_000;

function adminTokenFor(dayOffset: number): string {
  const payload = `crm-admin:${Math.floor(Date.now() / DAY_MS) + dayOffset}`;
  const sig = crypto.createHmac("sha256", SECRET).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

describe("verifyAdminToken: owner (API-secret) session cookies", () => {
  it("accepts today's token (what signSessionToken issues)", () => {
    assert.equal(verifyAdminToken(SECRET, signSessionToken(SECRET)), true);
  });

  it("accepts yesterday's token (cookie issued before UTC midnight)", () => {
    assert.equal(verifyAdminToken(SECRET, adminTokenFor(-1)), true);
  });

  it("rejects tokens older than a day or from the future", () => {
    assert.equal(verifyAdminToken(SECRET, adminTokenFor(-3)), false);
    assert.equal(verifyAdminToken(SECRET, adminTokenFor(2)), false);
  });

  it("rejects tampered signatures and non-admin payloads", () => {
    const good = signSessionToken(SECRET);
    const [payload] = good.split(".");
    assert.equal(verifyAdminToken(SECRET, `${payload}.deadbeef`), false);
    assert.equal(verifyAdminToken(SECRET, "crm-user:someone:0." + "0".repeat(64)), false);
    assert.equal(verifyAdminToken(SECRET, ""), false);
    assert.equal(verifyAdminToken(SECRET, null), false);
  });

  it("rejects a token signed with a different secret", () => {
    const other = `crm-admin:${Math.floor(Date.now() / DAY_MS)}.${crypto
      .createHmac("sha256", "other-secret")
      .update(`crm-admin:${Math.floor(Date.now() / DAY_MS)}`)
      .digest("hex")}`;
    assert.equal(verifyAdminToken(SECRET, other), false);
  });
});

describe("isRequestAuthorized: admin cookie path", () => {
  it("authorises a request carrying yesterday's owner cookie", () => {
    // env is read at call time; signSessionToken path is exercised with CRM_API_SECRET
    const saved = process.env.CRM_API_SECRET;
    process.env.CRM_API_SECRET = SECRET;
    try {
      const yesterday = adminTokenFor(-1);
      const fakeReq = {
        headers: new Headers(),
        cookies: { get: (name: string) => (name === "arceus_session" ? { value: yesterday } : undefined) },
      } as never;
      assert.equal(isRequestAuthorized(fakeReq), true);
    } finally {
      if (saved === undefined) delete process.env.CRM_API_SECRET;
      else process.env.CRM_API_SECRET = saved;
    }
  });
});
