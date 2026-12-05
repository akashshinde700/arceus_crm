import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sessionUserId } from "@/lib/auth";
import { hashPassword, verifyPassword } from "@/lib/password";

/**
 * POST /api/auth/password  { currentPassword, newPassword }
 * Lets the signed-in member change their own password.
 */
export async function POST(req: NextRequest) {
  const userId = sessionUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as { currentPassword?: string; newPassword?: string } | null;
  const currentPassword = String(body?.currentPassword || "");
  const newPassword = String(body?.newPassword || "");
  if (!currentPassword || !newPassword) {
    return NextResponse.json({ error: "Current and new password are required" }, { status: 400 });
  }
  if (newPassword.length < 8) {
    return NextResponse.json({ error: "New password must be at least 8 characters" }, { status: 400 });
  }

  const member = await db.teamMember.findUnique({ where: { id: userId } });
  if (!member || !member.passwordHash || !verifyPassword(currentPassword, member.passwordHash)) {
    return NextResponse.json({ error: "Current password is incorrect" }, { status: 401 });
  }

  await db.teamMember.update({ where: { id: userId }, data: { passwordHash: hashPassword(newPassword) } });
  return NextResponse.json({ ok: true });
}
