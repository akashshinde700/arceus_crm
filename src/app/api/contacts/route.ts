import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActor, forbidden } from "@/lib/admin";

// Only what the UI shows about the owner - never the whole TeamMember row.
const include = { assignedTo: { select: { id: true, name: true, color: true, role: true } } };

const list = (v: string | null) =>
  (v || "")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x && x !== "ALL");

/**
 * GET /api/contacts - leads, filtered on the SERVER so search reaches every
 * lead (the list itself is capped; there are 15k+ leads in production).
 *
 *   search      name / email / phone / company / city / tags / machine
 *   status      one or comma list (NEW,CONTACTED,...)
 *   source      one or comma list
 *   tag         substring of tags
 *   assignedTo  member id
 *   eligible    WHATSAPP | EMAIL - only leads a bulk send may reach
 *               (has phone / email, not LOST, not do-not-contact)
 *   limit       rows to return (default 500, max 1000)
 *   summary=1   -> { total, byStatus } instead of rows (same filters)
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const search = sp.get("search")?.trim();
  const statuses = list(sp.get("status"));
  const sources = list(sp.get("source"));
  const assignedTo = sp.get("assignedTo");
  const tag = sp.get("tag")?.trim();
  const eligible = sp.get("eligible");

  const and: Record<string, unknown>[] = [];
  if (statuses.length) and.push({ status: { in: statuses } });
  if (sources.length) and.push({ source: { in: sources } });
  if (assignedTo && assignedTo !== "ALL") and.push({ assignedToId: assignedTo === "UNASSIGNED" ? null : assignedTo });
  if (tag) and.push({ tags: { contains: tag } });
  if (eligible === "WHATSAPP" || eligible === "EMAIL") {
    and.push({ doNotContact: false }, { status: { not: "LOST" } });
    if (eligible === "EMAIL") and.push({ email: { contains: "@" } });
    else and.push({ phone: { not: null } }, { NOT: { phone: "" } });
  }
  if (search) {
    and.push({
      OR: [
        { name: { contains: search } },
        { email: { contains: search } },
        { phone: { contains: search } },
        { company: { contains: search } },
        { city: { contains: search } },
        { tags: { contains: search } },
        { machineInterest: { contains: search } },
      ],
    });
  }
  const where = and.length ? { AND: and } : {};

  if (sp.get("summary") === "1") {
    const [total, groups] = await Promise.all([
      db.contact.count({ where }),
      db.contact.groupBy({ by: ["status"], where, _count: { _all: true } }),
    ]);
    const byStatus: Record<string, number> = {};
    for (const g of groups) byStatus[g.status] = g._count._all;
    return NextResponse.json({ total, byStatus });
  }

  const limit = Math.min(Math.max(Number(sp.get("limit")) || 500, 1), 1000);
  const contacts = await db.contact.findMany({
    where,
    include,
    orderBy: { updatedAt: "desc" },
    take: limit,
  });
  return NextResponse.json(contacts);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body.name?.trim()) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }
    // Non-admins cannot hand a new lead to someone else: it stays with them.
    const actor = await getActor(req);
    const assignedToId = actor.isAdmin ? body.assignedToId || null : actor.userId;
    const contact = await db.contact.create({
      data: {
        name: body.name.trim(),
        email: body.email || null,
        phone: body.phone || null,
        company: body.company || null,
        position: body.position || null,
        source: body.source || "MANUAL",
        status: body.status || "NEW",
        tags: body.tags || "",
        city: body.city || null,
        address: body.address || null,
        website: body.website || null,
        rating: Number(body.rating) || 3,
        score: Number(body.score) || 50,
        machineInterest: body.machineInterest?.trim() || null,
        notes: body.notes || null,
        assignedToId,
      },
      include,
    });
    await db.activity.create({
      data: {
        type: "CREATED",
        content: `Lead created - ${contact.name}`,
        contactId: contact.id,
        userId: body.userId || contact.assignedToId,
      },
    });
    return NextResponse.json(contact, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to create" }, { status: 500 });
  }
}
