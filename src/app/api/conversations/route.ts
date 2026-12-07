import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { inboxScope } from "@/lib/inbox-scope";

/**
 * GET /api/conversations
 *   ?status=OPEN|RESOLVED|ALL (default ALL)
 *   ?channel=WHATSAPP|EMAIL|ALL
 *   ?q=<search name/phone/message preview>
 *   ?meta=1 -> { unreadTotal, open } only (cheap poll for the nav badge)
 *   Callers only get their own conversations (lib/inbox-scope); admins all.
 *
 * POST /api/conversations - open (or find) a conversation for a contact
 *   body: { contactId, channel: "WHATSAPP" | "EMAIL", subject? }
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

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const contactId = (body.contactId || "").toString();
    const channel = body.channel === "EMAIL" ? "EMAIL" : "WHATSAPP";
    if (!contactId) return NextResponse.json({ error: "contactId is required" }, { status: 400 });

    const contact = await db.contact.findUnique({ where: { id: contactId } });
    if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 });

    const identifier = channel === "EMAIL" ? (contact.email || "").toLowerCase() : (contact.phone || "").replace(/\D/g, "");
    if (!identifier) {
      return NextResponse.json({ error: `Contact has no ${channel === "EMAIL" ? "email" : "phone number"} on record` }, { status: 400 });
    }

    const conversation = await db.conversation.upsert({
      where: { channel_identifier: { channel, identifier } },
      update: { status: "OPEN" },
      create: {
        channel,
        identifier,
        contactId: contact.id,
        subject: body.subject || null,
        lastMessagePreview: "",
      },
      include: {
        contact: { select: { id: true, name: true, company: true, phone: true, email: true, status: true, score: true } },
      },
    });
    return NextResponse.json(conversation, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to open conversation" }, { status: 500 });
  }
}
