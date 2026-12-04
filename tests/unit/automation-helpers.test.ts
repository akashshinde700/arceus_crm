import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { inSendWindow, sendWindowLabel, istHour } from "@/lib/autopilot-health";
import { smtpConfigured, textToHtml, splitAddresses } from "@/lib/mailer";
import { fillVars, randomInt } from "@/lib/campaign-queue";
import { ruleMatches } from "@/lib/auto-reply";

describe("autopilot send window", () => {
  it("evaluates IST hours correctly inside and outside day windows", () => {
    // 06:00 UTC = 11:30 IST (inside 09:00-21:00 IST)
    const middayUtc = new Date("2026-06-01T06:00:00Z");
    assert.equal(istHour(middayUtc), 11);
    assert.equal(
      inSendWindow({ sendWindowEnabled: true, sendWindowStartHour: 9, sendWindowEndHour: 21 }, middayUtc),
      true
    );

    // 20:00 UTC = 01:30 IST (outside 09:00-21:00 IST)
    const nightUtc = new Date("2026-06-01T20:00:00Z");
    assert.equal(istHour(nightUtc), 1);
    assert.equal(
      inSendWindow({ sendWindowEnabled: true, sendWindowStartHour: 9, sendWindowEndHour: 21 }, nightUtc),
      false
    );
    assert.equal(
      inSendWindow({ sendWindowEnabled: false, sendWindowStartHour: 9, sendWindowEndHour: 21 }, nightUtc),
      true
    );
    assert.equal(
      sendWindowLabel({ sendWindowEnabled: true, sendWindowStartHour: 9, sendWindowEndHour: 21 }),
      "09:00-21:00 IST"
    );
  });
});

describe("mailer and template helpers", () => {
  it("escapes HTML and formats paragraphs in textToHtml", () => {
    const html = textToHtml("Hello <script>\nLine 2\n\nPara 2");
    assert.ok(html.includes("&lt;script&gt;"));
    assert.ok(html.includes("<br/>"));
    assert.ok(html.includes("</p><p"));
  });

  it("checks smtpConfigured and splitAddresses", () => {
    assert.equal(smtpConfigured({ smtpHost: "smtp.gmail.com", smtpUser: "a@b.com", smtpPass: "pw" }), true);
    assert.equal(smtpConfigured({ smtpHost: "smtp.gmail.com", smtpUser: "a@b.com", smtpPass: "" }), false);
    assert.deepEqual(splitAddresses("a@b.com; c@d.com,\n e@f.com"), ["a@b.com", "c@d.com", "e@f.com"]);
  });

  it("renders campaign template variables and bounded randomInt", () => {
    const out = fillVars("Hi {{name}} at {{company}} in {{city}} ({{machine}})", {
      name: "Vikram Singh",
      company: "Bright Foods",
      city: "Mumbai",
      machineInterest: "Pouch Packer",
    });
    assert.equal(out, "Hi Vikram at Bright Foods in Mumbai (Pouch Packer)");
    for (let i = 0; i < 20; i++) {
      const n = randomInt(5, 10);
      assert.ok(n >= 5 && n <= 10);
    }
  });
});

describe("auto-reply rule matching", () => {
  it("supports CONTAINS_ANY, CONTAINS_ALL, and REGEX", () => {
    assert.equal(ruleMatches({ matchType: "CONTAINS_ANY", keywords: "price, quote" }, "Can you send price?"), true);
    assert.equal(ruleMatches({ matchType: "CONTAINS_ALL", keywords: "pouch, price" }, "pouch machine price"), true);
    assert.equal(ruleMatches({ matchType: "CONTAINS_ALL", keywords: "pouch, price" }, "pouch machine"), false);
    assert.equal(ruleMatches({ matchType: "REGEX", keywords: "\\b500\\s*ml\\b" }, "Need 500 ml bottle filler"), true);
    assert.equal(ruleMatches({ matchType: "REGEX", keywords: "[invalid(" }, "hello"), false);
  });
});
