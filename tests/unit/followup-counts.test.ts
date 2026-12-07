import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeFollowupCounts, type CountRow } from "@/lib/followup-counts";

/**
 * lib/followup-counts is the single source of truth for the Follow-ups tabs,
 * its lead-type chips and the dashboard numbers (GET /api/followups/counts).
 * These tests pin the bucketing rules: the browser's calendar day (?tz=),
 * leadCategory() semantics (LOST wins, unknown type = NONE) and that
 * COMPLETED rows only land in `completed`.
 */

// A moment at 08:00 UTC. With India's offset (-330) that is 13:30 IST on the
// same calendar day, so "today" spans [00:00 IST, 24:00 IST) of that day.
const NOW = new Date("2026-12-08T08:00:00Z");
const IST = -330;

const atUtc = (iso: string) => new Date(iso);
// 2026-12-08 00:30 IST = 2026-12-07 19:00 UTC (inside "today" in IST)
const todayIst = "2026-12-07T19:00:00Z";
// 2026-12-08 00:30 UTC = 06:00 IST - also today in IST, but "tomorrow" for UTC
const todayUtc = "2026-12-08T00:30:00Z";
const before = "2026-12-06T10:00:00Z";
const after = "2026-12-10T10:00:00Z";

const row = (over: Partial<CountRow> = {}): CountRow => ({
  status: "PENDING",
  dueDate: atUtc(todayIst),
  contact: { status: "CONTACTED", category: "QUOTATION" },
  ...over,
});

describe("computeFollowupCounts", () => {
  it("buckets by the browser's calendar day (?tz=), not the server's UTC day", () => {
    const counts = computeFollowupCounts([row({ dueDate: atUtc(todayUtc) })], IST, NOW);
    assert.equal(counts.today, 1);
    const utcCounts = computeFollowupCounts([row({ dueDate: atUtc(todayUtc) })], 0, NOW);
    assert.equal(utcCounts.today, 1); // 00:30 UTC is still "today" in UTC too
    const lateUtc = computeFollowupCounts([row({ dueDate: atUtc("2026-12-08T21:00:00Z") })], IST, NOW);
    assert.equal(lateUtc.today, 0); // 02:30 IST on 12-09 -> upcoming in IST
    assert.equal(lateUtc.upcoming, 1);
  });

  it("splits overdue / today / upcoming / completed", () => {
    const counts = computeFollowupCounts(
      [
        row({ dueDate: atUtc(before) }),
        row({ dueDate: atUtc(todayIst) }),
        row({ dueDate: atUtc(after) }),
        row({ status: "COMPLETED", dueDate: atUtc(before) }),
      ],
      IST,
      NOW
    );
    assert.deepEqual(
      { overdue: counts.overdue, today: counts.today, upcoming: counts.upcoming, completed: counts.completed },
      { overdue: 1, today: 1, upcoming: 1, completed: 1 }
    );
  });

  const byCategory = (r: CountRow) => computeFollowupCounts([r], IST, NOW).byCategory;

  it("counts chips with leadCategory() semantics: LOST status wins, unknown type = NONE", () => {
    assert.deepEqual(byCategory(row()), { QUOTATION: 1 });
    assert.deepEqual(byCategory(row({ contact: { status: "LOST", category: "QUOTATION" } })), { LOST: 1 });
    assert.deepEqual(byCategory(row({ contact: { status: "NEW", category: "not-a-type" } })), { NONE: 1 });
    assert.deepEqual(byCategory(row({ contact: { status: "NEW", category: null } })), { NONE: 1 });
    assert.deepEqual(byCategory(row({ contact: null })), {}); // no lead linked -> not in chips
  });

  it("adds up per lead type over many rows", () => {
    const counts = computeFollowupCounts(
      [
        row({ dueDate: atUtc(before) }),
        row({ dueDate: atUtc(after) }),
        row({ contact: { status: "CONTACTED", category: "FOLLOW_UP" } }),
        row({ contact: { status: "CONTACTED", category: "FOLLOW_UP" }, dueDate: atUtc(after) }),
      ],
      IST,
      NOW
    );
    assert.equal(counts.overdue, 1);
    assert.equal(counts.upcoming, 2);
    assert.deepEqual(counts.byCategory, { QUOTATION: 2, FOLLOW_UP: 2 });
  });

  it("ignores unexpected statuses (never counts them twice)", () => {
    const counts = computeFollowupCounts([row({ status: "CANCELLED" })], IST, NOW);
    assert.deepEqual(
      { overdue: counts.overdue, today: counts.today, upcoming: counts.upcoming, completed: counts.completed },
      { overdue: 0, today: 0, upcoming: 0, completed: 0 }
    );
    assert.deepEqual(counts.byCategory, {});
  });
});
