import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { signUserToken } from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { clearFailures, clientIp, recordFailure, retryAfterSec } from "@/lib/rate-limit";

/**
 * POST /api/auth/login  { email, password }
 * Signs a team member in and sets the signed `arceus_session` cookie.
 */
export async function POST(req: NextRequest) {
  const secret = (process.env.CRM_API_SECRET || "").trim();
  if (!secret) {
    return NextResponse.json({ error: "Login is not configured on this server (CRM_API_SECRET missing)" }, { status: 400 });
  }

  const body = (await req.json().catch(() => null)) as { email?: string; password?: string } | null;
  const email = String(body?.email || "").trim().toLowerCase();
  const password = String(body?.password || "");
  if (!email || !password) {
    return NextResponse.json({ error: "Email and password are required" }, { status: 400 });
  }

  // brute-force guard: per IP+email and per IP
  const ip = clientIp(req);
  const keys = [`login:${ip}:${email}`, `login-ip:${ip}`];
  const wait = Math.max(...keys.map(retryAfterSec));
  if (wait > 0) return NextResponse.json({ error: `Too many failed attempts. Try again in ${Math.ceil(wait / 60)} minute(s).` }, { status: 429, headers: { "Retry-After": String(wait) } });

  const member = await db.teamMember.findUnique({ where: { email }, omit: { passwordHash: false } });
  if (!member || !member.active || !member.passwordHash || !verifyPassword(password, member.passwordHash)) {
    keys.forEach(recordFailure);
    // same error for every failure mode - never reveal which part was wrong
    return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  }
  clearFailures(keys[0]);

  const token = signUserToken(secret, member.id);
  const res = NextResponse.json({
    ok: true,
    user: { id: member.id, name: member.name, email: member.email, role: member.role },
  });
  res.cookies.set("arceus_session", token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}
