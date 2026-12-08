import { NextRequest, NextResponse } from "next/server";
import { forbidden, getActor, requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { getEvolutionSettings, waDeleteInstance } from "@/lib/evolution";
import { withInstance } from "@/lib/wa-instances";
import { hashPassword } from "@/lib/password";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const body = await req.json();
    // Admins manage everyone. Others may only edit their own name / phone /
    // avatar colour - never role, email, active flag or anyone's password
    // (own password changes go through /api/auth/password, which checks the
    // current password).
    const actor = await getActor(req);
    if (!actor.isAdmin) {
      const selfOnly = ["name", "phone", "color"];
      const asksMore = Object.keys(body).some((k) => !selfOnly.includes(k));
      if (actor.userId !== id || asksMore) return forbidden("Only an admin can change roles, emails, passwords or other members.");
    }
    const data: Record<string, unknown> = {};
    if ("name" in body) data.name = body.name;
    if ("email" in body) data.email = body.email?.toLowerCase();
    if ("role" in body) data.role = body.role;
    if ("color" in body) data.color = body.color;
    if ("phone" in body) data.phone = body.phone || null;
    if ("active" in body) data.active = Boolean(body.active);
    if (typeof body.password === "string" && body.password.length > 0) {
      if (body.password.length < 8) {
        return NextResponse.json({ error: "Password must be at least 8 characters" }, { status: 400 });
      }
      data.passwordHash = hashPassword(body.password);
    }
    const member = await db.teamMember.update({ where: { id }, data });
    return NextResponse.json(member); // passwordHash is omitted globally (lib/db)
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to update" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  // free the member's own WhatsApp instance on the gateway too
  const m = await db.teamMember.findUnique({ where: { id }, select: { waInstance: true } });
  const base = m?.waInstance ? await getEvolutionSettings() : null;
  if (base && m?.waInstance) await waDeleteInstance(withInstance(base, m.waInstance)).catch(() => undefined);
  await db.teamMember.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
