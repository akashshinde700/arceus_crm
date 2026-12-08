import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActor } from "@/lib/admin";
import { ruleMatches } from "@/lib/auto-reply";

/**
 * Live rule tester for the Inbox auto-reply console.
 *
 * POST { body: string, channel?: "WHATSAPP" | "EMAIL" | "ALL" }
 *
 * Evaluates the exact same enabled-rule set (channel filter + priority order)
 * the auto-reply engine uses, and reports which rule would fire plus a reply
 * preview. Nothing is sent and nothing is persisted - pure evaluation.
 */
export async function POST(req: NextRequest) {
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to test rules." }, { status: 403 });
  }
  const payload = (await req.json().catch(() => null)) as { body?: string; channel?: string } | null;
  const text = payload?.body?.trim();
  if (!text) {
    return NextResponse.json({ error: "body is required" }, { status: 400 });
  }
  const channel = ["ALL", "WHATSAPP", "EMAIL"].includes(payload?.channel || "") ? payload!.channel! : "ALL";

  const [rules, settings] = await Promise.all([
    db.autoReplyRule.findMany({
      where: { enabled: true, OR: [{ channel: "ALL" }, { channel }] },
      orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
    }),
    db.settings.findUnique({ where: { id: "default" } }),
  ]);

  const matched = rules.find((r) => ruleMatches(r, text));

  // When no rule matches, the engine falls back to the away message outside
  // business hours (IST-based, like the engine) or the greeting otherwise.
  const istHour = Math.floor(((Date.now() / 3_600_000) + 5.5) % 24);
  const start = settings?.businessHoursStart ?? 9;
  const end = settings?.businessHoursEnd ?? 18;
  const outsideHours = Boolean(settings?.businessHoursEnabled) && (istHour < start || istHour >= end);
  const fallback = matched
    ? null
    : (outsideHours ? settings?.autoReplyAwayBody : settings?.autoReplyGreeting) || null;

  return NextResponse.json({
    matched: Boolean(matched),
    rule: matched
      ? { id: matched.id, name: matched.name, priority: matched.priority, aiEnhance: Boolean(matched.aiEnhance) }
      : null,
    replyPreview: matched ? matched.replyText.slice(0, 400) : null,
    fallback,
  });
}
