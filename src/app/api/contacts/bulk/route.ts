import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActor, forbidden } from "@/lib/admin";
import { CATEGORY_LABEL, NO_CATEGORY, categoryUpdate, isLeadCategory, type CategoryFilter } from "@/lib/lead-category";

/**
 * Bulk lead operations from the Leads table.
 * POST { ids: string[], action: "status" | "category" | "assign" | "delete", value?, userId? }
 *  - status: value = NEW|CONTACTED|QUALIFIED|CUSTOMER|LOST
 *      (LOST => activates Not-Interested suppression: doNotContact + notInterestedAt)
 *      (leaving LOST => clears suppression)
 *  - category: value = lead type (lib/lead-category) or NONE; LOST = Not
 *      interested, another type re-approaches a LOST lead. Callers: own leads only.
 *  - assign: value = TeamMember id
 *  - delete: removes the leads
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const ids: string[] = Array.isArray(body.ids) ? body.ids : [];
    if (ids.length === 0) return NextResponse.json({ error: "No leads selected" }, { status: 400 });
    if (ids.length > 500) return NextResponse.json({ error: "Max 500 leads per operation" }, { status: 400 });

    const action = body.action as string;
    // Only an admin hands leads to team members.
    if (action === "assign" && !(await getActor(req)).isAdmin) {
      return forbidden("Only an admin can assign leads.");
    }
    if (action === "delete" && !(await getActor(req)).isAdmin) {
      return forbidden("Only an admin can delete leads.");
    }

    if (action === "status") {
      const status = String(body.value || "");
      if (!["NEW", "CONTACTED", "QUALIFIED", "CUSTOMER", "LOST"].includes(status)) {
        return NextResponse.json({ error: "Invalid status" }, { status: 400 });
      }
      const data: Record<string, unknown> = { status };
      if (status === "LOST") {
        data.doNotContact = true;
        data.notInterestedAt = new Date();
        data.cooldownNotified = false;
      } else {
        data.doNotContact = false;
        data.notInterestedAt = null;
        data.cooldownNotified = false;
      }
      await db.contact.updateMany({ where: { id: { in: ids } }, data });
      await db.activity.createMany({
        data: ids.map((id) => ({
          type: "STATUS_CHANGE",
          content: `Bulk status change to ${status}${status === "LOST" ? " (Not-Interested - automated outreach stopped)" : ""}`,
          contactId: id,
          userId: body.userId || null,
        })),
      });
      return NextResponse.json({ ok: true, updated: ids.length, status });
    }

    if (action === "category") {
      const value = String(body.value || "").toUpperCase();
      if (value !== NO_CATEGORY && !isLeadCategory(value)) {
        return NextResponse.json({ error: "Invalid lead type" }, { status: 400 });
      }
      // callers may only type their own leads
      const actor = await getActor(req);
      const leads = await db.contact.findMany({
        where: { id: { in: ids }, ...(actor.isAdmin ? {} : { assignedToId: actor.userId ?? "__none__" }) },
        select: { id: true, status: true },
      });
      const now = new Date();
      const lostIds = leads.filter((l) => l.status === "LOST").map((l) => l.id);
      const liveIds = leads.filter((l) => l.status !== "LOST").map((l) => l.id);
      const type = value as CategoryFilter;
      if (lostIds.length) {
        await db.contact.updateMany({ where: { id: { in: lostIds } }, data: categoryUpdate(type, "LOST", now) });
      }
      if (liveIds.length) {
        await db.contact.updateMany({ where: { id: { in: liveIds } }, data: categoryUpdate(type, "CONTACTED", now) });
      }
      const label = type === NO_CATEGORY ? "Not set" : CATEGORY_LABEL[type];
      if (leads.length) {
        await db.activity.createMany({
          data: leads.map((l) => ({
            type: "STATUS_CHANGE",
            content: `Lead type set to ${label}${type === "LOST" ? " (Not-Interested - automated outreach stopped)" : ""}`,
            contactId: l.id,
            userId: body.userId || null,
          })),
        });
      }
      return NextResponse.json({ ok: true, updated: leads.length, skipped: ids.length - leads.length, category: type });
    }

    if (action === "assign") {
      const member = await db.teamMember.findUnique({ where: { id: String(body.value || "") } });
      if (!member) return NextResponse.json({ error: "Team member not found" }, { status: 400 });
      await db.contact.updateMany({ where: { id: { in: ids } }, data: { assignedToId: member.id } });
      await db.activity.createMany({
        data: ids.map((id) => ({
          type: "NOTE",
          content: `Lead assigned to ${member.name}`,
          contactId: id,
          userId: body.userId || member.id,
        })),
      });
      return NextResponse.json({ ok: true, updated: ids.length, assignedTo: member.name });
    }

    if (action === "delete") {
      await db.contact.deleteMany({ where: { id: { in: ids } } });
      return NextResponse.json({ ok: true, deleted: ids.length });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Bulk operation failed" }, { status: 500 });
  }
}
