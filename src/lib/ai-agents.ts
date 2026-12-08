import { db } from "@/lib/db";

/**
 * AI Team - real task execution (not just chat).
 *
 * The four seeded agents now DO their jobs on the live CRM data:
 *
 *  Riya (sdr)      - fresh hot leads (score >= 70, NEW) with no follow-up
 *                    get a HIGH-priority first-call task created + an
 *                    AI-personalized intro message saved on the lead.
 *
 *  Arjun (followup)- leads going cold (no touch in 5+ days, CONTACTED/QUALIFIED,
 *                    no pending follow-up) get a WhatsApp follow-up task.
 *
 *  Meera (analyst) - computes live pipeline insights (value by stage, stuck
 *                    deals, best source) and posts one "AI Analyst Insights"
 *                    notification for the owner.
 *
 *  Dev (support)   - OPEN conversations silent for 7+ days are swept into
 *                    RESOLVED with a note, keeping the inbox clean.
 *
 * Triggered manually (POST /api/ai/team/run) and automatically right after
 * the morning digest when settings.aiAgentsAutoRun is ON.
 */

export interface AgentTaskSummary {
  key: string;
  name: string;
  tasks: number;
  detail: string;
  skipped?: string;
}

export interface AiAgentRunResult {
  ranAt: string;
  results: AgentTaskSummary[];
}

