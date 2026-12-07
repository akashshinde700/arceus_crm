import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { GROUP_SIZE, eligibleWhere, groupWhere, planGroupFill, scopeLabel, scopeWhere } from "@/lib/lead-groups";

const ids = (n: number, prefix = "c") => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);

describe("planGroupFill", () => {
  it("first run: 15,495 leads -> 38 full groups of 400 and a 39th with the rest, in order", () => {
    const plan = planGroupFill(new Map(), ids(15_495));
    assert.equal(GROUP_SIZE, 400);
    assert.equal(plan.length, 39);
    assert.deepEqual(plan.map((p) => p.groupNo), Array.from({ length: 39 }, (_, i) => i + 1));
    assert.ok(plan.slice(0, 38).every((p) => p.ids.length === 400));
    assert.equal(plan[38].ids.length, 15_495 - 38 * 400);
    assert.equal(plan[0].ids[0], "c1");
    assert.equal(plan[1].ids[0], "c401");
  });

  it("a new lead tops up the group that has room", () => {
    const sizes = new Map([[1, 400], [2, 400], [3, 295]]);
    assert.deepEqual(planGroupFill(sizes, ["new1"]), [{ groupNo: 3, ids: ["new1"] }]);
  });

  it("fills the lowest group with room first, then opens the next number", () => {
    // group 2 lost 3 leads (deleted), group 3 is the open last group
    const sizes = new Map([[1, 400], [2, 397], [3, 399]]);
    const plan = planGroupFill(sizes, ids(10, "n"));
    assert.deepEqual(plan, [
      { groupNo: 2, ids: ["n1", "n2", "n3"] },
      { groupNo: 3, ids: ["n4"] },
      { groupNo: 4, ids: ["n5", "n6", "n7", "n8", "n9", "n10"] },
    ]);
  });

  it("never reuses an emptied group number (its campaign history stays true)", () => {
    // group 2 was emptied completely, so it is not in the size map
    const plan = planGroupFill(new Map([[1, 400], [3, 400]]), ["a"]);
    assert.deepEqual(plan, [{ groupNo: 4, ids: ["a"] }]);
  });

  it("nothing new -> nothing to do; full groups are left alone", () => {
    assert.deepEqual(planGroupFill(new Map([[1, 400]]), []), []);
    assert.deepEqual(planGroupFill(new Map([[1, 400], [2, 400]]), ["x"]), [{ groupNo: 3, ids: ["x"] }]);
  });

  it("an over-full group (size changed) is skipped, not shrunk", () => {
    assert.deepEqual(planGroupFill(new Map([[1, 450]]), ["x"]), [{ groupNo: 2, ids: ["x"] }]);
  });

  it("custom size", () => {
    const plan = planGroupFill(new Map([[1, 1]]), ids(5), 2);
    assert.deepEqual(plan.map((p) => [p.groupNo, p.ids.length]), [[1, 1], [2, 2], [3, 2]]);
  });
});

describe("scopes", () => {
  it("All leads use groupNo, a person's leads use their own ownerGroupNo", () => {
    assert.deepEqual(scopeWhere("ALL"), {});
    assert.deepEqual(scopeWhere("UNASSIGNED"), { assignedToId: null });
    assert.deepEqual(scopeWhere("m1"), { assignedToId: "m1" });
    assert.deepEqual(groupWhere("ALL", 5), { groupNo: 5 });
    assert.deepEqual(groupWhere("m1", 2), { assignedToId: "m1", ownerGroupNo: 2 });
    assert.deepEqual(groupWhere("UNASSIGNED", 1), { assignedToId: null, ownerGroupNo: 1 });
  });
  it("labels", () => {
    assert.equal(scopeLabel("ALL"), "All leads");
    assert.equal(scopeLabel("UNASSIGNED"), "Unassigned leads");
    assert.equal(scopeLabel("m1", "Rohit Thonge"), "Rohit Thonge's leads");
  });
  it("eligibility matches the bulk-send rule", () => {
    assert.deepEqual(eligibleWhere("WHATSAPP"), { doNotContact: false, status: { not: "LOST" }, phone: { not: null }, NOT: { phone: "" } });
    assert.deepEqual(eligibleWhere("EMAIL"), { doNotContact: false, status: { not: "LOST" }, email: { contains: "@" } });
  });
});
