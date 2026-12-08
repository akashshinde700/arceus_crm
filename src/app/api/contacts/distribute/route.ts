import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";

/**
 * Admin lead distribution - split leads evenly among selected team members
 * (round-robin shuffle so the split is fair and hard to predict).
 * POST { memberIds: string[], scope: "NEW"|"UNASSIGNED"|"ALL_OPEN"|"IDS", ids?: string[], userId? }
 * Returns per-member allocation counts + creates activity entries.
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const memberIds: string[] = Array.isArray(body.memberIds) ? body.memberIds.filter(Boolean) : [];
    const scope: string = body.scope || "NEW";
    const ids: string[] = Array.isArray(body.ids) ? body.ids : [];

    if (memberIds.length === 0) {
      return NextResponse.json({ error: "Select at least one team member" }, { status: 400 });
    }

    const members = await db.teamMember.findMany({ where: { id: { in: memberIds }, active: true } });
    if (members.length === 0) {
      return NextResponse.json({ error: "No active team members selected" }, { status: 400 });
    }

    // Pick leads by scope
    const where: Record<string, unknown> = {};
    if (scope === "IDS") {
      if (ids.length === 0) return NextResponse.json({ error: "No leads selected" }, { status: 400 });
      where.id = { in: ids };
    } else if (scope === "NEW") {
      where.status = "NEW";
    } else if (scope === "UNASSIGNED") {
      where.status = "NEW";
      where.assignedToId = null;
    } else if (scope === "ALL_OPEN") {
      where.status = { notIn: ["LOST", "CUSTOMER"] };
    } else {
      return NextResponse.json({ error: "Unknown scope" }, { status: 400 });
    }

    const leads = await db.contact.findMany({ where, select: { id: true, name: true }, take: 1000 });
    if (leads.length === 0) {
      return NextResponse.json({ error: `No leads found for scope "${scope}"` }, { status: 400 });
    }

    // Fair shuffle, then round-robin
    const shuffled = [...leads];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    const perMember = new Map<string, number>();
    for (let i = 0; i < shuffled.length; i++) {
      const member = members[i % members.length];
      await db.contact.update({ where: { id: shuffled[i].id }, data: { assignedToId: member.id } });
      perMember.set(member.id, (perMember.get(member.id) || 0) + 1);
    }

    // Activity trail for every distributed lead
    await db.activity.createMany({
      data: shuffled.map((l) => ({
        type: "NOTE",
        content: `Lead distributed by admin`,
        contactId: l.id,
        userId: body.userId || null,
      })),
    });

    const allocation = members.map((m) => ({ memberId: m.id, name: m.name, count: perMember.get(m.id) || 0 }));

    // Owner alert so the split is visible
    await db.notification.create({
      data: {
        type: "SYSTEM",
        title: `${leads.length} lead${leads.length > 1 ? "s" : ""} split across ${members.length} member${members.length > 1 ? "s" : ""}`,
        body: allocation.map((a) => `${a.name}: ${a.count}`).join(" - "),
      },
    });

    return NextResponse.json({ ok: true, assigned: leads.length, allocation });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Distribution failed" }, { status: 500 });
  }
}

/** Preview how many leads each scope would distribute (no changes). */
export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const [fresh, unassigned, open] = await Promise.all([
    db.contact.count({ where: { status: "NEW" } }),
    db.contact.count({ where: { status: "NEW", assignedToId: null } }),
    db.contact.count({ where: { status: { notIn: ["LOST", "CUSTOMER"] } } }),
  ]);
  return NextResponse.json({ scopes: { NEW: fresh, UNASSIGNED: unassigned, ALL_OPEN: open } });
}