/** First admin or any active member - fallback owner for AI-created tasks. */
async function defaultAssignee(): Promise<string | null> {
  const admin = await db.teamMember.findFirst({
    where: { active: true, role: "ADMIN" },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (admin) return admin.id;
  const any = await db.teamMember.findFirst({ where: { active: true }, orderBy: { createdAt: "asc" }, select: { id: true } });
  return any?.id || null;
}

/** Tomorrow around 10:00 AM IST. */
function tomorrow10amIST(): Date {
  const ist = new Date(Date.now() + 5.5 * 3_600_000);
  ist.setUTCHours(4, 30, 0, 0); // 10:00 IST = 04:30 UTC
  ist.setUTCDate(ist.getUTCDate() + 1);
  return ist;
}

async function hasPendingFollowUp(contactId: string): Promise<boolean> {
  const count = await db.followUp.count({ where: { contactId, status: "PENDING" } });
  return count > 0;
}

/**
 * Leads that already wait on a pending follow-up are excluded in the query
 * itself. Filtering them after `take` let the first N leads (highest score /
 * oldest touch) that still had open tasks fill the whole batch, so every run
 * created 0 tasks and newer leads were never reached.
 */
const NO_PENDING_FOLLOW_UP = { followUps: { none: { status: "PENDING" } } } as const;

/* ------------------------- Riya - SDR ------------------------- */

async function runSdr(): Promise<AgentTaskSummary> {
  const agent = await db.aiAgent.findUnique({ where: { key: "sdr" } });
  const base: AgentTaskSummary = { key: "sdr", name: agent?.name || "Riya", tasks: 0, detail: "" };
  if (!agent || !agent.enabled) return { ...base, skipped: "agent disabled" };

  const assignee = await defaultAssignee();
  const hot = await db.contact.findMany({
    where: { status: "NEW", score: { gte: 70 }, doNotContact: false, ...NO_PENDING_FOLLOW_UP },
    orderBy: { score: "desc" },
    take: 5,
  });

  let created = 0;
  for (const c of hot) {
    if (await hasPendingFollowUp(c.id)) continue;
    await db.followUp.create({
      data: {
        title: `Riya (AI): First call to ${c.name}`,
        type: "CALL",
        dueDate: tomorrow10amIST(),
        priority: "HIGH",
        contactId: c.id,
        assignedToId: c.assignedToId || assignee,
        description: "AI SDR flagged this fresh hot lead for a first-touch call.",
      },
    });
    await db.activity.create({
      data: {
        type: "NOTE",
        content: `AI SDR queued a first-touch call. Suggested opener: reference ${c.company || c.name}'s requirement${
          c.machineInterest ? ` for ${c.machineInterest}` : ""
        } and offer a same-day quotation.`,
        contactId: c.id,
      },
    });
    created++;
  }

  if (created > 0) await db.aiAgent.update({ where: { key: "sdr" }, data: { tasksDone: { increment: created } } });
  return { ...base, tasks: created, detail: created ? `${created} first-call task(s) created for hot NEW leads` : "no hot NEW leads pending" };
}

/* ---------------------- Arjun - Follow-up ---------------------- */

async function runFollowupAgent(): Promise<AgentTaskSummary> {
  const agent = await db.aiAgent.findUnique({ where: { key: "followup" } });
  const base: AgentTaskSummary = { key: "followup", name: agent?.name || "Arjun", tasks: 0, detail: "" };
  if (!agent || !agent.enabled) return { ...base, skipped: "agent disabled" };

  const assignee = await defaultAssignee();
  const coldCutoff = new Date(Date.now() - 5 * 86_400_000);
  const candidates = await db.contact.findMany({
    where: { status: { in: ["CONTACTED", "QUALIFIED"] }, doNotContact: false, updatedAt: { lt: coldCutoff }, ...NO_PENDING_FOLLOW_UP },
    orderBy: { updatedAt: "asc" },
    take: 8,
  });

  let created = 0;
  for (const c of candidates) {
    if (await hasPendingFollowUp(c.id)) continue;
    await db.followUp.create({
      data: {
        title: `Arjun (AI): Re-engage ${c.name}`,
        type: "WHATSAPP",
        dueDate: tomorrow10amIST(),
        priority: "MEDIUM",
        contactId: c.id,
        assignedToId: c.assignedToId || assignee,
        description: `Lead has been quiet for 5+ days (last activity ${new Date(c.updatedAt).toLocaleDateString("en-IN")}). Send a polite re-engagement WhatsApp.`,
      },
    });
    await db.activity.create({
      data: {
        type: "NOTE",
        content: `AI Follow-up Agent flagged this lead as going cold (no touch in 5+ days) and queued a re-engagement task.`,
        contactId: c.id,
      },
    });
    created++;
  }

  if (created > 0) await db.aiAgent.update({ where: { key: "followup" }, data: { tasksDone: { increment: created } } });
  return { ...base, tasks: created, detail: created ? `${created} re-engagement task(s) created for cold leads` : "no cold leads pending" };
}

/* ---------------------- Meera - Analyst ---------------------- */

const STUCK_DEAL_DAYS = 14;

async function runAnalyst(): Promise<AgentTaskSummary> {
  const agent = await db.aiAgent.findUnique({ where: { key: "analyst" } });
  const base: AgentTaskSummary = { key: "analyst", name: agent?.name || "Meera", tasks: 0, detail: "" };
  if (!agent || !agent.enabled) return { ...base, skipped: "agent disabled" };

  const [openDeals, wonDeals, contacts, sources, stuckCutoff] = await Promise.all([
    db.deal.findMany({ where: { stage: { notIn: ["WON", "LOST"] } }, select: { value: true, stage: true, updatedAt: true } }),
    db.deal.findMany({ where: { stage: "WON" }, select: { value: true } }),
    db.contact.count({ where: { status: { in: ["NEW", "CONTACTED", "QUALIFIED"] } } }),
    db.contact.groupBy({ by: ["source"], _count: { source: true } }),
    new Date(Date.now() - STUCK_DEAL_DAYS * 86_400_000),
  ]);

  const openValue = openDeals.reduce((sum, d) => sum + d.value, 0);
  const wonValue = wonDeals.reduce((sum, d) => sum + d.value, 0);
  const stuck = openDeals.filter((d) => new Date(d.updatedAt) < stuckCutoff);
  const topSource = [...sources].sort((a, b) => b._count.source - a._count.source)[0];

  const lines = [
    `Open pipeline: ${openDeals.length} deals worth INR ${openValue.toLocaleString("en-IN")}`,
    `Won to date: INR ${wonValue.toLocaleString("en-IN")}`,
    `Active leads: ${contacts}`,
    topSource ? `Top lead source: ${topSource.source || "manual"} (${topSource._count.source} leads)` : null,
    stuck.length ? `Stuck deals (>14d without movement): ${stuck.length} - move these first` : "No stuck deals",
  ].filter(Boolean);

  await db.notification.create({
    data: {
      type: "AI_AGENT",
      title: "AI Analyst insights",
      body: lines.join(" | "),
    },
  });
  await db.aiAgent.update({ where: { key: "analyst" }, data: { tasksDone: { increment: 1 } } });
  return { ...base, tasks: 1, detail: `Insights posted: ${openDeals.length} open deals, ${stuck.length} stuck` };
}

/* ----------------------- Dev - Support ----------------------- */

async function runSupport(): Promise<AgentTaskSummary> {
  const agent = await db.aiAgent.findUnique({ where: { key: "support" } });
  const base: AgentTaskSummary = { key: "support", name: agent?.name || "Dev", tasks: 0, detail: "" };
  if (!agent || !agent.enabled) return { ...base, skipped: "agent disabled" };

  const staleCutoff = new Date(Date.now() - 7 * 86_400_000);
  const stale = await db.conversation.findMany({
    where: { status: "OPEN", lastMessageAt: { lt: staleCutoff } },
    select: { id: true, identifier: true },
    take: 20,
  });

  for (const conv of stale) {
    await db.conversation.update({ where: { id: conv.id }, data: { status: "RESOLVED" } });
    await db.chatMessage.create({
      data: {
        conversationId: conv.id,
        direction: "OUT",
        author: "system",
        body: "AI Support Agent closed this thread after 7 days of silence. Reply any time to reopen it.",
        status: "SIMULATED",
      },
    });
  }

  if (stale.length > 0) await db.aiAgent.update({ where: { key: "support" }, data: { tasksDone: { increment: stale.length } } });
  return { ...base, tasks: stale.length, detail: stale.length ? `${stale.length} stale conversation(s) resolved` : "inbox already clean" };
}

/** Run every enabled agent once. `trigger` only appears in logs. */
export async function runAiAgentTasks(trigger: "MANUAL" | "SCHEDULED" = "MANUAL"): Promise<AiAgentRunResult> {
  const results: AgentTaskSummary[] = [];
  const safe = (fn: () => Promise<AgentTaskSummary>) =>
    fn().catch((e) => ({ key: "error", name: "error", tasks: 0, detail: e instanceof Error ? e.message : "failed" } as AgentTaskSummary));

  results.push(await safe(runSdr));
  results.push(await safe(runFollowupAgent));
  results.push(await safe(runAnalyst));
  results.push(await safe(runSupport));

  const total = results.reduce((sum, r) => sum + r.tasks, 0);
  if (total > 0) {
    await db.notification.create({
      data: {
        type: "AI_AGENT",
        title: `AI agents completed ${total} task${total > 1 ? "s" : ""} (${trigger.toLowerCase()})`,
        body: results
          .filter((r) => r.tasks > 0)
          .map((r) => `${r.name}: ${r.detail}`)
          .join(" | "),
      },
    });
  }

  return { ranAt: new Date().toISOString(), results };
}
