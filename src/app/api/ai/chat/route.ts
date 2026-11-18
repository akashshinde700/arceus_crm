import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { aiChat, type AiMessage } from "@/lib/ai-router";

/**
 * AI Team chat - talk to a virtual AI worker that has LIVE CRM context.
 * GET  /api/ai/chat?agentKey=sdr -> last 40 messages for that agent
 * POST /api/ai/chat { agentKey, message } -> reply saved + returned
 */

export const maxDuration = 60;

const VALID_AGENTS = new Set(["sdr", "followup", "analyst", "support"]);

async function buildCrmContext(): Promise<string> {
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [contactsByStatus, dealsByStage, openDeals, overdue, recentLeads, emailsWeek, waWeek, campaigns] =
    await Promise.all([
      db.contact.groupBy({ by: ["status"], _count: { _all: true } }),
      db.deal.groupBy({ by: ["stage"], _count: { _all: true }, _sum: { value: true } }),
      db.deal.findMany({
        where: { stage: { notIn: ["WON", "LOST"] } },
        include: { contact: { select: { name: true, company: true } } },
        orderBy: { updatedAt: "desc" },
        take: 8,
      }),
      db.followUp.findMany({
        where: { status: "PENDING", dueDate: { lt: now } },
        include: { contact: { select: { name: true, company: true } } },
        orderBy: { dueDate: "asc" },
        take: 6,
      }),
      db.contact.findMany({ orderBy: { createdAt: "desc" }, take: 6, select: { name: true, company: true, city: true, machineInterest: true, status: true, source: true, createdAt: true, email: true, phone: true } }),
      db.emailLog.count({ where: { createdAt: { gte: weekAgo }, status: "SENT" } }),
      db.whatsAppLog.count({ where: { createdAt: { gte: weekAgo }, status: { in: ["SENT", "DELIVERED", "READ"] } } }),
      db.campaign.findMany({ where: { status: { in: ["RUNNING", "PAUSED"] } }, select: { name: true, channel: true, status: true, sent: true, total: true }, take: 5 }),
    ]);

  const totalLeads = contactsByStatus.reduce((a, g) => a + g._count._all, 0);
  const openValue = openDeals.reduce((a, d) => a + d.value, 0);

  const lines: string[] = [];
  lines.push(`LIVE CRM SNAPSHOT (as of ${now.toLocaleString("en-IN")}):`);
  lines.push(`- Total leads: ${totalLeads}. By status: ${contactsByStatus.map((g) => `${g.status}=${g._count._all}`).join(", ") || "none"}`);
  lines.push(`- Pipeline by stage: ${dealsByStage.map((g) => `${g.stage}=${g._count._all} (INR ${Math.round(g._sum.value ?? 0)})`).join(", ") || "empty"}`);
  lines.push(`- Open deals value: INR ${Math.round(openValue)}`);
  if (openDeals.length) {
    lines.push("- Top open deals:");
    for (const d of openDeals) {
      lines.push(`  * ${d.title} - INR ${d.value} at stage ${d.stage}${d.contact ? `, contact ${d.contact.name} (${d.contact.company ?? "no company"})` : ""}`);
    }
  }
  lines.push(`- Overdue follow-ups: ${overdue.length}`);
  for (const f of overdue) {
    lines.push(`  * ${f.title} (due ${f.dueDate.toLocaleDateString("en-IN")})${f.contact ? ` for ${f.contact.name}` : ""}`);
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
  const agentKey = req.nextUrl.searchParams.get("agentKey") || "team";
  const messages = await db.aiChatMessage.findMany({
    where: { agentKey },
    orderBy: { createdAt: "asc" },
    take: 40,
  });
  return NextResponse.json(messages);
}

export async function POST(req: NextRequest) {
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

    const result = await aiChat(messages, { temperature: 0.5 });
    const reply = result.ok
      ? result.content
      : "Sorry - all AI providers failed right now. Please check the AI keys in Settings or try again in a minute.";

    const [, saved] = await Promise.all([
      db.aiChatMessage.create({ data: { agentKey, role: "user", content: message } }),
      db.aiChatMessage.create({
        data: { agentKey, role: "assistant", content: reply, agentId: agent.id },
      }),
    ]);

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
    return NextResponse.json({ error: e instanceof Error ? e.message : "AI chat failed" }, { status: 500 });
  }
}
