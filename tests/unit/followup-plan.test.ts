import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fillTitle, pickPriority, pickType, planFollowUps, type PlanContact } from "@/lib/followup-plan";

const due = new Date("2026-12-08T04:30:00Z");
const input = { title: "Call {name}", type: "CALL" as const, priority: "HIGH" as const, dueDate: due };
const leads: PlanContact[] = [
  { id: "mine", name: "Ramesh", status: "NEW", assignedToId: "u1" },
  { id: "other", name: "Suresh", status: "CONTACTED", assignedToId: "u2" },
  { id: "free", name: "Unowned", status: "NEW", assignedToId: null },
  { id: "lost", name: "Lost Lead", status: "LOST", assignedToId: "u1" },
  { id: "dnc", name: "Do Not Call", status: "QUALIFIED", doNotContact: true, assignedToId: "u1" },
];

describe("planFollowUps", () => {
  it("a caller only schedules for their own leads, never for Not interested ones", () => {
    const plan = planFollowUps(leads, { isAdmin: false, userId: "u1" }, input);
    assert.deepEqual(plan.rows.map((r) => r.contactId), ["mine"]);
    assert.equal(plan.rows[0].title, "Call Ramesh");
    assert.equal(plan.rows[0].assignedToId, "u1");
    assert.deepEqual(plan.skipped, { notInterested: 2, notYours: 2 });
  });

  it("an admin schedules for anyone; the task goes to the lead's owner", () => {
    const plan = planFollowUps(leads, { isAdmin: true, userId: "admin" }, input);
    assert.deepEqual(
      plan.rows.map((r) => [r.contactId, r.assignedToId]),
      [["mine", "u1"], ["other", "u2"], ["free", "admin"]]
    );
    assert.deepEqual(plan.skipped, { notInterested: 2, notYours: 0 });
  });

  it("API-key admin (no user): unowned leads stay unassigned", () => {
    const plan = planFollowUps([leads[2]], { isAdmin: true, userId: null }, input);
    assert.equal(plan.rows[0].assignedToId, null);
  });

  it("a caller with no known user schedules nothing", () => {
    const plan = planFollowUps(leads, { isAdmin: false, userId: null }, input);
    assert.equal(plan.rows.length, 0);
  });
});

describe("follow-up helpers", () => {
  it("fillTitle puts in the lead's name and keeps titles short", () => {
    assert.equal(fillTitle("Call {NAME} today", "Asha"), "Call Asha today");
    assert.equal(fillTitle("Call {name}", "  "), "Call lead");
    assert.equal(fillTitle("x".repeat(300), "a").length, 191);
  });
  it("unknown type / priority fall back to safe defaults", () => {
    assert.equal(pickType("SITE_VISIT"), "SITE_VISIT");
    assert.equal(pickType("DROP TABLE"), "CALL");
    assert.equal(pickPriority("HIGH"), "HIGH");
    assert.equal(pickPriority(undefined), "MEDIUM");
  });
});
