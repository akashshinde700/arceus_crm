import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { kickCampaign, fillVars } from "@/lib/campaign-queue";
import { getActor } from "@/lib/admin";
import { isMuted } from "@/lib/lead-temp";
import { CRM_TIME_ZONE } from "@/lib/day-range";
import { CATEGORY_LABEL, NO_CATEGORY, categoriesWhere, parseCategoryList } from "@/lib/lead-category";
import { GROUP_SIZE, eligibleWhere, groupWhere, resolveScope, runLeadUpkeep, scopeWhere } from "@/lib/lead-groups";
import { campaignAhead, campaignSender } from "@/lib/campaign-sender";

/** Max recipients per campaign - keep in sync with MAX_RECIPIENTS in components/crm/AudiencePicker. */
const MAX_RECIPIENTS = 500;

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const limit = Math.min(Number(sp.get("limit")) || 30, 100);
  // each person sees the campaigns they started; admins see every campaign
  const actor = await getActor(req);
  const campaigns = await db.campaign.findMany({
    where: actor.isAdmin ? {} : { createdById: actor.userId ?? "__none__" },
    orderBy: { createdAt: "desc" },
    take: limit,
    include: {
      createdBy: { select: { id: true, name: true, color: true } },
      messages: {
        select: { id: true, status: true, toName: true, to: true, error: true, sentAt: true, contactId: true },
        orderBy: { createdAt: "asc" },
        take: 500,
      },
    },
  });
  // a running WhatsApp campaign may be queued behind another one on the same number
  const waiting = new Map<string, { id: string; name: string }>();
  await Promise.all(
    campaigns
      .filter((c) => c.status === "RUNNING" && c.channel === "WHATSAPP" && !c.system)
      .map(async (c) => {
        const ahead = await campaignAhead(c);
        if (ahead) waiting.set(c.id, { id: ahead.id, name: ahead.name });
      })
  );
  return NextResponse.json(campaigns.map((c) => ({ ...c, waitingFor: waiting.get(c.id) ?? null })));
}

interface CreateCampaignBody {
  name?: string;
  channel: "EMAIL" | "WHATSAPP";
  subject?: string;
  body: string;
  mediaUrl?: string;
  attachments?: { url: string; filename?: string }[];
  audience: {
    statuses?: string[];
    sources?: string[];
    tag?: string;
    contactIds?: string[];
    includeLost?: boolean;
    /** whose leads (admins): ALL | me | UNASSIGNED | member id - callers always get their own */
    scope?: string;
    /** campaign group of 400 within the scope (lib/lead-groups) */
    groupNo?: number;
    /** lead types (lib/lead-category), e.g. ["FOLLOW_UP","QUOTATION"] */
    categories?: string[];
  };
}

