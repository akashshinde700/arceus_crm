import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CATEGORY_LABEL,
  LEAD_CATEGORIES,
  NO_CATEGORY,
  categoriesWhere,
  categoryUpdate,
  categoryWhere,
  guessCategory,
  leadCategory,
  parseCategoryList,
} from "@/lib/lead-category";

describe("lead types", () => {
  it("are the ten the sales team works by, in their order", () => {
    assert.deepEqual(
      LEAD_CATEGORIES.map((c) => CATEGORY_LABEL[c]),
      ["Fresh AI", "Google AI", "Plant to visit", "Potential", "Follow up", "Quotation", "Loan process", "Order placed", "Lost", "Long term planning"]
    );
  });

  it("Lost is the Not-interested status, never the stored value", () => {
    assert.equal(leadCategory({ status: "LOST", category: "FOLLOW_UP" }), "LOST");
    assert.equal(leadCategory({ status: "CONTACTED", category: "FOLLOW_UP" }), "FOLLOW_UP");
    assert.equal(leadCategory({ status: "CONTACTED", category: "LOST" }), null);
    assert.equal(leadCategory({ status: "CONTACTED", category: null }), null);
    assert.equal(leadCategory({ status: "CONTACTED", category: "junk" }), null);
  });

  it("filters match leadCategory()", () => {
    assert.deepEqual(categoryWhere("LOST"), { status: "LOST" });
    assert.deepEqual(categoryWhere("QUOTATION"), { status: { not: "LOST" }, category: "QUOTATION" });
    const none = categoryWhere(NO_CATEGORY) as { status: unknown; OR: unknown[] };
    assert.deepEqual(none.status, { not: "LOST" });
    assert.equal(none.OR.length, 2);
    assert.equal(categoriesWhere([]), null);
    assert.deepEqual(categoriesWhere(["LOST"]), { status: "LOST" });
    assert.equal((categoriesWhere(["LOST", "POTENTIAL"]) as { OR: unknown[] }).OR.length, 2);
  });

  it("parses a comma list, keeping only known values", () => {
    assert.deepEqual(parseCategoryList("follow_up, QUOTATION,none,HOT,,QUOTATION"), ["FOLLOW_UP", "QUOTATION", "NONE"]);
    assert.deepEqual(parseCategoryList(null), []);
  });
});

describe("guessCategory (TeleCRM import + source)", () => {
  const cases: [string, string][] = [
    ["telecrm,long-term-planning", "LONG_TERM"],
    ["telecrm,follow-up", "FOLLOW_UP"],
    ["telecrm,not-responding-call-again", "FOLLOW_UP"],
    ["telecrm,call-not-connected", "FOLLOW_UP"],
    ["telecrm,plans-to-visit", "PLANT_VISIT"],
    ["telecrm,sample-shown", "POTENTIAL"],
    ["telecrm,potential", "POTENTIAL"],
    ["telecrm,price-quoted", "QUOTATION"],
    ["telecrm,negotiation", "QUOTATION"],
    ["telecrm,p-i-sent", "QUOTATION"],
    ["telecrm,loan-processing", "LOAN_PROCESS"],
    ["telecrm,order-placed", "ORDER_PLACED"],
    ["telecrm,order-delivered", "ORDER_PLACED"],
    ["telecrm,payment-received", "ORDER_PLACED"],
    ["telecrm,fresh", "FRESH_AI"],
  ];
  for (const [tags, want] of cases) {
    it(`${tags} -> ${want}`, () => assert.equal(guessCategory({ status: "CONTACTED", tags, source: "INDIA_MART" }), want));
  }
  it("source decides when no stage tag: AI Hunter -> Fresh AI, Google scraper -> Google AI", () => {
    assert.equal(guessCategory({ status: "NEW", tags: "ai-hunter,hunter:spices-leads", source: "AI_HUNTER" }), "FRESH_AI");
    assert.equal(guessCategory({ status: "NEW", tags: "scraper,bt:food-snacks", source: "SCRAPER" }), "GOOGLE_AI");
    assert.equal(guessCategory({ status: "NEW", tags: "", source: "GOOGLE_MAPS" }), "GOOGLE_AI");
  });
  it("dealer and plain contacted leads are left for a person", () => {
    assert.equal(guessCategory({ status: "CONTACTED", tags: "telecrm,dealer", source: "INDIA_MART" }), null);
    assert.equal(guessCategory({ status: "CONTACTED", tags: "", source: "MANUAL" }), null);
  });
  it("lost leads need no stored type; new manual leads start as Fresh AI", () => {
    assert.equal(guessCategory({ status: "LOST", tags: "telecrm,lost", source: "INDIA_MART" }), null);
    assert.equal(guessCategory({ status: "NEW", tags: "", source: "MANUAL" }), "FRESH_AI");
    assert.equal(guessCategory({ status: "CUSTOMER", tags: "", source: "MANUAL" }), "ORDER_PLACED");
  });
});

describe("categoryUpdate", () => {
  const now = new Date("2026-12-07T10:00:00Z");
  it("Lost marks the lead Not interested (messaging blocked)", () => {
    assert.deepEqual(categoryUpdate("LOST", "CONTACTED", now), {
      status: "LOST",
      doNotContact: true,
      notInterestedAt: now,
      cooldownNotified: false,
      categoryAt: now,
    });
    assert.deepEqual(categoryUpdate("LOST", "LOST", now), { categoryAt: now });
  });
  it("another type on a Lost lead re-approaches it", () => {
    assert.deepEqual(categoryUpdate("FOLLOW_UP", "LOST", now), {
      category: "FOLLOW_UP",
      categoryAt: now,
      status: "CONTACTED",
      doNotContact: false,
      notInterestedAt: null,
      cooldownNotified: false,
    });
  });
  it("a normal change only sets the type; NONE clears it", () => {
    assert.deepEqual(categoryUpdate("QUOTATION", "QUALIFIED", now), { category: "QUOTATION", categoryAt: now });
    assert.deepEqual(categoryUpdate(NO_CATEGORY, "CONTACTED", now), { category: null, categoryAt: now });
  });
});
