import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { signUserToken } from "@/lib/auth";

/**
 * GET /api/contacts - the follow-up planning filters behind the Follow-ups
 * page "My leads" tab:
 *   ?followUp=NONE|PENDING|ALL   leads with no / some pending follow-up
 *   ?next=1                      each row carries its earliest pending follow-up
 *   summary=1 + followUp         byFollowUp { NONE, PENDING }
 * Members only count their OWN follow-ups (same rule as GET /api/followups);
 * without the new params the query is unchanged for every other screen.
 */

type Args = { where?: unknown; include?: Record<string, unknown> };

const g = globalThis as unknown as {
  __mockModel?: Record<string, Record<string, unknown>>;
  __mockMember?: { role: string; active: boolean } | null;
};

const GET = (await import("@/app/api/contacts/route")).GET;

const SECRET = "unit-test-secret-contacts";

function req(query: string, cookie?: string) {
  return new NextRequest(`http://localhost/api/contacts${query}`, {
    headers: cookie ? { cookie: `arceus_session=${cookie}` } : {},
  });
}

/** Every condition of a `{ AND: [...] }` where (or [] for no filter). */
function conds(where: unknown): Record<string, unknown>[] {
  const w = where as { AND?: Record<string, unknown>[] } | undefined;
  return w?.AND ?? [];
}

const followUpConds = (where: unknown) => conds(where).filter((c) => "followUps" in c);

describe("GET /api/contacts follow-up planning filters", () => {
  let calls: { method: string; args: Args }[] = [];
  let savedModel: typeof g.__mockModel;
  let savedMember: typeof g.__mockMember;
  let savedSecret: string | undefined;

  beforeEach(() => {
    savedModel = g.__mockModel;
    savedMember = g.__mockMember;
    savedSecret = process.env.CRM_API_SECRET;
    calls = [];
    g.__mockModel = {
      contact: {
        findMany: async (args: Args) => {
          calls.push({ method: "findMany", args });
          return [];
        },
        count: async (args: Args) => {
          calls.push({ method: "count", args });
          const fu = followUpConds(args.where)[0] as { followUps: { none?: unknown; some?: unknown } } | undefined;
          if (fu?.followUps.none) return 7; // leads with nothing planned
          if (fu?.followUps.some) return 3; // leads with a follow-up planned
          return 10;
        },
        groupBy: async (args: Args) => {
          calls.push({ method: "groupBy", args });
          return [];
        },
      },
    };
  });

  afterEach(() => {
    g.__mockModel = savedModel;
    g.__mockMember = savedMember;
    if (savedSecret === undefined) delete process.env.CRM_API_SECRET;
    else process.env.CRM_API_SECRET = savedSecret;
  });

  it("without the new params nothing changes: no follow-up filter, no extra include", async () => {
    delete process.env.CRM_API_SECRET;
    const res = await GET(req("?assignedTo=u1&limit=20"));
    assert.equal(res.status, 200);
    const find = calls.find((c) => c.method === "findMany");
    assert.ok(find);
    assert.deepEqual(followUpConds(find.args.where), []);
    assert.equal(find.args.include?.followUps, undefined);
  });

  it("admin: followUp=NONE keeps only leads with no pending follow-up; next=1 brings the earliest one", async () => {
    delete process.env.CRM_API_SECRET; // open mode -> admin
    const res = await GET(req("?followUp=NONE&next=1&assignedTo=u1&limit=20"));
    assert.equal(res.status, 200);
    const find = calls.find((c) => c.method === "findMany");
    assert.ok(find);
    assert.deepEqual(followUpConds(find.args.where), [{ followUps: { none: { status: "PENDING" } } }]);
    assert.ok(conds(find.args.where).some((c) => c.assignedToId === "u1"), "owner filter kept");
    const inc = find.args.include?.followUps as { where: unknown; take: number; orderBy: unknown } | undefined;
    assert.ok(inc, "next=1 includes the follow-ups relation");
    assert.deepEqual(inc.where, { status: "PENDING" });
    assert.equal(inc.take, 1);
    assert.deepEqual(inc.orderBy, { dueDate: "asc" });
    assert.ok(find.args.include?.assignedTo, "owner stays included");
  });

  it("admin: followUp=PENDING keeps leads that have one", async () => {
    delete process.env.CRM_API_SECRET;
    await GET(req("?followUp=PENDING&limit=20"));
    const find = calls.find((c) => c.method === "findMany");
    assert.ok(find);
    assert.deepEqual(followUpConds(find.args.where), [{ followUps: { some: { status: "PENDING" } } }]);
    assert.equal(find.args.include?.followUps, undefined, "no next=1 -> no extra include");
  });

  it("member: only their OWN pending follow-ups count (filter and next)", async () => {
    process.env.CRM_API_SECRET = SECRET;
    g.__mockMember = { role: "REP", active: true };
    const cookie = signUserToken(SECRET, "m1");
    const res = await GET(req("?followUp=NONE&next=1&assignedTo=me&limit=20", cookie));
    assert.equal(res.status, 200);
    const find = calls.find((c) => c.method === "findMany");
    assert.ok(find);
    const own = { status: "PENDING", assignedToId: "m1" };
    assert.deepEqual(followUpConds(find.args.where), [{ followUps: { none: own } }]);
    assert.ok(conds(find.args.where).some((c) => c.assignedToId === "m1"), "assignedTo=me resolves to the member");
    assert.deepEqual((find.args.include?.followUps as { where: unknown }).where, own);
  });

  it("summary: byFollowUp counts both groups and ignores the follow-up filter", async () => {
    delete process.env.CRM_API_SECRET;
    const res = await GET(req("?summary=1&followUp=NONE&temp=HOT,WARM&assignedTo=u1"));
    const body = (await res.json()) as { total: number; byFollowUp?: { NONE: number; PENDING: number } };
    assert.deepEqual(body.byFollowUp, { NONE: 7, PENDING: 3 });
    // total is filtered (nothing planned) ...
    assert.equal(body.total, 7);
    // ... and each byFollowUp count carries exactly its own follow-up condition
    const fuCounts = calls.filter((c) => c.method === "count" && followUpConds(c.args.where).length > 0);
    const shapes = fuCounts.map((c) => followUpConds(c.args.where));
    assert.ok(shapes.some((s) => s.length === 1 && JSON.stringify(s[0]) === JSON.stringify({ followUps: { some: { status: "PENDING" } } })));
    assert.ok(shapes.every((s) => s.length === 1), "never both conditions at once");
  });

  it("summary: followUp=ALL applies no filter but still counts both groups", async () => {
    delete process.env.CRM_API_SECRET;
    const res = await GET(req("?summary=1&followUp=ALL"));
    const body = (await res.json()) as { total: number; byFollowUp?: { NONE: number; PENDING: number } };
    assert.equal(body.total, 10, "no follow-up filter on the total");
    assert.deepEqual(body.byFollowUp, { NONE: 7, PENDING: 3 });
  });

  it("summary without followUp has no byFollowUp (Leads page unchanged)", async () => {
    delete process.env.CRM_API_SECRET;
    const res = await GET(req("?summary=1"));
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal("byFollowUp" in body, false);
    assert.ok(calls.every((c) => followUpConds(c.args.where).length === 0));
  });
});
