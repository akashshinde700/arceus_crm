import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { inboxScope, canSeeConversation } from "@/lib/inbox-scope";
import { getActor } from "@/lib/admin";
import { normalizePhone } from "@/lib/evolution";
import { isMuted } from "@/lib/lead-temp";

/**
 * GET /api/conversations
 *   ?status=OPEN|RESOLVED|ALL (default ALL)
 *   ?channel=WHATSAPP|EMAIL|ALL
 *   ?q=<search name/phone/message preview>
 *   ?meta=1 -> { unreadTotal, open } only (cheap poll for the nav badge)
 *   Callers only get their own conversations (lib/inbox-scope); admins all.
 *
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const status = sp.get("status") || "ALL";
  const channel = sp.get("channel") || "ALL";
  const q = (sp.get("q") || "").trim();
  const scope = await inboxScope(req);
  const scoped = (w: Record<string, unknown>) => (scope ? { AND: [w, scope] } : w);

  if (sp.get("meta") === "1") {
    const [unreadAgg, open] = await Promise.all([
      db.conversation.aggregate({ _sum: { unread: true }, where: scoped({ status: "OPEN" }) }),
      db.conversation.count({ where: scoped({ status: "OPEN" }) }),
    ]);
    return NextResponse.json({ unreadTotal: unreadAgg._sum.unread || 0, open });
  }

  const where: Record<string, unknown> = {};
  if (status === "OPEN" || status === "RESOLVED" || status === "ARCHIVED") where.status = status;
  if (channel === "WHATSAPP" || channel === "EMAIL") where.channel = channel;
  if (q) {
    where.OR = [
      { identifier: { contains: q } },
      { lastMessagePreview: { contains: q } },
      { contact: { is: { name: { contains: q } } } },
      { contact: { is: { company: { contains: q } } } },
    ];
  }

  const conversations = await db.conversation.findMany({
    where: scoped(where),
    orderBy: { lastMessageAt: "desc" },
    take: 100,
    include: {
      contact: {
        select: { id: true, name: true, company: true, phone: true, email: true, status: true, score: true, assignedToId: true },
      },
      assignedTo: { select: { id: true, name: true, color: true } },
    },
  });

  const unreadAgg = await db.conversation.aggregate({ _sum: { unread: true }, where: scoped({ status: "OPEN" }) });

  return NextResponse.json({
    conversations,
    unreadTotal: unreadAgg._sum.unread || 0,
  });
}

/**
 * POST /api/conversations - open (or find) a chat.
 *   { contactId, channel }          chat with an existing lead
 *   { phone, channel: "WHATSAPP" }  chat with ANY number, lead or not. If the
 *                                   number matches a lead it is linked; when
 *                                   the person replies the inbound flow links
 *                                   or creates the lead as usual.
 * The chat is given to the person who opened it (if nobody owns it yet) so it
 * shows in their inbox. Not-interested leads cannot be opened on WhatsApp.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const contactId = (body.contactId || "").toString();
    const rawPhone = (body.phone || "").toString().trim();
    const channel = body.channel === "EMAIL" ? "EMAIL" : "WHATSAPP";
    const actor = await getActor(req);

    let identifier = "";
    let linkedContactId: string | null = null;

    if (contactId) {
      const contact = await db.contact.findUnique({ where: { id: contactId } });
      if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 });
      if (channel === "WHATSAPP" && isMuted(contact)) {
        return NextResponse.json({ error: `${contact.name} is marked Not interested - WhatsApp is blocked` }, { status: 409 });
      }
      // same format the inbound webhook uses, so replies land in this thread
      identifier = channel === "EMAIL" ? (contact.email || "").toLowerCase().trim() : normalizePhone(contact.phone || "");
      if (!identifier) {
        return NextResponse.json({ error: `Contact has no ${channel === "EMAIL" ? "email" : "phone number"} on record` }, { status: 400 });
      }
      linkedContactId = contact.id;
    } else if (rawPhone) {
      if (channel !== "WHATSAPP") return NextResponse.json({ error: "A direct number works for WhatsApp only" }, { status: 400 });
      identifier = normalizePhone(rawPhone);
      if (identifier.length < 10 || identifier.length > 15) {
        return NextResponse.json(
          { error: "Enter a valid WhatsApp number (10 digits for India, or with country code)" },
          { status: 400 }
        );
      }
      // already a lead? link it (and respect Not interested)
      const match = await db.contact.findFirst({
        where: { phone: { contains: identifier.slice(-10) } },
        select: { id: true, name: true, status: true, doNotContact: true },
        orderBy: { updatedAt: "desc" },
      });
      if (match && isMuted(match)) {
        return NextResponse.json({ error: `${match.name} is marked Not interested - WhatsApp is blocked` }, { status: 409 });
      }
      linkedContactId = match?.id ?? null;
    } else {
      return NextResponse.json({ error: "Pick a lead or enter a phone number" }, { status: 400 });
    }

    const include = {
      contact: { select: { id: true, name: true, company: true, phone: true, email: true, status: true, score: true } },
    };
    const existing = await db.conversation.findUnique({ where: { channel_identifier: { channel, identifier } } });
    if (existing) {
      // someone else's chat: say so instead of opening a thread the caller cannot see
      if (!(await canSeeConversation(req, existing.id))) {
        const owner = existing.assignedToId
          ? await db.teamMember.findUnique({ where: { id: existing.assignedToId }, select: { name: true } })
          : null;
        return NextResponse.json(
          { error: `This number's chat is handled by ${owner?.name ?? "another teammate"} - ask an admin to reassign it` },
          { status: 409 }
        );
      }
      const conversation = await db.conversation.update({
        where: { id: existing.id },
        data: {
          status: "OPEN",
          ...(!existing.contactId && linkedContactId ? { contactId: linkedContactId } : {}),
          ...(!existing.assignedToId && actor.userId ? { assignedToId: actor.userId } : {}),
        },
        include,
      });
      return NextResponse.json(conversation, { status: 200 });
    }

    const conversation = await db.conversation.create({
      data: {
        channel,
        identifier,
        contactId: linkedContactId,
        assignedToId: actor.userId,
        subject: body.subject || null,
        lastMessagePreview: "",
      },
      include,
    });
    return NextResponse.json(conversation, { status: 201 });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to open conversation" }, { status: 500 });
  }
}
