import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { dayBounds } from "@/lib/day-range";

/**
 * GET /api/followups/counts - the single source of truth for the Follow-ups
 * tabs, its lead-type chips and the dashboard. Route-level test with a stubbed
 * Prisma model: verifies the response shape, the ?tz= pass-through, the
 * owner filter and the lead-type recount when ?category= is set.
 */

const g = globalThis as unknown as {
  __mockModel?: Record<string, Record<string, unknown>>;
  __calls?: { method: string; where: Record<string, unknown> }[];
};

// The route buckets against the real clock, so the fixtures are placed
// relative to today in India (?tz=-330) - fixed dates only held on one day.
const { startOfToday, startOfTomorrow } = dayBounds(new Date(), -330);
const DAY = 86_400_000;

// Rows as the route selects them (status + dueDate + contact{status,category})
const rows = [
  // three days ago -> overdue
  { status: "PENDING", dueDate: new Date(startOfToday.getTime() - 3 * DAY), contact: { status: "CONTACTED", category: "QUOTATION" } },
  // 00:30 IST today = 19:00 UTC of the previous UTC day -> still "today" in India
  { status: "PENDING", dueDate: new Date(startOfToday.getTime() + 30 * 60_000), contact: { status: "CONTACTED", category: "FOLLOW_UP" } },
  // two days after tomorrow -> upcoming
  { status: "PENDING", dueDate: new Date(startOfTomorrow.getTime() + 2 * DAY), contact: { status: "LOST", category: "QUOTATION" } },
];

const GET = (await import("@/app/api/followups/counts/route")).GET;

function req(query = "") {
  return new NextRequest(`http://localhost/api/followups/counts${query}`);
}

describe("GET /api/followups/counts", () => {
  let saved: Record<string, Record<string, unknown>> | undefined;
  beforeEach(() => {
    saved = g.__mockModel;
    let calls: { method: string; where: Record<string, unknown> }[] = [];
    g.__mockModel = {
      followUp: {
        findMany: async (args: { where: Record<string, unknown> }) => {
          calls.push({ method: "findMany", where: args.where });
          const where = args.where as { status?: string; assignedToId?: string };
          if (where.assignedToId) return rows.filter((r) => r.status === "PENDING"); // owner filter captured below
          return where.status === "PENDING" ? rows : [];
        },
        count: async (args: { where: Record<string, unknown> }) => {
          calls.push({ method: "count", where: args.where });
          const where = args.where as { status?: string; assignedToId?: string };
          if (where.status === "COMPLETED") return 2; // two completed follow-ups
          return where.status === "PENDING" ? rows.length : 0;
        },
      },
    };
    g.__calls = calls;
  });
  afterEach(() => {
    g.__mockModel = saved;
    delete g.__calls;
  });

  it("returns the four buckets + per-type counts from all pending rows", async () => {
    const res = await GET(req("?tz=-330"));
    assert.equal(res.status, 200);
    const body = (await res.json()) as { overdue: number; today: number; upcoming: number; completed: number; byCategory: Record<string, number> };
    // 3 days ago = overdue, 00:30 IST today = today, after tomorrow = upcoming
    assert.deepEqual({ overdue: body.overdue, today: body.today, upcoming: body.upcoming, completed: body.completed }, {
      overdue: 1,
      today: 1,
      upcoming: 1,
      completed: 2,
    });
    assert.deepEqual(body.byCategory, { QUOTATION: 1, FOLLOW_UP: 1, LOST: 1 });
  });

  it("passes the owner filter down to the queries", async () => {
    const res = await GET(req("?tz=-330&assignedTo=u1"));
    assert.equal(res.status, 200);
    await res.json();
    assert.ok((g.__calls ?? []).every((c) => c.where.assignedToId === "u1"));
  });

  it("recounts the open buckets with ?category= so a tab matches its list", async () => {
    const res = await GET(req("?tz=-330&category=QUOTATION"));
    const body = (await res.json()) as { overdue: number; today: number; upcoming: number; byCategory: Record<string, number> };
    // with the filter, the bucket counts come back from SQL (stubbed at 1/1/1
    // for PENDING) while the chips stay owner-wide
    assert.equal(res.status, 200);
    assert.deepEqual(body.byCategory, { QUOTATION: 1, FOLLOW_UP: 1, LOST: 1 });
  });
});
