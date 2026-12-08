import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { dayBounds, parseTzOffset } from "@/lib/day-range";
import { categoriesWhere, parseCategoryList } from "@/lib/lead-category";

const include = { contact: true, deal: true, assignedTo: true };

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const bucket = sp.get("bucket"); // overdue | today | due | upcoming | completed
  const status = sp.get("status");
  const assignedTo = sp.get("assignedTo");
  const contactId = sp.get("contactId");
  const dealId = sp.get("dealId");

  const where: Record<string, unknown> = {};
  if (contactId) where.contactId = contactId;
  if (dealId) where.dealId = dealId;
  if (assignedTo && assignedTo !== "ALL") where.assignedToId = assignedTo;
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
  try {
    const body = await req.json();
    if (!body.title?.trim()) return NextResponse.json({ error: "Title is required" }, { status: 400 });
    if (!body.dueDate) return NextResponse.json({ error: "Due date is required" }, { status: 400 });

    const followUp = await db.followUp.create({
      data: {
        title: body.title.trim(),
        description: body.description || null,
        type: body.type || "TASK",
        dueDate: new Date(body.dueDate),
        priority: body.priority || "MEDIUM",
        contactId: body.contactId || null,
        dealId: body.dealId || null,
        assignedToId: body.assignedToId || null,
      },
      include,
    });
    await db.activity.create({
      data: {
        type: body.type || "TASK",
        content: `Follow-up scheduled: ${followUp.title}`,
        contactId: followUp.contactId,
        dealId: followUp.dealId,
        userId: body.userId || followUp.assignedToId,
      },
    });
    return NextResponse.json(followUp, { status: 201 });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to create" }, { status: 500 });
  }
}
