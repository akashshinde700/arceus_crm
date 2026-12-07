import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActor } from "@/lib/admin";
import { MAX_BULK_FOLLOWUPS, pickPriority, pickType, planFollowUps } from "@/lib/followup-plan";

/**
 * POST /api/followups/bulk
 * { contactIds: string[], title, type?, dueDate, priority?, description? }
 *
 * Schedules the same follow-up for one or many leads ("{name}" in the title
 * becomes each lead's name). Rules live in lib/followup-plan.ts: callers only
 * for their own leads, "Not interested" leads skipped, task goes to the lead's
 * owner. Returns how many were created and why any were skipped.
 */
export async function POST(req: NextRequest) {
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to schedule follow-ups." }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const ids = Array.isArray(body.contactIds)
    ? [...new Set(body.contactIds.filter((v): v is string => typeof v === "string" && v.length > 0))]
    : [];
  if (ids.length === 0) return NextResponse.json({ error: "Pick at least one lead." }, { status: 400 });
  if (ids.length > MAX_BULK_FOLLOWUPS) {
    return NextResponse.json({ error: `You can schedule for at most ${MAX_BULK_FOLLOWUPS} leads at a time.` }, { status: 400 });
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 });

  const dueDate = new Date(typeof body.dueDate === "string" || typeof body.dueDate === "number" ? body.dueDate : NaN);
  if (Number.isNaN(dueDate.getTime())) return NextResponse.json({ error: "Pick a valid date and time" }, { status: 400 });

  const description = typeof body.description === "string" ? body.description.slice(0, 5000) : null;

  const contacts = await db.contact.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, status: true, doNotContact: true, assignedToId: true },
  });

  const plan = planFollowUps(contacts, actor, {
    title,
    type: pickType(body.type),
    priority: pickPriority(body.priority),
    dueDate,
    description,
  });

  if (plan.rows.length > 0) {
    await db.$transaction([
      db.followUp.createMany({ data: plan.rows }),
      db.activity.createMany({
        data: plan.rows.map((r) => ({
          type: r.type,
          content: `Follow-up scheduled: ${r.title}`,
          contactId: r.contactId,
          userId: actor.userId ?? r.assignedToId,
        })),
      }),
    ]);
  }

  return NextResponse.json(
    {
      created: plan.rows.length,
      skipped: { ...plan.skipped, notFound: ids.length - contacts.length },
    },
    { status: plan.rows.length > 0 ? 201 : 200 }
  );
}
