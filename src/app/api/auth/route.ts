import { NextRequest, NextResponse } from "next/server";
import { signSessionToken, timingSafeEqualStr } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const secret = (process.env.CRM_API_SECRET || "").trim();
  if (!secret) {
    return NextResponse.json({ authRequired: false, authenticated: true });
  }
  const cookie = req.cookies.get("arceus_session")?.value || "";
  const authenticated = Boolean(cookie && timingSafeEqualStr(cookie, signSessionToken(secret)));
  return NextResponse.json({ authRequired: true, authenticated });
}

export async function POST(req: NextRequest) {
  const secret = (process.env.CRM_API_SECRET || "").trim();
  if (!secret) {
    return NextResponse.json({ ok: true, authRequired: false });
  }
  const body = (await req.json().catch(() => null)) as { secret?: string } | null;
  const candidate = String(body?.secret || "").trim();
  if (!candidate || !timingSafeEqualStr(candidate, secret)) {
    return NextResponse.json({ error: "Invalid API secret" }, { status: 401 });
  }
  const token = signSessionToken(secret);
  const res = NextResponse.json({ ok: true });
  res.cookies.set("arceus_session", token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete("arceus_session");
  return res;
}
