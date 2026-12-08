import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActor } from "@/lib/admin";

export async function GET(req: NextRequest) {
  // workspace-global by design (owner decision pending) - but never anonymous
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to see notifications." }, { status: 403 });
  }
  const unreadOnly = req.nextUrl.searchParams.get("unread") === "1";
  const items = await db.notification.findMany({
    where: unreadOnly ? { read: false } : undefined,
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const unread = await db.notification.count({ where: { read: false } });
  return NextResponse.json({ items, unread });
}

/** Mark one ({id}) or all ({all:true}) notifications as read. */
export async function PATCH(req: NextRequest) {
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to update notifications." }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  if (body.all) {
    await db.notification.updateMany({ where: { read: false }, data: { read: true } });
  } else if (body.id) {
    await db.notification.update({ where: { id: body.id }, data: { read: true } }).catch(() => null);
  } else if (Array.isArray(body.ids)) {
    await db.notification.updateMany({ where: { id: { in: body.ids } }, data: { read: true } });
  }
  const unread = await db.notification.count({ where: { read: false } });
  return NextResponse.json({ ok: true, unread });
}
