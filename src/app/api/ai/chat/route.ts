import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin";
import { aiChat, INTERACTIVE_AI, type AiMessage } from "@/lib/ai-router";
import { CRM_TIME_ZONE, dayBounds } from "@/lib/day-range";

/**
 * AI Team chat - talk to a virtual AI worker that has LIVE CRM context.
 * GET  /api/ai/chat?agentKey=sdr -> last 40 messages for that agent
 * POST /api/ai/chat { agentKey, message } -> reply saved + returned
 *
 * Admin only (like the rest of the AI Team): the context holds every lead.
 */

export const maxDuration = 120;

const VALID_AGENTS = new Set(["sdr", "followup", "analyst", "support"]);

const when = (d: Date) =>
  d.toLocaleString("en-IN", { timeZone: CRM_TIME_ZONE, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const timeOnly = (d: Date) => d.toLocaleTimeString("en-IN", { timeZone: CRM_TIME_ZONE, hour: "numeric", minute: "2-digit" });

async function buildCrmContext(): Promise<string> {
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  // follow-up days follow the India calendar, same as the Follow-ups page
  const { startOfToday, startOfTomorrow } = dayBounds(now);
  const fuInclude = {
    contact: { select: { name: true, company: true } },
    assignedTo: { select: { name: true } },
  } as const;

  const [
    contactsByStatus,
    dealsByStage,
    openDeals,
    overdueCount,
    overdue,
    todayCount,
    dueToday,
    upcomingCount,
    upcoming,
    pendingByOwner,
    team,
    recentLeads,
    emailsWeek,
    waWeek,
    campaigns,
  ] = await Promise.all([
      db.contact.groupBy({ by: ["status"], _count: { _all: true } }),
      db.deal.groupBy({ by: ["stage"], _count: { _all: true }, _sum: { value: true } }),
      db.deal.findMany({
        where: { stage: { notIn: ["WON", "LOST"] } },
        include: { contact: { select: { name: true, company: true } } },
        orderBy: { updatedAt: "desc" },
        take: 8,
      }),
      db.followUp.count({ where: { status: "PENDING", dueDate: { lt: startOfToday } } }),
      db.followUp.findMany({
        where: { status: "PENDING", dueDate: { lt: startOfToday } },
        include: fuInclude,
        orderBy: { dueDate: "asc" },
        take: 8,
      }),
      db.followUp.count({ where: { status: "PENDING", dueDate: { gte: startOfToday, lt: startOfTomorrow } } }),
      db.followUp.findMany({
        where: { status: "PENDING", dueDate: { gte: startOfToday, lt: startOfTomorrow } },
        include: fuInclude,
        orderBy: { dueDate: "asc" },
        take: 15,
      }),
      db.followUp.count({ where: { status: "PENDING", dueDate: { gte: startOfTomorrow } } }),
      db.followUp.findMany({
        where: { status: "PENDING", dueDate: { gte: startOfTomorrow } },
        include: fuInclude,
        orderBy: { dueDate: "asc" },
        take: 6,
      }),
      db.followUp.groupBy({ by: ["assignedToId"], where: { status: "PENDING" }, _count: { _all: true } }),
      db.teamMember.findMany({ select: { id: true, name: true } }),
      db.contact.findMany({ orderBy: { createdAt: "desc" }, take: 6, select: { name: true, company: true, city: true, machineInterest: true, status: true, source: true, createdAt: true, email: true, phone: true } }),
      db.emailLog.count({ where: { createdAt: { gte: weekAgo }, status: "SENT" } }),
      db.whatsAppLog.count({ where: { createdAt: { gte: weekAgo }, status: { in: ["SENT", "DELIVERED", "READ"] } } }),
      db.campaign.findMany({ where: { status: { in: ["RUNNING", "PAUSED"] } }, select: { name: true, channel: true, status: true, sent: true, total: true }, take: 5 }),
    ]);

  const totalLeads = contactsByStatus.reduce((a, g) => a + g._count._all, 0);
  const openValue = openDeals.reduce((a, d) => a + d.value, 0);

  const lines: string[] = [];
  lines.push(`LIVE CRM SNAPSHOT (as of ${now.toLocaleString("en-IN", { timeZone: CRM_TIME_ZONE })} India time):`);
  lines.push(`- Total leads: ${totalLeads}. By status: ${contactsByStatus.map((g) => `${g.status}=${g._count._all}`).join(", ") || "none"}`);
  lines.push(`- Pipeline by stage: ${dealsByStage.map((g) => `${g.stage}=${g._count._all} (INR ${Math.round(g._sum.value ?? 0)})`).join(", ") || "empty"}`);
  lines.push(`- Open deals value: INR ${Math.round(openValue)}`);
  if (openDeals.length) {
    lines.push("- Top open deals:");
    for (const d of openDeals) {
      lines.push(`  * ${d.title} - INR ${d.value} at stage ${d.stage}${d.contact ? `, contact ${d.contact.name} (${d.contact.company ?? "no company"})` : ""}`);
    }
  }
  type Fu = (typeof dueToday)[number];
  const fuLine = (f: Fu, at: string) =>
    `  * ${f.title} - ${f.type}, ${at}${f.contact ? `, lead ${f.contact.name}${f.contact.company ? ` (${f.contact.company})` : ""}` : ""}${f.assignedTo ? `, owner ${f.assignedTo.name}` : ", unassigned"}`;
  lines.push(
    `- Pending follow-ups: ${overdueCount + todayCount + upcomingCount} (overdue = due before today: ${overdueCount}; due today: ${todayCount}; upcoming after today: ${upcomingCount})`
  );
  const names = new Map(team.map((m) => [m.id, m.name]));
  if (pendingByOwner.length) {
    lines.push(
      `- Pending follow-ups per person: ${pendingByOwner
        .sort((a, b) => b._count._all - a._count._all)
        .map((g) => `${g.assignedToId ? names.get(g.assignedToId) ?? "former member" : "unassigned"}=${g._count._all}`)
        .join(", ")}`
    );
  }
  if (dueToday.length) {
    lines.push(`- Due today${todayCount > dueToday.length ? ` (first ${dueToday.length} of ${todayCount})` : ""}:`);
    for (const f of dueToday) lines.push(fuLine(f, `at ${timeOnly(f.dueDate)}`));
  }
  if (overdue.length) {
    lines.push(`- Overdue${overdueCount > overdue.length ? ` (oldest ${overdue.length} of ${overdueCount})` : ""}:`);
    for (const f of overdue) lines.push(fuLine(f, `was due ${when(f.dueDate)}`));
  }
  if (upcoming.length) {
    lines.push(`- Next upcoming${upcomingCount > upcoming.length ? ` (first ${upcoming.length} of ${upcomingCount})` : ""}:`);
    for (const f of upcoming) lines.push(fuLine(f, `due ${when(f.dueDate)}`));
  }
  if (recentLeads.length) {
    lines.push("- Newest leads:");
    for (const c of recentLeads) {
      lines.push(`  * ${c.name}${c.company ? ` (${c.company})` : ""}${c.city ? ` - ${c.city}` : ""} [${c.status}, source ${c.source}]${c.machineInterest ? `, wants: ${c.machineInterest}` : ""}${c.email ? `, email ${c.email}` : ""}${c.phone ? `, phone ${c.phone}` : ""}`);
    }
  }
  lines.push(`- Outreach last 7 days: ${emailsWeek} emails delivered, ${waWeek} WhatsApp messages sent`);
  if (campaigns.length) {
    lines.push(`- Active bulk campaigns: ${campaigns.map((c) => `${c.name} (${c.channel}, ${c.sent}/${c.total} sent, ${c.status})`).join("; ")}`);
  } else {
    lines.push("- Active bulk campaigns: none");
  }
  return lines.join("\n");
}

export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const agentKey = req.nextUrl.searchParams.get("agentKey") || "team";
  // newest 40, shown oldest first (asc + take returned the FIRST 40 ever,
  // so after 40 messages new replies never appeared)
  const latest = await db.aiChatMessage.findMany({
    where: { agentKey },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 40,
  });
  return NextResponse.json(latest.reverse());
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const receivedAt = new Date();
  try {
    const body = await req.json();
    const message = (body.message || "").trim();
    const agentKey = VALID_AGENTS.has(body.agentKey) ? body.agentKey : "sdr";
    if (!message) return NextResponse.json({ error: "message is required" }, { status: 400 });
    if (message.length > 4000) return NextResponse.json({ error: "Message too long" }, { status: 400 });

    const agent = await db.aiAgent.findUnique({ where: { key: agentKey } });
    if (!agent) return NextResponse.json({ error: "Unknown agent" }, { status: 404 });
    if (!agent.enabled) {
      return NextResponse.json({ error: `${agent.name} is switched off - enable the agent to chat.` }, { status: 409 });
    }

    const [context, history] = await Promise.all([
      buildCrmContext(),
      db.aiChatMessage.findMany({ where: { agentKey }, orderBy: { createdAt: "desc" }, take: 12 }),
    ]);

    const messages: AiMessage[] = [
      { role: "system", content: `${agent.persona}\n\nYou have direct access to live CRM data. Use it when answering. Keep replies under 220 words unless the user asks for a detailed report.\n\n${context}` },
      ...history.reverse().map((m) => ({ role: m.role === "user" ? ("user" as const) : ("assistant" as const), content: m.content })),
      { role: "user", content: message },
    ];

    const result = await aiChat(messages, { temperature: 0.5, ...INTERACTIVE_AI });
    if (!result.ok) {
      // Nothing is saved: a failure must not look like a reply, and it would
      // be fed back to the model as history next time.
      return NextResponse.json(
        {
          error: "The AI did not answer in time. Please try again in a minute (an admin can check the AI keys in Settings).",
          tried: result.tried,
        },
        { status: 502 }
      );
    }

    // Saved one after the other with distinct times so the question always
    // lists before its answer.
    await db.aiChatMessage.create({ data: { agentKey, role: "user", content: message, createdAt: receivedAt } });
    const saved = await db.aiChatMessage.create({
      data: { agentKey, role: "assistant", content: result.content, agentId: agent.id },
    });

    await db.aiAgent.update({
      where: { id: agent.id },
      data: { tasksDone: { increment: 1 } },
    });

    return NextResponse.json({
      reply: saved,
      provider: result.provider,
      agents: undefined,
    });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "AI chat failed" }, { status: 500 });
  }
}
