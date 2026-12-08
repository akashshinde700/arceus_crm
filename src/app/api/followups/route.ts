import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { dayBounds, parseTzOffset } from "@/lib/day-range";
import { categoriesWhere, parseCategoryList } from "@/lib/lead-category";
import { getActor } from "@/lib/admin";
import { canScheduleOnLead, followUpActor, ownerScope, pickAssignee, pickDescription, pickTitle } from "@/lib/followup-guard";
import { pickPriority, pickType } from "@/lib/followup-plan";

const include = { contact: true, deal: true, assignedTo: true };

export async function GET(req: NextRequest) {
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to see follow-ups." }, { status: 403 });
  }
  const sp = req.nextUrl.searchParams;
  const bucket = sp.get("bucket"); // overdue | today | due | upcoming | completed
  const status = sp.get("status");
  const assignedTo = sp.get("assignedTo");
  const contactId = sp.get("contactId");
  const dealId = sp.get("dealId");

  const where: Record<string, unknown> = {};
  if (contactId) where.contactId = contactId;
  if (dealId) where.dealId = dealId;
  // members always get their own list; admins may filter freely (or see all)
  const scope = ownerScope(actor, assignedTo);
  if ("error" in scope) return scope.error;
  if (scope.assignedToId) where.assignedToId = scope.assignedToId;
  // lead type of the follow-up's lead (lib/lead-category), e.g. ?category=QUOTATION,FOLLOW_UP
  const typeWhere = categoriesWhere(parseCategoryList(sp.get("category")));
  if (typeWhere) where.contact = { is: typeWhere };

  // "today" in the user's time zone (the browser sends ?tz=), not the
  // server's UTC day - see lib/day-range.ts
  const { startOfToday, startOfTomorrow: endOfToday } = dayBounds(new Date(), parseTzOffset(sp.get("tz")));

  if (bucket === "overdue") {
    where.status = "PENDING";
    where.dueDate = { lt: startOfToday };
  } else if (bucket === "today") {
    where.status = "PENDING";
    where.dueDate = { gte: startOfToday, lt: endOfToday };
  } else if (bucket === "due") {
    // Overdue + today combined - the dashboard's simple view works from this
    // one list ("what needs me now"), bucketed in the UI by the same bounds.
    where.status = "PENDING";
    where.dueDate = { lt: endOfToday };
  } else if (bucket === "upcoming") {
    where.status = "PENDING";
    where.dueDate = { gte: endOfToday };
  } else if (bucket === "completed") {
    where.status = "COMPLETED";
  } else if (status && status !== "ALL") {
    where.status = status;
  }

  const followUps = await db.followUp.findMany({
    where,
    include,
    orderBy: { dueDate: bucket === "completed" ? "desc" : "asc" },
    take: 300,
  });
  return NextResponse.json(followUps);
}

export async function POST(req: NextRequest) {
  const actor = await followUpActor(req);
  if (actor instanceof NextResponse) return actor;
  try {
    const body = await req.json();
    const title = pickTitle(body.title);
    if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 });

    const dueDate = new Date(typeof body.dueDate === "string" || typeof body.dueDate === "number" ? body.dueDate : NaN);
    if (Number.isNaN(dueDate.getTime())) {
      return NextResponse.json({ error: "Pick a valid date and time" }, { status: 400 });
    }

    // only follow-ups on existing leads, and members only on their own
    let contactOwner: string | null | undefined;
    if (body.contactId) {
      const contact = await db.contact.findUnique({
        where: { id: String(body.contactId) },
        select: { assignedToId: true },
      });
      if (!contact) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
      if (!canScheduleOnLead(actor, contact)) {
        return NextResponse.json({ error: "You can only schedule follow-ups on your own leads." }, { status: 403 });
      }
      contactOwner = contact.assignedToId;
    }

    const assignee = pickAssignee(actor, body.assignedToId, contactOwner);
    if ("error" in assignee) return assignee.error;

    const type = pickType(body.type);
    const priority = pickPriority(body.priority);
    const followUp = await db.followUp.create({
      data: {
        title,
        description: pickDescription(body.description),
        type,
        dueDate,
        priority,
        contactId: body.contactId ? String(body.contactId) : null,
        dealId: body.dealId ? String(body.dealId) : null,
        assignedToId: assignee.assignedToId,
      },
      include,
    });
    await db.activity.create({
      data: {
        type,
        content: `Follow-up scheduled: ${followUp.title}`,
        contactId: followUp.contactId,
        dealId: followUp.dealId,
        userId: actor.userId ?? followUp.assignedToId,
      },
    });
    return NextResponse.json(followUp, { status: 201 });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to create" }, { status: 500 });
  }
}
