import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const body = await req.json();
    const data: Record<string, unknown> = {};
    if ("name" in body) data.name = body.name;
    if ("email" in body) data.email = body.email?.toLowerCase();
    if ("role" in body) data.role = body.role;
    if ("color" in body) data.color = body.color;
    if ("phone" in body) data.phone = body.phone || null;
    if ("active" in body) data.active = Boolean(body.active);
    const member = await db.teamMember.update({ where: { id }, data });
    return NextResponse.json(member);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to update" }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await db.teamMember.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
