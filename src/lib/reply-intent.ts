import { db } from "@/lib/db";
import { aiChat, type AiMessage, extractJson } from "@/lib/ai-router";

/**
 * REPLY INTENT AUTOPILOT - the pipeline that moves itself.
 *
 * Every inbound WhatsApp / Email message is classified by AI into an intent.
 * Based on the intent the CRM acts AUTOMATICALLY - no human needed:
 *
 *   NOT_INTERESTED   -> lead goes LOST (cool-down starts), pending follow-ups
 *                       are cancelled, owner gets ONE notification.
 *   WRONG_NUMBER     -> lead is flagged Do-Not-Contact + LOST forever.
 *   OUT_OF_OFFICE    -> nothing destructive; the reply cooldown handles it.
 *   INTERESTED / PRICE_QUERY / MEETING_REQUEST
 *                    -> lead moves to QUALIFIED, score +10, and (if enabled)
 *                       a Deal is auto-created in the pipeline + owner alert.
 *   OTHER            -> recorded only, default auto-reply flow continues.
 *
 * Every action lands in the Activity timeline so the occasional review shows
 * exactly why the autopilot did what it did.
 */

export type ReplyIntent =
  | "INTERESTED"
  | "PRICE_QUERY"
  | "MEETING_REQUEST"
  | "NOT_INTERESTED"
  | "WRONG_NUMBER"
  | "OUT_OF_OFFICE"
  | "OTHER";

export const BUYING_INTENTS: ReplyIntent[] = ["INTERESTED", "PRICE_QUERY", "MEETING_REQUEST"];

const INTENT_SYSTEM = `You classify replies from Indian B2B sales leads. Return ONLY valid JSON, no commentary.
Intents:
- INTERESTED: wants to proceed / asks to talk / shares a requirement (product, pack size, output) / says "yes send details".
- PRICE_QUERY: asks for price, quotation, rate list, discount, delivery time.
- MEETING_REQUEST: asks for a visit, call at a specific time, or a demo.
- NOT_INTERESTED: clearly declines, says stop, "no need", "already purchased", "do not message".
- WRONG_NUMBER: says you have the wrong person/number, unknown number, complains about unsolicited spam.
- OUT_OF_OFFICE: auto-away message, travelling, will respond later (not a decision).
- OTHER: anything unclear, greeting only, or a normal question that is not buying intent.
Judge Hinglish / Hindi / English alike. Short one-word answers like "ok" or "thik hai" are OTHER.`;

interface IntentResult {
  intent: ReplyIntent;
  reason: string;
}

/* ---------------- classification (never throws) ---------------- */

const globalIntent = globalThis as unknown as { __intentRunning?: Set<string> };

