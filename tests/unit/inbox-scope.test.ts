import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { inboxScope } from "@/lib/inbox-scope";
import { signUserToken } from "@/lib/auth";

const SECRET = "unit-test-secret";
const g = globalThis as unknown as { __mockMember?: { role: string; active: boolean; waInstance?: string | null } | null };
const asUser = (id = "u1") =>
  new NextRequest("http://localhost/api/conversations", {
    headers: { cookie: `arceus_session=${signUserToken(SECRET, id)}` },
  });

describe("inbox scope: who sees which chats", () => {
  let saved: string | undefined;
  beforeEach(() => {
    saved = process.env.CRM_API_SECRET;
    process.env.CRM_API_SECRET = SECRET;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.CRM_API_SECRET;
    else process.env.CRM_API_SECRET = saved;
    g.__mockMember = null;
  });

  it("admins and managers see every conversation", async () => {
    for (const role of ["ADMIN", "MANAGER"]) {
      g.__mockMember = { role, active: true };
      assert.equal(await inboxScope(asUser()), null, role);
    }
  });

  it("a caller who linked a number sees chats on that number, assigned to them, or with their leads", async () => {
    g.__mockMember = { role: "CALLER", active: true, waInstance: "arceus-amit-ab12" };
    const scope = (await inboxScope(asUser("u1"))) as { OR: Record<string, unknown>[] };
    assert.deepEqual(scope.OR, [
      { assignedToId: "u1" },
      { contact: { is: { assignedToId: "u1" } } },
      { waInstance: "arceus-amit-ab12" },
    ]);
  });

  it("a caller without a linked number still sees their assigned chats and leads", async () => {
    g.__mockMember = { role: "CALLER", active: true, waInstance: null };
    const scope = (await inboxScope(asUser("u2"))) as { OR: Record<string, unknown>[] };
    assert.equal(scope.OR.length, 2);
    assert.ok(!JSON.stringify(scope).includes("waInstance"));
  });

  it("anonymous callers see nothing", async () => {
    const scope = await inboxScope(new NextRequest("http://localhost/api/conversations"));
    assert.deepEqual(scope, { id: "__none__" });
  });
});
