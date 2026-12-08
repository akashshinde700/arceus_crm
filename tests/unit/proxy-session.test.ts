import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { signSessionToken, signUserToken } from "@/lib/auth";

/**
 * The auth proxy (src/proxy.ts) must end the session of a member who was
 * deleted or deactivated after signing in: the cookie stays validly signed
 * for 30 days, so the signature alone would keep the lead book open to them.
 * Each test uses its own member id because the proxy caches lookups for 30 s.
 */

const SECRET = "unit-test-secret";
const g = globalThis as unknown as { __mockMember?: { role: string; active: boolean } | null };

const { proxy } = await import("@/proxy");

function req(path: string, cookie?: string) {
  return new NextRequest(`http://localhost${path}`, { headers: cookie ? { cookie: `arceus_session=${cookie}` } : {} });
}
const passes = (res: Response) => res.headers.get("x-middleware-next") === "1";
const clearsCookie = (res: Response) => /arceus_session=;/.test(res.headers.get("set-cookie") || "") && /Max-Age=0/i.test(res.headers.get("set-cookie") || "");

describe("proxy: session of a removed member", () => {
  let prevSecret: string | undefined;
  beforeEach(() => {
    prevSecret = process.env.CRM_API_SECRET;
    process.env.CRM_API_SECRET = SECRET;
  });
  afterEach(() => {
    process.env.CRM_API_SECRET = prevSecret;
    delete (g as Record<string, unknown>).__mockMember;
  });

  it("an active member's cookie passes on API and pages", async () => {
    g.__mockMember = { role: "REP", active: true };
    const cookie = signUserToken(SECRET, "active-1");
    assert.ok(passes(await proxy(req("/api/contacts", cookie))));
    assert.ok(passes(await proxy(req("/", cookie))));
  });

  it("a deleted member's cookie gets 401 on the API and the cookie is cleared", async () => {
    g.__mockMember = null; // findUnique -> null
    const res = await proxy(req("/api/contacts", signUserToken(SECRET, "deleted-1")));
    assert.equal(res.status, 401);
    assert.ok(clearsCookie(res));
  });

  it("a deactivated member is sent to /login from pages, with the cookie cleared", async () => {
    g.__mockMember = { role: "REP", active: false };
    const res = await proxy(req("/", signUserToken(SECRET, "inactive-1")));
    assert.equal(res.status, 307);
    assert.match(res.headers.get("location") || "", /\/login$/);
    assert.ok(clearsCookie(res));
  });

  it("/login with a stale cookie shows the login page (no redirect loop)", async () => {
    g.__mockMember = null;
    const res = await proxy(req("/login", signUserToken(SECRET, "deleted-2")));
    assert.ok(passes(res));
    assert.ok(clearsCookie(res));
  });

  it("a database error fails open (no data is readable without the DB anyway)", async () => {
    Object.defineProperty(globalThis, "__mockMember", {
      configurable: true,
      get() {
        throw new Error("db down");
      },
    });
    const res = await proxy(req("/api/contacts", signUserToken(SECRET, "dberror-1")));
    assert.ok(passes(res));
    assert.equal(res.headers.get("set-cookie"), null);
  });

  it("the API-secret session (no member) and webhooks need no member lookup", async () => {
    g.__mockMember = null;
    assert.ok(passes(await proxy(req("/api/contacts", signSessionToken(SECRET)))));
    assert.ok(passes(await proxy(req("/api/webhooks/whatsapp"))));
  });

  it("no cookie: API 401, page redirect to /login", async () => {
    assert.equal((await proxy(req("/api/contacts"))).status, 401);
    const page = await proxy(req("/leads"));
    assert.equal(page.status, 307);
    assert.match(page.headers.get("location") || "", /\/login\?next=%2Fleads$/);
  });
});