export async function classifyReplyIntent(
  contactId: string,
  incomingBody: string,
  threadContext?: { name: string; company: string | null; machineInterest: string | null; recentThread: string }
): Promise<IntentResult | null> {
  const body = (incomingBody || "").trim();
  if (body.length < 2) return null;

  // one classification per contact at a time (webhook retries / double ticks)
  const running = globalIntent.__intentRunning ?? new Set<string>();
  globalIntent.__intentRunning = running;
  if (running.has(contactId)) return null;
  running.add(contactId);

  try {
    const messages: AiMessage[] = [
      { role: "system", content: INTENT_SYSTEM },
      {
        role: "user",
        content: `Classify this reply.
Lead: ${threadContext?.name || "unknown"}${threadContext?.company ? ` (${threadContext.company})` : ""}${threadContext?.machineInterest ? ` - interested in: ${threadContext.machineInterest}` : ""}
${threadContext?.recentThread ? `Recent thread:\n${threadContext.recentThread}\n` : ""}
New reply: "${body.slice(0, 800)}"

Respond with JSON only: {"intent": string, "reason": "max 12 words"}`,
      },
    ];

    for (let attempt = 0; attempt < 2; attempt++) {
      const routed = await aiChat(messages, { temperature: 0.1, maxTokens: 200 });
      if (routed.ok) {
        const parsed = extractJson<{ intent?: string; reason?: string }>(routed.content);
        if (parsed?.intent) {
          const intent = normalizeIntent(parsed.intent);
          return { intent, reason: (parsed.reason || "").slice(0, 160) };
        }
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    running.delete(contactId);
  }
}

function normalizeIntent(raw: string): ReplyIntent {
  const up = String(raw || "").toUpperCase().replace(/[^A-Z_]/g, "");
  const valid: ReplyIntent[] = [
    "INTERESTED", "PRICE_QUERY", "MEETING_REQUEST", "NOT_INTERESTED", "WRONG_NUMBER", "OUT_OF_OFFICE", "OTHER",
  ];
  return valid.includes(up as ReplyIntent) ? (up as ReplyIntent) : "OTHER";
}

/* ---------------- auto-actions (never throws) ---------------- */

export interface IntentActionOutcome {
  intent: ReplyIntent;
  acted: boolean;
  dealCreated: boolean;
  summary: string;
}

export async function applyReplyIntent(
  contactId: string,
  result: IntentResult,
  opts?: { autoDealEnabled?: boolean }
): Promise<IntentActionOutcome> {
  const outcome: IntentActionOutcome = { intent: result.intent, acted: false, dealCreated: false, summary: "" };
  try {
    const contact = await db.contact.findUnique({
      where: { id: contactId },
      select: { id: true, name: true, company: true, status: true, doNotContact: true, machineInterest: true, assignedToId: true },
    });
    if (!contact) return outcome;

    // sensible assignee: the contact's owner, else the first active ADMIN
    const assignee =
      contact.assignedToId ||
      (await db.teamMember.findFirst({ where: { active: true, role: "ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true } }))?.id ||
      null;

    if (result.intent === "NOT_INTERESTED") {
      if (contact.status === "CUSTOMER") {
        outcome.summary = "Customer said not interested - left untouched (active customer).";
        return outcome;
      }
      const now = new Date();
      await db.contact.update({
        where: { id: contactId },
        data: { status: "LOST", notInterestedAt: now, cooldownNotified: false, score: Math.max(1, 40) },
      });
      // cancel open follow-ups - nothing pending on a declined lead
      const open = await db.followUp.findMany({ where: { contactId, status: "PENDING" }, select: { id: true } });
      if (open.length) {
        await db.followUp.updateMany({ where: { id: { in: open.map((f) => f.id) } }, data: { status: "CANCELLED", completedAt: now } });
      }
      await db.activity.create({
        data: {
          type: "STATUS_CHANGE",
          content: `Autopilot marked Not-Interested from their reply (${result.reason || "AI classified"}). ${open.length} follow-up(s) cancelled. Cool-down started - the lead resurfaces for re-approach automatically.`,
          contactId,
        },
      });
      await db.notification.create({
        data: {
          type: "SYSTEM",
          title: `Autopilot: ${contact.name} said not interested`,
          body: "Lead moved to Not-Interested, follow-ups cancelled and the re-approach cool-down started. Nothing needed from you unless you disagree.",
        },
      });
      outcome.acted = true;
      outcome.summary = "LOST + cool-down started, follow-ups cancelled.";
      return outcome;
    }

    if (result.intent === "WRONG_NUMBER") {
      if (contact.doNotContact) {
        outcome.summary = "Already do-not-contact.";
        return outcome;
      }
      await db.contact.update({
        where: { id: contactId },
        data: { doNotContact: true, status: contact.status === "CUSTOMER" ? contact.status : "LOST" },
      });
      await db.activity.create({
        data: {
          type: "STATUS_CHANGE",
          content: `Autopilot flagged Do-Not-Contact - the reply says this is a wrong number / unsolicited spam (${result.reason || "AI classified"}).`,
          contactId,
        },
      });
      await db.notification.create({
        data: {
          type: "SYSTEM",
          title: `Autopilot: wrong number - ${contact.name}`,
          body: "Lead was flagged Do-Not-Contact and excluded from all sending. Verify the number if you believe this is a mistake.",
        },
      });
      outcome.acted = true;
      outcome.summary = "Do-Not-Contact flagged.";
      return outcome;
    }

    if (BUYING_INTENTS.includes(result.intent)) {
      const newStatus =
        contact.status === "NEW" || contact.status === "CONTACTED" ? "QUALIFIED" : contact.status;
      await db.contact.update({
        where: { id: contactId },
        data: { status: newStatus, score: { increment: 10 } },
      });
      await db.activity.create({
        data: {
          type: "NOTE",
          content: `Autopilot detected buying intent (${result.intent.toLowerCase()}) from the reply: ${result.reason || "AI classified"}. Lead moved to ${newStatus}, score +10.`,
          contactId,
        },
      });

      // auto-create the pipeline Deal so the opportunity is never lost
      if (opts?.autoDealEnabled !== false && contact.status !== "CUSTOMER") {
        const openDeal = await db.deal.findFirst({
          where: { contactId, stage: { notIn: ["WON", "LOST"] } },
          select: { id: true },
        });
        if (!openDeal) {
          const title = `${contact.company || contact.name}${contact.machineInterest ? ` - ${contact.machineInterest}` : " - machinery enquiry"}`;
          await db.deal.create({
            data: {
              title: title.slice(0, 140),
              stage: "NEW_ENQUIRY",
              probability: 30,
              contactId,
              assignedToId: assignee,
              notes: `Auto-created by the reply-intent engine from the inbound reply (${result.intent}, ${result.reason || "AI classified"}).`,
            },
          });
          await db.activity.create({
            data: { type: "NOTE", content: `Pipeline deal auto-created from the buying-intent reply - ${title}`, contactId },
          });
          outcome.dealCreated = true;
        }
      }

      await db.notification.create({
        data: {
          type: "REPLY_DETECTED",
          title: `Hot reply: ${contact.name} (${result.intent.replace("_", " ").toLowerCase()})`,
          body: [
            result.reason,
            outcome.dealCreated ? "A pipeline deal was auto-created." : null,
            "Open Inbox to continue while the intent is hot.",
          ]
            .filter(Boolean)
            .join(" - "),
        },
      });
      outcome.acted = true;
      outcome.summary = `QUALIFIED + score +10${outcome.dealCreated ? " + deal auto-created" : ""}.`;
      return outcome;
    }

    // OUT_OF_OFFICE / OTHER - nothing destructive
    outcome.summary =
      result.intent === "OUT_OF_OFFICE"
        ? "Out-of-office reply - noted, no action."
        : "Unclear reply - default auto-reply flow handled it.";
    return outcome;
  } catch (e) {
    console.error("[reply-intent] apply failed:", e);
    return outcome;
  }
}
