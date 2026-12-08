import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  canScheduleOnLead,
  canTouchFollowUp,
  ownerScope,
  pickAssignee,
  pickDescription,
  pickStatus,
  pickTitle,
} from "@/lib/followup-guard";

const admin = { isAdmin: true, userId: null };
const manager = { isAdmin: true, userId: "m1" };
const caller = { isAdmin: false, userId: "u1" };
const anon = { isAdmin: false, userId: null };

describe("canTouchFollowUp", () => {
  it("admins may act on everything", () => {
    assert.equal(canTouchFollowUp(admin, { assignedToId: "someone-else" }), true);
    assert.equal(canTouchFollowUp(manager, { assignedToId: null }), true);
  });
  it("members only on their own or unassigned follow-ups", () => {
    assert.equal(canTouchFollowUp(caller, { assignedToId: "u1" }), true);
    assert.equal(canTouchFollowUp(caller, { assignedToId: null }), true);
    assert.equal(canTouchFollowUp(caller, { assignedToId: "u2" }), false);
    assert.equal(canTouchFollowUp(anon, { assignedToId: "u1" }), false);
  });
});

describe("ownerScope", () => {
  it("admins see all or filter freely, ALL means everyone", () => {
    assert.deepEqual(ownerScope(admin, "ALL"), {});
    assert.deepEqual(ownerScope(admin, "u9"), { assignedToId: "u9" });
    assert.deepEqual(ownerScope(admin, null), {});
  });
  it("members are narrowed to themselves whatever they ask for", () => {
    assert.deepEqual(ownerScope(caller, "ALL"), { assignedToId: "u1" });
    assert.deepEqual(ownerScope(caller, "u2"), { assignedToId: "u1" });
    assert.deepEqual(ownerScope(caller, null), { assignedToId: "u1" });
  });
});

describe("canScheduleOnLead", () => {
  it("admins may schedule on any lead", () => {
    assert.equal(canScheduleOnLead(admin, { assignedToId: "u2" }), true);
    assert.equal(canScheduleOnLead(manager, { assignedToId: null }), true);
  });
  it("members only on their own leads - same rule as bulk scheduling", () => {
    assert.equal(canScheduleOnLead(caller, { assignedToId: "u1" }), true);
    assert.equal(canScheduleOnLead(caller, { assignedToId: "u2" }), false);
    assert.equal(canScheduleOnLead(caller, { assignedToId: null }), false);
    assert.equal(canScheduleOnLead(anon, { assignedToId: "u1" }), false);
  });
});

describe("pickAssignee", () => {
  it("admins pick anyone; defaults land on the lead owner", () => {
    assert.deepEqual(pickAssignee(admin, "u9", "u1"), { assignedToId: "u9" });
    assert.deepEqual(pickAssignee(admin, undefined, "u1"), { assignedToId: "u1" });
    assert.deepEqual(pickAssignee(admin, undefined, null), { assignedToId: null });
  });
  it("members keep the follow-up with themselves (or the lead's owner when scheduling their lead)", () => {
    assert.deepEqual(pickAssignee(caller, undefined, "u1"), { assignedToId: "u1" });
    assert.deepEqual(pickAssignee(caller, "u1", undefined), { assignedToId: "u1" });
    assert.deepEqual(pickAssignee(caller, undefined, undefined), { assignedToId: "u1" });
  });
  it("members may NOT hand a follow-up to someone else", () => {
    const res = pickAssignee(caller, "u2", "u1");
    assert.ok("error" in res, "expected an error response");
    assert.equal(res.error.status, 403);
    const res2 = pickAssignee(caller, "u2", undefined);
    assert.ok("error" in res2, "expected an error response");
    assert.equal(res2.error.status, 403);
  });
});

describe("status / title / description", () => {
  it("only PENDING and COMPLETED survive, case-insensitively", () => {
    assert.equal(pickStatus("COMPLETED"), "COMPLETED");
    assert.equal(pickStatus("pending"), "PENDING");
    assert.equal(pickStatus("IN_PROGRESS"), null);
    assert.equal(pickStatus(42), null);
  });
  it("title is trimmed, capped and must not be empty", () => {
    assert.equal(pickTitle("  Call Ramesh  "), "Call Ramesh");
    assert.equal(pickTitle("x".repeat(300))!.length, 191);
    assert.equal(pickTitle("   "), null);
    assert.equal(pickTitle(10), null);
  });
  it("description clamps and normalizes", () => {
    assert.equal(pickDescription("  hi "), "hi");
    assert.equal(pickDescription("   "), null);
    assert.equal(pickDescription(undefined), null);
    assert.equal(pickDescription("y".repeat(6000))!.length, 5000);
  });
});
