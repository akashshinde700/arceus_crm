import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActor } from "@/lib/admin";
import { LEAD_TEMPS, tempWhere, type LeadTemp } from "@/lib/lead-temp";
import { NO_CATEGORY, categoriesWhere, categoryUpdate, isLeadCategory, isStoredCategory, parseCategoryList } from "@/lib/lead-category";

const positiveInt = (v: string | null) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

// Only what the UI shows about the owner - never the whole TeamMember row.
const include = { assignedTo: { select: { id: true, name: true, color: true, role: true } } };

const list = (v: string | null) =>
  (v || "")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x && x !== "ALL");

/** Order of the "by type" sort: work Hot first, Not interested last. */
const TEMP_ORDER: LeadTemp[] = ["HOT", "WARM", "COLD", "CUSTOMER", "DEAD"];

/**
 * GET /api/contacts - leads, filtered and paginated on the SERVER so every
 * lead is reachable (15k+ leads in production).
 *
 *   search      name / email / phone / company / city / tags / machine
 *   status      one or comma list (NEW,CONTACTED,...)
 *   source      one or comma list
 *   tag         substring of tags
 *   assignedTo  member id | UNASSIGNED | me (the signed-in user)
 *   temp        HOT | WARM | COLD | CUSTOMER | DEAD (comma list ok) - see lib/lead-temp
 *   eligible    WHATSAPP | EMAIL - only leads a bulk send may reach
 *               (has phone / email, not LOST, not do-not-contact)
 *   category    lead type, one or comma list (FOLLOW_UP,QUOTATION,... or
 *               NONE for not set) - see lib/lead-category
 *   group       campaign group number among all leads (lib/lead-groups)
 *   ownerGroup  campaign group number among the owner's own leads
 *   sort        updated (default, newest first) | temp (Hot > Warm > Cold >
 *               Customer > Not interested; inside a type: score, then newest)
 *   offset      rows to skip (pagination)
 *   limit       rows to return (default 500, max 1000)
 *   summary=1   -> { total, byStatus, byTemp, byOwner, byCategory } instead of rows.
 *               total   = all filters applied (use it for page count)
 *               byStatus ignores the status filter, byTemp the temp filter,
 *               byOwner (member id | UNASSIGNED -> count) the owner filter,
 *               byCategory (type | NONE -> count) the type filter,
 *               so each filter keeps showing its own counts.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const search = sp.get("search")?.trim();
  const statuses = list(sp.get("status"));
  const sources = list(sp.get("source"));
  let assignedTo = sp.get("assignedTo");
  if (assignedTo === "me") assignedTo = (await getActor(req)).userId ?? "UNASSIGNED";
  const temps = list(sp.get("temp")).filter((t): t is LeadTemp => (LEAD_TEMPS as string[]).includes(t));
  const tag = sp.get("tag")?.trim();
  const eligible = sp.get("eligible");
  const categories = parseCategoryList(sp.get("category"));
  const groupNo = positiveInt(sp.get("group"));
  const ownerGroupNo = positiveInt(sp.get("ownerGroup"));

  // base = every filter except status, temperature, lead type and owner
  const base: Record<string, unknown>[] = [];
  if (sources.length) base.push({ source: { in: sources } });
  if (tag) base.push({ tags: { contains: tag } });
  if (groupNo) base.push({ groupNo });
  if (ownerGroupNo) base.push({ ownerGroupNo });
  if (eligible === "WHATSAPP" || eligible === "EMAIL") {
    base.push({ doNotContact: false }, { status: { not: "LOST" } });
    if (eligible === "EMAIL") base.push({ email: { contains: "@" } });
    else base.push({ phone: { not: null } }, { NOT: { phone: "" } });
  }
  if (search) {
    base.push({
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
  // owner kept apart so per-person counts can ignore the owner filter
  const ownerC =
    assignedTo && assignedTo !== "ALL" ? [{ assignedToId: assignedTo === "UNASSIGNED" ? null : assignedTo }] : [];
  const statusC = statuses.length ? [{ status: { in: statuses } }] : [];
  const tempC = temps.length ? [{ OR: temps.map(tempWhere) }] : [];
  const catWhere = categoriesWhere(categories);
  const catC = catWhere ? [catWhere] : [];
  const all = [...base, ...ownerC, ...statusC, ...tempC, ...catC];
  const where = all.length ? { AND: all } : {};

  if (sp.get("summary") === "1") {
    const notCat = [...base, ...ownerC, ...statusC, ...tempC];
    const [total, groups, tempCounts, owners, typed, lost] = await Promise.all([
      db.contact.count({ where }),
      db.contact.groupBy({ by: ["status"], where: { AND: [...base, ...ownerC, ...tempC, ...catC] }, _count: { _all: true } }),
      Promise.all(
        LEAD_TEMPS.map((t) => db.contact.count({ where: { AND: [...base, ...ownerC, ...statusC, ...catC, tempWhere(t)] } }))
      ),
      db.contact.groupBy({ by: ["assignedToId"], where: { AND: [...base, ...statusC, ...tempC, ...catC] }, _count: { _all: true } }),
      db.contact.groupBy({ by: ["category"], where: { AND: [...notCat, { status: { not: "LOST" } }] }, _count: { _all: true } }),
      db.contact.count({ where: { AND: [...notCat, { status: "LOST" }] } }),
    ]);
    // per person (key "UNASSIGNED" for leads without an owner)
    const byOwner: Record<string, number> = {};
    for (const o of owners) byOwner[o.assignedToId ?? "UNASSIGNED"] = o._count._all;
    const byStatus: Record<string, number> = {};
    for (const g of groups) byStatus[g.status] = g._count._all;
    const byTemp: Record<string, number> = {};
    LEAD_TEMPS.forEach((t, i) => (byTemp[t] = tempCounts[i]));
    // per lead type (key "NONE" for leads without one); ignores the type filter
    const byCategory: Record<string, number> = { LOST: lost };
    for (const g of typed) {
      const key = isStoredCategory(g.category) ? g.category : NO_CATEGORY;
      byCategory[key] = (byCategory[key] ?? 0) + g._count._all;
    }
    return NextResponse.json({ total, byStatus, byTemp, byOwner, byCategory });
  }

  const limit = Math.min(Math.max(Number(sp.get("limit")) || 500, 1), 1000);
  const offset = Math.max(Number(sp.get("offset")) || 0, 0);

  if (sp.get("sort") !== "temp") {
    const contacts = await db.contact.findMany({
      where,
      include,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      skip: offset,
      take: limit,
    });
    return NextResponse.json(contacts);
  }

  // By type: walk the type buckets in order, paging across their boundaries.
  const out: unknown[] = [];
  let skip = offset;
  for (const t of TEMP_ORDER) {
    if (out.length >= limit) break;
    if (temps.length && !temps.includes(t)) continue;
    const w = { AND: [...all, tempWhere(t)] };
    const n = await db.contact.count({ where: w });
    if (skip >= n) {
      skip -= n;
      continue;
    }
    const rows = await db.contact.findMany({
      where: w,
      include,
      orderBy: [{ score: "desc" }, { updatedAt: "desc" }, { id: "asc" }],
      skip,
      take: limit - out.length,
    });
    out.push(...rows);
    skip = 0;
  }
  return NextResponse.json(out);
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
    const status = body.status || "NEW";
    // lead type picked in the form; without one the upkeep job guesses it
    const typed = isLeadCategory(body.category) ? categoryUpdate(body.category, status) : {};
    const contact = await db.contact.create({
      data: {
        name: body.name.trim(),
        email: body.email || null,
        phone: body.phone || null,
        company: body.company || null,
        position: body.position || null,
        source: body.source || "MANUAL",
        status,
        tags: body.tags || "",
        city: body.city || null,
        address: body.address || null,
        website: body.website || null,
        rating: Number(body.rating) || 3,
        score: Number(body.score) || 50,
        machineInterest: body.machineInterest?.trim() || null,
        notes: body.notes || null,
        assignedToId,
        ...typed,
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
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to create" }, { status: 500 });
  }
}
