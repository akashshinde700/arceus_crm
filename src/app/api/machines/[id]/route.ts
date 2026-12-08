import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const { id } = await ctx.params;
    const body = await req.json();
    const data: Record<string, unknown> = {};
    if (body.name !== undefined) data.name = String(body.name).trim();
    if (body.category !== undefined) data.category = String(body.category);
    if (body.description !== undefined) data.description = body.description ? String(body.description) : null;
    if (body.basePrice !== undefined) data.basePrice = body.basePrice === null || body.basePrice === "" ? null : Number(body.basePrice);
    if (body.active !== undefined) data.active = Boolean(body.active);
    const machine = await db.machine.update({ where: { id }, data });
    return NextResponse.json(machine);
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to update machine" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const { id } = await ctx.params;
    // Soft-delete keeps historical deals intact
    const machine = await db.machine.update({ where: { id }, data: { active: false } });
    return NextResponse.json(machine);
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to delete machine" }, { status: 500 });
  }
}
