import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CLAUDE_MODEL, aiChat, resolveClaudeModel, stripReasoning } from "@/lib/ai-router";

describe("resolveClaudeModel", () => {
  it("empty or retired models use the current Haiku", () => {
    for (const m of ["", "  ", "claude-3-5-haiku-20241022", "claude-3-haiku-20240307", "claude-3-7-sonnet-20250219",
      "claude-sonnet-4-20250514", "claude-opus-4-20250514", "claude-opus-4-1-20250805", "claude-sonnet-4-5", "claude-sonnet-4-5-20250929"]) {
      assert.equal(resolveClaudeModel(m), DEFAULT_CLAUDE_MODEL, m);
    }
    assert.equal(resolveClaudeModel(null), DEFAULT_CLAUDE_MODEL);
  });
  it("models still served are kept as configured", () => {
    for (const m of ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-4-5", "claude-opus-4-5", "claude-opus-4-8"]) {
      assert.equal(resolveClaudeModel(m), m);
    }
  });
});

describe("aiChat time budget", () => {
  it("never starts a provider without enough time left", async () => {
    const res = await aiChat([{ role: "user", content: "hi" }], { budgetMs: 1 });
    assert.equal(res.ok, false);
    assert.deepEqual(res.tried, []);
    assert.match(res.errors.join(" "), /no time left/);
  });
});

describe("stripReasoning", () => {
  it("keeps a normal answer", () => {
    assert.equal(stripReasoning("  - Call Amit first\n- Then Ravi "), "- Call Amit first\n- Then Ravi");
  });
  it("drops <think> blocks, keeps the answer", () => {
    assert.equal(stripReasoning("<think>Amit is 4 days late...</think>\n\nCall Amit first."), "Call Amit first.");
    assert.equal(stripReasoning("<THINK>a</THINK>x<think>b</think>y"), "xy");
  });
  it("keeps only what follows a lone closing tag", () => {
    assert.equal(stripReasoning("the user wants a list...</think>Here is the list."), "Here is the list.");
  });
  it("unfinished thinking is no answer", () => {
    assert.equal(stripReasoning("<think>Let me look at the overdue items and"), "");
    assert.equal(stripReasoning(""), "");
  });
});
