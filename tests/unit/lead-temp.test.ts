import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { HOT_SCORE, LEAD_TEMPS, isMuted, leadTemp, tempWhere } from "@/lib/lead-temp";

describe("leadTemp", () => {
  it("Not interested (LOST) or do-not-contact is always DEAD, whatever the score", () => {
    assert.equal(leadTemp({ status: "LOST", score: 95 }), "DEAD");
    assert.equal(leadTemp({ status: "QUALIFIED", score: 90, doNotContact: true }), "DEAD");
    assert.equal(leadTemp({ status: "CUSTOMER", doNotContact: true }), "DEAD");
  });

  it("customers are CUSTOMER even with a high score", () => {
    assert.equal(leadTemp({ status: "CUSTOMER", score: 99 }), "CUSTOMER");
  });

  it("qualified or high score is HOT", () => {
    assert.equal(leadTemp({ status: "QUALIFIED", score: 10 }), "HOT");
    assert.equal(leadTemp({ status: "NEW", score: HOT_SCORE }), "HOT");
    assert.equal(leadTemp({ status: "CONTACTED", score: 80 }), "HOT");
  });

  it("contacted is WARM, new is COLD (default score 50)", () => {
    assert.equal(leadTemp({ status: "CONTACTED", score: 50 }), "WARM");
    assert.equal(leadTemp({ status: "NEW", score: 50 }), "COLD");
    assert.equal(leadTemp({ status: "NEW" }), "COLD");
  });
});

describe("isMuted", () => {
  it("blocks LOST and do-not-contact only", () => {
    assert.equal(isMuted({ status: "LOST" }), true);
    assert.equal(isMuted({ status: "NEW", doNotContact: true }), true);
    assert.equal(isMuted({ status: "QUALIFIED" }), false);
  });
});

describe("tempWhere", () => {
  it("returns a where clause for every temperature", () => {
    for (const t of LEAD_TEMPS) assert.equal(typeof tempWhere(t), "object");
  });
  it("only DEAD matches do-not-contact leads", () => {
    for (const t of LEAD_TEMPS.filter((x) => x !== "DEAD")) {
      assert.deepEqual((tempWhere(t) as { doNotContact?: boolean }).doNotContact, false);
    }
  });
});
