import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { signSessionToken, timingSafeEqualStr, verifyAdminToken, verifyUserToken } from "@/lib/auth";
import { clearFailures, clientIp, recordFailure, retryAfterSec } from "@/lib/rate-limit";

export async function GET(req: NextRequest) {
  const secret = (process.env.CRM_API_SECRET || "").trim();
  if (!secret) {
    return NextResponse.json({ authRequired: false, authenticated: true, userId: null });
  }
  const cookie = req.cookies.get("arceus_session")?.value || "";
  const adminSession = verifyAdminToken(secret, cookie);
  const session = verifyUserToken(secret, cookie);
  if (session?.userId) {
    // A signed cookie proves identity at issue time; re-check the member so
    // deactivated or deleted accounts lose UI access on the next page load.
    const member = await db.teamMember.findUnique({
      where: { id: session.userId },
      select: { id: true, active: true },
    });
    if (!member || member.active === false) {
      const res = NextResponse.json({ authRequired: true, authenticated: false, userId: null });
      res.cookies.set("arceus_session", "", {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
      return res;
    }
  }
  return NextResponse.json({
    authRequired: true,
    authenticated: Boolean(session || adminSession),
    userId: session?.userId ?? null,
  });
}

export async function POST(req: NextRequest) {
  const secret = (process.env.CRM_API_SECRET || "").trim();
  if (!secret) {
    return NextResponse.json({ ok: true, authRequired: false });
  }
  const body = (await req.json().catch(() => null)) as { secret?: string } | null;
  const candidate = String(body?.secret || "").trim();
  const key = `secret:${clientIp(req)}`;
  const wait = retryAfterSec(key);
  if (wait > 0) return NextResponse.json({ error: `Too many failed attempts. Try again in ${Math.ceil(wait / 60)} minute(s).` }, { status: 429, headers: { "Retry-After": String(wait) } });
  if (!candidate || !timingSafeEqualStr(candidate, secret)) {
    recordFailure(key);
    return NextResponse.json({ error: "Invalid API secret" }, { status: 401 });
  }
  clearFailures(key);
  const token = signSessionToken(secret);
  const res = NextResponse.json({ ok: true });
  res.cookies.set("arceus_session", token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24,
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete("arceus_session");
  return res;
}
