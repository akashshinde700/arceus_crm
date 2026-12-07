import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { getActor, requireAdmin, ADMIN_ROLES } from "@/lib/admin";
import { signSessionToken, signUserToken } from "@/lib/auth";
import { clearFailures, recordFailure, retryAfterSec } from "@/lib/rate-limit";

const SECRET = "unit-test-secret";
const g = globalThis as unknown as { __mockMember?: { role: string; active: boolean } | null };

function req(headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost/api/x", { headers });
}
const asUser = (id = "u1") => req({ cookie: `arceus_session=${signUserToken(SECRET, id)}` });

describe("admin: getActor / requireAdmin", () => {
  let saved: string | undefined;
  beforeEach(() => {
    saved = process.env.CRM_API_SECRET;
    process.env.CRM_API_SECRET = SECRET;
    g.__mockMember = null;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.CRM_API_SECRET;
    else process.env.CRM_API_SECRET = saved;
    g.__mockMember = null;
  });

  it("treats open dev mode (no secret) as admin", async () => {
    delete process.env.CRM_API_SECRET;
    assert.equal((await getActor(req())).isAdmin, true);
  });

  it("treats the API secret and the owner session as admin", async () => {
    assert.equal((await getActor(req({ "x-api-key": SECRET }))).isAdmin, true);
    assert.equal((await getActor(req({ authorization: `Bearer ${SECRET}` }))).isAdmin, true);
    assert.equal((await getActor(req({ cookie: `arceus_session=${signSessionToken(SECRET)}` }))).isAdmin, true);
  });

  it("rejects anonymous and wrong-key callers", async () => {
    assert.equal((await getActor(req())).isAdmin, false);
    assert.equal((await getActor(req({ "x-api-key": "nope" }))).isAdmin, false);
    const denied = await requireAdmin(req());
    assert.equal(denied?.status, 403);
  });

  it("ADMIN and MANAGER members are admins, CALLER / REP are not", async () => {
    assert.deepEqual([...ADMIN_ROLES].sort(), ["ADMIN", "MANAGER"]);
    for (const [role, expected] of [["ADMIN", true], ["MANAGER", true], ["CALLER", false], ["REP", false]] as const) {
      g.__mockMember = { role, active: true };
      const actor = await getActor(asUser());
      assert.equal(actor.isAdmin, expected, role);
      assert.equal(actor.userId, "u1");
    }
  });

  it("a deactivated admin loses admin rights", async () => {
    g.__mockMember = { role: "ADMIN", active: false };
    assert.equal((await getActor(asUser())).isAdmin, false);
    assert.equal(await requireAdmin(asUser()).then((r) => r?.status), 403);
  });

  it("a forged user cookie is rejected", async () => {
    g.__mockMember = { role: "ADMIN", active: true };
    const forged = signUserToken("other-secret", "u1");
    assert.equal((await getActor(req({ cookie: `arceus_session=${forged}` }))).isAdmin, false);
  });
});

describe("rate-limit: credential failure limiter", () => {
  it("blocks after 8 failures in the window and clears on success", () => {
    const key = `test:${Math.random()}`;
    for (let i = 0; i < 7; i++) recordFailure(key);
    assert.equal(retryAfterSec(key), 0);
    recordFailure(key);
    const wait = retryAfterSec(key);
    assert.ok(wait > 0 && wait <= 15 * 60, `wait=${wait}`);
    clearFailures(key);
    assert.equal(retryAfterSec(key), 0);
  });
});
