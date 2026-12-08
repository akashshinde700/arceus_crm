import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";

/**
 * Riya (SDR) and Arjun (follow-up) pick a small batch of leads (`take: 5` /
 * `take: 8`). Leads that already wait on a PENDING follow-up must be excluded
 * in the query itself: when the skip happened after `take`, the first N leads
 * that still had open tasks filled the batch and every run created 0 tasks
 * (seen live: top-5 hot NEW leads all held a pending Riya task, 89 others
 * never got one).
 */

type Args = { where?: Record<string, unknown>; take?: number };

const g = globalThis as unknown as { __mockModel?: Record<string, unknown> };

const { runAiAgentTasks } = await import("@/lib/ai-agents");

function stub(enabledKeys: string[], leads: Record<string, unknown>[]) {
  const findManyCalls: Args[] = [];
  const created: { data: Record<string, unknown> }[] = [];
  g.__mockModel = {
    aiAgent: {
      findUnique: async ({ where }: { where: { key: string } }) => ({ key: where.key, name: where.key, enabled: enabledKeys.includes(where.key) }),
      update: async () => null,
    },
    contact: {
      findMany: async (args: Args) => {
        findManyCalls.push(args);
        return leads;
      },
    },
    followUp: {
      count: async () => 0,
      create: async (args: { data: Record<string, unknown> }) => {
        created.push(args);
        return {};
      },
    },
    activity: { create: async () => ({}) },
    notification: { create: async () => ({}) },
  };
  return { findManyCalls, created };
}

const lead = { id: "c6", name: "Lead six", score: 95, assignedToId: "u1", company: null, machineInterest: null, updatedAt: new Date("2026-01-01") };

describe("AI agents skip leads with a pending follow-up inside the query", () => {
  afterEach(() => {
    g.__mockModel = undefined;
  });

  it("Riya (sdr) asks only for hot NEW leads without a pending follow-up", async () => {
    const { findManyCalls, created } = stub(["sdr"], [lead]);
    const res = await runAiAgentTasks("MANUAL");
    assert.equal(findManyCalls.length, 1);
    assert.deepEqual(findManyCalls[0].where?.followUps, { none: { status: "PENDING" } });
    assert.equal(findManyCalls[0].where?.status, "NEW");
    assert.equal(findManyCalls[0].take, 5);
    // the free lead the query returns gets the task, on its human owner
    assert.equal(created.length, 1);
    assert.equal(created[0].data.assignedToId, "u1");
    assert.equal(created[0].data.priority, "HIGH");
    assert.equal(res.results.find((r) => r.key === "sdr")?.tasks, 1);
  });

  it("Arjun (followup) asks only for quiet leads without a pending follow-up", async () => {
    const { findManyCalls, created } = stub(["followup"], [lead]);
    const res = await runAiAgentTasks("MANUAL");
    assert.equal(findManyCalls.length, 1);
    assert.deepEqual(findManyCalls[0].where?.followUps, { none: { status: "PENDING" } });
    assert.equal(findManyCalls[0].take, 8);
    assert.equal(created.length, 1);
    assert.equal(created[0].data.assignedToId, "u1");
    assert.equal(res.results.find((r) => r.key === "followup")?.tasks, 1);
  });

  it("disabled agents do not query leads at all", async () => {
    const { findManyCalls, created } = stub([], [lead]);
    const res = await runAiAgentTasks("MANUAL");
    assert.equal(findManyCalls.length, 0);
    assert.equal(created.length, 0);
    assert.ok(res.results.every((r) => r.tasks === 0));
  });
});
