import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isGroupJid, parseWaGroups } from "@/lib/evolution";

describe("isGroupJid", () => {
  it("accepts @g.us JIDs in any case, with surrounding whitespace", () => {
    assert.equal(isGroupJid("314159265@g.us"), true);
    assert.equal(isGroupJid("  120363-GROUP@g.US "), true);
  });

  it("rejects contacts, phone JIDs and plain numbers", () => {
    assert.equal(isGroupJid("919876543210"), false);
    assert.equal(isGroupJid("919876543210@s.whatsapp.net"), false);
    assert.equal(isGroupJid(""), false);
    assert.equal(isGroupJid("machinery@g.us.com"), false);
  });
});

describe("parseWaGroups", () => {
  it("reads the v2 array shape (id/subject/participants)", () => {
    const groups = parseWaGroups([
      { id: "314159265@g.us", subject: "Machinery dealers", participants: [{ id: "91@s.whatsapp.net" }, { id: "92@s.whatsapp.net" }] },
      { id: "1203630@g.us", subject: "Plant visits", participants: [] },
    ]);
    assert.deepEqual(groups, [
      { jid: "314159265@g.us", name: "Machinery dealers", participants: 2 },
      { jid: "1203630@g.us", name: "Plant visits", participants: 0 },
    ]);
  });

  it("reads the { groups: [...] } wrapper shape and the jid/name field names", () => {
    const groups = parseWaGroups({
      groups: [{ jid: "555@g.us", name: "CNC buyers", participants: ["a", "b", "c"] }],
    });
    assert.deepEqual(groups, [{ jid: "555@g.us", name: "CNC buyers", participants: 3 }]);
  });

  it("skips contacts, non-group JIDs and garbage rows without failing", () => {
    const groups = parseWaGroups([
      { id: "919876543210@s.whatsapp.net", subject: "A contact, not a group" },
      { id: "not-a-jid", subject: "garbage" },
      null,
      42,
      "a plain string row",
      { subject: "no JID at all" },
      { id: "777@g.us", subject: "  ", name: "Fallback via name" },
    ]);
    assert.deepEqual(groups, [{ jid: "777@g.us", name: "Fallback via name", participants: 0 }]);
  });

  it("falls back name-wise to the JID when neither subject nor name exists", () => {
    const groups = parseWaGroups([{ id: "888@g.us" }]);
    assert.deepEqual(groups, [{ jid: "888@g.us", name: "888@g.us", participants: 0 }]);
  });

  it("returns [] for null, scalar and empty inputs", () => {
    assert.deepEqual(parseWaGroups(null), []);
    assert.deepEqual(parseWaGroups(undefined), []);
    assert.deepEqual(parseWaGroups("nope"), []);
    assert.deepEqual(parseWaGroups({}), []);
    assert.deepEqual(parseWaGroups([]), []);
  });
});
