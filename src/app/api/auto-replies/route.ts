import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";

/** GET /api/auto-replies -> rules + engine status (settings). POST -> create rule. */
export async function GET() {
  const [rules, settings] = await Promise.all([
    db.autoReplyRule.findMany({ orderBy: [{ priority: "asc" }, { createdAt: "asc" }] }),
    db.settings.findUnique({ where: { id: "default" } }),
  ]);
  return NextResponse.json({
    rules,
    engine: settings
      ? {
          autoReplyEnabled: settings.autoReplyEnabled,
          autoReplyAiEnabled: settings.autoReplyAiEnabled,
          businessHoursEnabled: settings.businessHoursEnabled,
          businessHoursStart: settings.businessHoursStart,
          businessHoursEnd: settings.businessHoursEnd,
          autoReplyCooldownMin: settings.autoReplyCooldownMin,
        }
      : null,
  });
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const name = (body.name || "").trim();
    const replyText = (body.replyText || "").trim();
    if (!name) return NextResponse.json({ error: "Rule name is required" }, { status: 400 });
    if (!replyText) return NextResponse.json({ error: "Reply text is required" }, { status: 400 });

    const rule = await db.autoReplyRule.create({
      data: {
        name: name.slice(0, 80),
        channel: ["ALL", "WHATSAPP", "EMAIL"].includes(body.channel) ? body.channel : "ALL",
        matchType: ["CONTAINS_ANY", "CONTAINS_ALL", "REGEX"].includes(body.matchType) ? body.matchType : "CONTAINS_ANY",
        keywords: (body.keywords || "").slice(0, 500),
        replyText,
        mediaUrl: body.mediaUrl?.trim() || null,
        priority: Math.max(1, Math.min(999, Number(body.priority) || 10)),
        enabled: body.enabled !== false,
        aiEnhance: Boolean(body.aiEnhance),
      },
    });
    return NextResponse.json(rule, { status: 201 });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to create rule" }, { status: 500 });
  }
}
