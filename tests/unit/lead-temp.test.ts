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

describe("filterEligibleRecipients (campaign suppression gate)", () => {
  const base = [
    { id: "a", status: "NEW", doNotContact: true, email: "a@x.com", phone: "1" },
    { id: "b", status: "LOST", doNotContact: false, email: "b@x.com", phone: "2" },
    { id: "c", status: "QUALIFIED", doNotContact: false, email: "c@x.com", phone: "3" },
    { id: "d", status: "NEW", doNotContact: false, email: "not-an-email", phone: "4" },
    { id: "e", status: "NEW", doNotContact: false, email: null, phone: "5" },
    { id: "f", status: "NEW", doNotContact: false, email: "f@x.com", phone: null },
  ];

  it("email channel: drops muted leads and requires an email address", async () => {
    const { filterEligibleRecipients } = await import("@/lib/lead-temp");
    const ids = filterEligibleRecipients(base, "EMAIL").map((r) => r.id);
    assert.deepEqual(ids, ["c", "f"]); // a/b muted, d bad email, e no email
  });

  it("whatsapp channel: drops muted leads and requires a phone number", async () => {
    const { filterEligibleRecipients } = await import("@/lib/lead-temp");
    const ids = filterEligibleRecipients(base, "WHATSAPP").map((r) => r.id);
    assert.deepEqual(ids, ["c", "d", "e"]); // a/b muted, f no phone
  });
});