/**
 * Create + start a bulk outreach campaign.
 * Audience = explicit contactIds OR filters (scope / group / lead types /
 * statuses / sources / tag). Recipients flagged Not-Interested / LOST /
 * Do-Not-Contact are excluded at snapshot time and again at send time by the
 * queue. The campaign remembers its group, a readable audience label and who
 * started it (shown in the history and on the groups list).
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as CreateCampaignBody;
    const channel = body.channel === "WHATSAPP" ? "WHATSAPP" : "EMAIL";
    if (!body.body?.trim()) {
      return NextResponse.json({ error: "Message body is required" }, { status: 400 });
    }
    if (channel === "EMAIL" && !body.subject?.trim()) {
      return NextResponse.json({ error: "Email subject is required" }, { status: 400 });
    }

    // Callers (non-admins) may only message leads assigned to them.
    const actor = await getActor(req);
    const ownerScope: Record<string, unknown> = actor.isAdmin ? {} : { assignedToId: actor.userId ?? "__none__" };
    const handPicked = Boolean(body.audience?.contactIds?.length);

    // WhatsApp goes out from the starter's own number (lib/campaign-sender)
    let senderInstance: string | null = null;
    let senderLabel = "";
    if (channel === "WHATSAPP") {
      const sender = await campaignSender(actor);
      if (!sender.ok) return NextResponse.json({ error: sender.error }, { status: sender.status });
      senderInstance = sender.instance;
      senderLabel = sender.label;
    }

    // whose leads + which group (filter mode only; hand-picked leads are just those)
    const resolved = await resolveScope(actor, handPicked ? "ALL" : body.audience?.scope);
    if ("error" in resolved) return NextResponse.json({ error: resolved.error }, { status: resolved.status });
    const scope = handPicked ? null : resolved;
    const groupNo = !handPicked && Number.isInteger(body.audience?.groupNo) && Number(body.audience?.groupNo) > 0 ? Number(body.audience?.groupNo) : null;
    const categories = handPicked ? [] : parseCategoryList((body.audience?.categories || []).join(","));
    if (groupNo) await runLeadUpkeep().catch((e) => console.error("[campaigns] lead upkeep failed:", e));

    // Build recipient list
    let candidates;
    if (handPicked) {
      candidates = await db.contact.findMany({ where: { id: { in: body.audience.contactIds }, ...ownerScope } });
    } else {
      const where: Record<string, unknown> = { ...ownerScope };
      const statuses = (body.audience?.statuses || []).filter(Boolean);
      const sources = (body.audience?.sources || []).filter(Boolean);
      if (statuses.length) where.status = { in: statuses };
      if (sources.length) where.source = { in: sources };
      if (body.audience?.tag) where.tags = { contains: body.audience.tag };
      if (!statuses.length && !body.audience?.includeLost) {
        where.status = { not: "LOST" }; // default: never bulk-blast Not-Interested leads
      }
      const and: Record<string, unknown>[] = [where, eligibleWhere(channel), scopeWhere(scope!.scope)];
      if (groupNo) and.push(groupWhere(scope!.scope, groupNo));
      const typeWhere = categoriesWhere(categories);
      if (typeWhere) and.push(typeWhere);
      // count first: "All leads" is 15k+ rows - never load them all just to refuse
      const reachable = await db.contact.count({ where: { AND: and } });
      if (reachable > MAX_RECIPIENTS) {
        return NextResponse.json(
          {
            error: `${reachable} leads match - max ${MAX_RECIPIENTS} per campaign (protects your WhatsApp number). Pick a group of ${GROUP_SIZE} or narrow the filters.`,
            matching: reachable,
          },
          { status: 400 }
        );
      }
      candidates = await db.contact.findMany({ where: { AND: and } });
    }

    // Final suppression + channel-validity filter
    const recipients = candidates.filter((c) => {
      if (isMuted(c)) return false; // Not interested / do-not-contact: never
      if (channel === "EMAIL") return Boolean(c.email?.includes("@"));
      return Boolean(c.phone);
    });

    if (recipients.length === 0) {
      return NextResponse.json(
        {
          error:
            channel === "EMAIL"
              ? `No eligible recipients with an email address (Not-Interested leads are always excluded${actor.isAdmin ? "" : "; only your own leads can be messaged"})`
              : `No eligible recipients with a phone number (Not-Interested leads are always excluded${actor.isAdmin ? "" : "; only your own leads can be messaged"})`,
        },
        { status: 400 }
      );
    }
    if (recipients.length > MAX_RECIPIENTS) {
      return NextResponse.json({ error: `Max ${MAX_RECIPIENTS} recipients per campaign` }, { status: 400 });
    }

    // readable audience for the history, e.g. "Group 5 · All leads · Follow up"
    const statuses = (body.audience?.statuses || []).filter(Boolean);
    const parts = handPicked
      ? [`${recipients.length} hand-picked lead${recipients.length === 1 ? "" : "s"}`]
      : [
          groupNo ? `Group ${groupNo}` : null,
          scope!.label,
          categories.length ? categories.map((c) => (c === NO_CATEGORY ? "Type not set" : CATEGORY_LABEL[c])).join(", ") : null,
          statuses.length && statuses.length < 4 ? `Status: ${statuses.map((s) => s.charAt(0) + s.slice(1).toLowerCase()).join(", ")}` : null,
          body.audience?.sources?.length ? `Source: ${body.audience.sources.join(", ")}` : null,
          body.audience?.tag ? `Tag: ${body.audience.tag}` : null,
        ];
    const audienceLabel = parts.filter(Boolean).join(" · ").slice(0, 190);

    const campaign = await db.campaign.create({
      data: {
        name: body.name?.trim() || `Bulk ${channel === "EMAIL" ? "Email" : "WhatsApp"} - ${new Date().toLocaleString("en-IN", { timeZone: CRM_TIME_ZONE })}`,
        channel,
        status: "RUNNING",
        groupNo,
        groupScope: scope?.scope ?? null,
        audienceLabel,
        createdById: actor.userId ?? null,
        waInstance: senderInstance,
        subject: channel === "EMAIL" ? body.subject!.trim() : null,
        body: body.body.trim(),
        mediaUrl: body.mediaUrl?.trim() || null,
        attachments:
          channel === "EMAIL" && Array.isArray(body.attachments) && body.attachments.length
            ? JSON.stringify(body.attachments.filter((a) => a?.url).slice(0, 8))
            : null,
        total: recipients.length,
        messages: {
          create: recipients.map((c) => ({
            contactId: c.id,
            to: channel === "EMAIL" ? (c.email as string) : (c.phone as string),
            toName: c.name,
          })),
        },
      },
      include: { messages: true },
    });

    // one campaign per number at a time: this one may have to wait its turn
    const ahead = channel === "WHATSAPP" ? await campaignAhead(campaign) : null;
    kickCampaign(campaign.id);

    return NextResponse.json(
      {
        ...campaign,
        preview: fillVars(body.body, recipients[0]),
        sender: senderLabel || null,
        waitingFor: ahead ? { id: ahead.id, name: ahead.name } : null,
        note: ahead
          ? `Campaign queued: ${recipients.length} recipients. ${senderLabel} is still sending "${ahead.name}" - this one starts by itself when that finishes.`
          : `Campaign started. ${recipients.length} recipients. ${
              channel === "WHATSAPP"
                ? `Sending from ${senderLabel} with a random 12-120s human-like delay between each send (anti-block).`
                : "Emails go out with a random 3-10s delay between each send."
            }`,
      },
      { status: 201 }
    );
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to create campaign" }, { status: 500 });
  }
}
