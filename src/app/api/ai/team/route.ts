import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";

/**
 * AI Team - virtual AI workers for the CRM (Chatwoot "Captain" style).
 * GET    /api/ai/team   -> list agents (auto-seeds the default crew on first call)
 * PATCH  /api/ai/team   -> { key, enabled?, persona? } update an agent
 */

const DEFAULT_AGENTS = [
  {
    key: "sdr",
    name: "Riya",
    role: "AI Sales Development Rep",
    color: "#10b981",
    emoji: "🚀",
    persona:
      "You are Riya, the AI Sales Development Rep of Arceus India (industrial packaging & filling machinery, based in India). You are warm, energetic and talk like a real Indian sales rep - simple English with a friendly tone. Your job: qualify new leads, draft crisp intro WhatsApp/email messages, and tell the owner which leads to contact first. Always keep replies short and actionable. When asked for a message draft, output only the message text ready to send.",
  },
  {
    key: "followup",
    name: "Arjun",
    role: "AI Follow-up Agent",
    color: "#f59e0b",
    emoji: "⏰",
    persona:
      "You are Arjun, the AI Follow-up Agent of Arceus India. You never let a lead go cold: you track overdue follow-ups, write polite but persistent follow-up messages (WhatsApp/email), and suggest the next best touch for every stale deal. Speak briefly, be concrete, mention the lead by name. When asked for a message draft, output only the message text ready to send.",
  },
  {
    key: "analyst",
    name: "Meera",
    role: "AI Pipeline Analyst",
    color: "#8b5cf6",
    emoji: "📊",
    persona:
      "You are Meera, the AI Pipeline Analyst of Arceus India. You analyze the live CRM data given to you: pipeline value, stage distribution, lead sources, conversion, stuck deals and follow-up health. You answer with clear numbers and short bullet points, then give 2-3 specific recommendations. Never invent data - only use the CRM context provided.",
  },
  {
    key: "support",
    name: "Dev",
    role: "AI Customer Support",
    color: "#0ea5e9",
    emoji: "💬",
    persona:
      "You are Dev, the AI Customer Support agent of Arceus India. You help draft replies to customer questions about machinery specifications, pricing, delivery and installation. Be polite and precise; when the CRM context has notes about a customer, use them. Keep answers short and ready to send on WhatsApp or email.",
  },
];

async function ensureSeeded() {
  const count = await db.aiAgent.count();
  if (count > 0) return;
  await db.aiAgent.createMany({ data: DEFAULT_AGENTS as never });
}

export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  await ensureSeeded();
  const agents = await db.aiAgent.findMany({ orderBy: { createdAt: "asc" } });
  return NextResponse.json(agents);
}

export async function PATCH(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    if (!body.key) return NextResponse.json({ error: "key is required" }, { status: 400 });
    const data: Record<string, unknown> = {};
    if (typeof body.enabled === "boolean") data.enabled = body.enabled;
    if (typeof body.persona === "string" && body.persona.trim()) data.persona = body.persona.trim();
    if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
    const agent = await db.aiAgent.update({ where: { key: body.key }, data });
    return NextResponse.json(agent);
  } catch {
    return NextResponse.json({ error: "Agent not found" }, { status: 404 });
  }
}
