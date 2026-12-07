import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { IST_TZ_OFFSET_MIN, dayBounds, parseTzOffset, startOfDayInZone } from "@/lib/day-range";

describe("dayBounds: follow-up days follow the user's calendar, not the UTC server", () => {
  it("01:30 IST belongs to the new India day (the UTC server still says yesterday)", () => {
    const now = new Date("2026-12-07T20:00:00Z"); // 8 Dec 01:30 IST
    const { startOfToday, startOfTomorrow } = dayBounds(now, IST_TZ_OFFSET_MIN);
    assert.equal(startOfToday.toISOString(), "2026-12-07T18:30:00.000Z"); // 8 Dec 00:00 IST
    assert.equal(startOfTomorrow.toISOString(), "2026-12-08T18:30:00.000Z"); // 9 Dec 00:00 IST
  });

  it("a follow-up at 08:30 IST counts as today when checked at 01:30 IST", () => {
    const now = new Date("2026-12-07T20:00:00Z");
    const due = new Date("2026-12-08T03:00:00Z"); // 8 Dec 08:30 IST
    const { startOfToday, startOfTomorrow } = dayBounds(now, IST_TZ_OFFSET_MIN);
    assert.ok(due >= startOfToday && due < startOfTomorrow);
  });

  it("afternoon in India: today started at the previous UTC evening", () => {
    const { startOfToday } = dayBounds(new Date("2026-12-07T12:57:00Z"), IST_TZ_OFFSET_MIN);
    assert.equal(startOfToday.toISOString(), "2026-12-06T18:30:00.000Z");
  });

  it("works for other zones too (UTC, UTC-5)", () => {
    assert.equal(startOfDayInZone(new Date("2026-12-07T12:00:00Z"), 0).toISOString(), "2026-12-07T00:00:00.000Z");
    assert.equal(startOfDayInZone(new Date("2026-12-07T03:00:00Z"), 300).toISOString(), "2026-12-06T05:00:00.000Z");
  });
});

describe("parseTzOffset", () => {
  it("accepts real offsets and falls back to India for junk", () => {
    assert.equal(parseTzOffset("-330"), -330);
    assert.equal(parseTzOffset("60"), 60);
    assert.equal(parseTzOffset(null), IST_TZ_OFFSET_MIN);
    assert.equal(parseTzOffset(""), IST_TZ_OFFSET_MIN);
    assert.equal(parseTzOffset("abc"), IST_TZ_OFFSET_MIN);
    assert.equal(parseTzOffset("9999"), IST_TZ_OFFSET_MIN);
  });
});
