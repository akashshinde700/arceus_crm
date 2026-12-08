import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { consumeHourlyQuota } from "@/lib/rate-limit";
import { signUserToken } from "@/lib/auth";

/**
 * Deals API member-guard tests + hourly usage quota, with a stubbed Prisma
 * layer (same pattern as followup-counts-route.test.ts).
 *
 * Covers the 2026-12-08 audit hardening: members can only touch deals
 * assigned to them (or unassigned), only admins can reassign/delete, the
 * sender of a deal activity is always the caller, and the email/AI/upload
 * quota primitive actually blocks after the limit.
 */

const SECRET = "unit-test-secret";
const g = globalThis as unknown as {
  __mockModel?: Record<string, unknown>;
  __mockMember?: { role: string; active: boolean } | null;
  __calls?: Record<string, unknown>[];
};

const dealFindUnique = async () => ({ id: "d1", title: "Deal", assignedToId: "u1", stage: "NEW_ENQUIRY", closedAt: null, contactId: null });
const dealRow = (id = "d1") => ({ id, title: "Deal", value: 0, currency: "INR", stage: "NEW_ENQUIRY", probability: 15, contactId: null, machineId: null, quantity: 1, quoteNumber: null, assignedToId: "u1", expectedCloseDate: null, notes: null, closedAt: null, createdAt: new Date(), updatedAt: new Date(), contact: null, assignedTo: null, machine: null });

const POST = (await import("@/app/api/deals/route")).POST;
const PATCH_DELETE = (await import("@/app/api/deals/[id]/route"));
const PATCH = PATCH_DELETE.PATCH;
const DELETE = PATCH_DELETE.DELETE;

function memberReq(url: string, init?: { method?: string; body?: unknown; cookieUser?: string }) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (init?.cookieUser) headers.cookie = `arceus_session=${signUserToken(SECRET, init.cookieUser)}`;
  return new NextRequest(`http://localhost${url}`, {
    method: init?.method ?? "GET",
    headers,
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe("consumeHourlyQuota", () => {
  it("allows up to the limit then blocks with a retry hint", () => {
    const key = `test:${Date.now()}:${Math.random()}`;
    for (let i = 0; i < 3; i++) {
      assert.equal(consumeHourlyQuota(key, 3).allowed, true);
    }
    const blocked = consumeHourlyQuota(key, 3);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSec > 0);
  });

  it("tracks keys independently", () => {
    const a = `test:${Date.now()}:a:${Math.random()}`;
    const b = `test:${Date.now()}:b:${Math.random()}`;
    consumeHourlyQuota(a, 1);
    assert.equal(consumeHourlyQuota(a, 1).allowed, false);
    assert.equal(consumeHourlyQuota(b, 1).allowed, true);
  });
});

describe("deals API member guards", () => {
  let savedSecret: string | undefined;
  beforeEach(() => {
    savedSecret = process.env.CRM_API_SECRET;
    process.env.CRM_API_SECRET = SECRET;
    g.__mockMember = { role: "REP", active: true };
    g.__calls = [];
    const calls = g.__calls as Record<string, unknown>[];
    g.__mockModel = {
      deal: {
        findUnique: async () => ({ ...dealFindUnique(), assignedToId: "u2" }), // owned by someone else by default
        update: async (a: { data: Record<string, unknown> }) => {
          calls.push({ method: "update", data: a.data });
          return { ...dealRow(), ...a.data };
        },
        delete: async (a: { where: { id: string } }) => {
          calls.push({ method: "delete", id: a.where.id });
          return dealRow(a.where.id);
        },
      },
      activity: {
        create: async (a: { data: Record<string, unknown> }) => {
          calls.push({ method: "activity", data: a.data });
          return { id: "act1", ...a.data };
        },
      },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          deal: {
            create: async (a: { data: Record<string, unknown> }) => {
              calls.push({ method: "create", data: a.data });
              return { ...dealRow("d-new"), ...(a.data as object) };
            },
          },
          activity: {
            create: async (a: { data: Record<string, unknown> }) => {
              calls.push({ method: "activity", data: a.data });
              return { id: "act1", ...a.data };
            },
          },
        }),
    };
  });
  afterEach(() => {
    if (savedSecret === undefined) delete process.env.CRM_API_SECRET;
    else process.env.CRM_API_SECRET = savedSecret;
    g.__mockMember = null;
    g.__mockModel = undefined;
    delete g.__calls;
  });

  it("POST as a REP self-assigns and stamps the activity with the caller", async () => {
    const res = await POST(memberReq("/api/deals", { method: "POST", body: { title: "New machine" }, cookieUser: "u1" }));
    assert.equal(res.status, 201);
    const creates = (g.__calls ?? []).filter((c) => c.method === "create");
    assert.equal(creates.length, 1);
    assert.equal((creates[0].data as { assignedToId: string }).assignedToId, "u1");
    const acts = (g.__calls ?? []).filter((c) => c.method === "activity");
    assert.equal((acts[0].data as { userId: string }).userId, "u1");
  });

  it("POST as a REP naming another assignee is rejected", async () => {
    const res = await POST(memberReq("/api/deals", { method: "POST", body: { title: "New machine", assignedToId: "u2" }, cookieUser: "u1" }));
    assert.equal(res.status, 403);
  });

  it("POST rejects an unknown stage", async () => {
    const res = await POST(memberReq("/api/deals", { method: "POST", body: { title: "New machine", stage: "HACKED" }, cookieUser: "u1" }));
    assert.equal(res.status, 400);
  });

  it("PATCH on someone else's deal is 404 for a REP", async () => {
    const res = await PATCH(memberReq("/api/deals/d1", { method: "PATCH", body: { stage: "QUOTATION" }, cookieUser: "u1" }), params("d1"));
    assert.equal(res.status, 404);
    assert.equal((g.__calls ?? []).filter((c) => c.method === "update").length, 0);
  });

  it("PATCH reassign is admin-only", async () => {
    // deal assigned to the caller, trying to hand it to someone else
    g.__mockModel = {
      ...(g.__mockModel ?? {}),
      deal: {
        ...((g.__mockModel as Record<string, Record<string, unknown>> | undefined)?.deal ?? {}),
        findUnique: async () => ({ ...dealFindUnique(), assignedToId: "u1" }),
      },
    };
    const res = await PATCH(memberReq("/api/deals/d1", { method: "PATCH", body: { assignedToId: "u2" }, cookieUser: "u1" }), params("d1"));
    assert.equal(res.status, 403);
  });

  it("DELETE is admin-only", async () => {
    const res = await DELETE(memberReq("/api/deals/d1", { method: "DELETE", cookieUser: "u1" }), params("d1"));
    assert.equal(res.status, 403);
    assert.equal((g.__calls ?? []).filter((c) => c.method === "delete").length, 0);
  });

  it("DELETE as an ADMIN goes through", async () => {
    g.__mockMember = { role: "ADMIN", active: true };
    const res = await DELETE(memberReq("/api/deals/d1", { method: "DELETE", cookieUser: "u1" }), params("d1"));
    assert.equal(res.status, 200);
    assert.equal((g.__calls ?? []).filter((c) => c.method === "delete").length, 1);
  });
});
