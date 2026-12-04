import { NextRequest, NextResponse } from "next/server";

/**
 * Optional API protection middleware.
 *
 * When `CRM_API_SECRET` is set in the environment, every `/api/*` request
 * (except `/api` health check, `/api/auth`, and `/api/webhooks/*` which verify
 * their own webhook tokens/signatures) must carry either:
 *   - `Authorization: Bearer <CRM_API_SECRET>`
 *   - `x-api-key: <CRM_API_SECRET>`
 *   - a valid HMAC-signed `arceus_session` cookie issued by `POST /api/auth`.
 *
 * When `CRM_API_SECRET` is not set, requests pass through (single-user / local dev mode).
 */

const PUBLIC_API_PREFIXES = ["/api/auth", "/api/webhooks/"];

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacHex(secret: string, data: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (!pathname.startsWith("/api")) return NextResponse.next();
  if (pathname === "/api" || PUBLIC_API_PREFIXES.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  const secret = (process.env.CRM_API_SECRET || "").trim();
  if (!secret) return NextResponse.next();

  const auth = req.headers.get("authorization") || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const apiKey = req.headers.get("x-api-key") || bearer;
  if (apiKey && timingSafeEqual(apiKey, secret)) {
    return NextResponse.next();
  }

  const cookie = req.cookies.get("arceus_session")?.value || "";
  if (cookie) {
    const dot = cookie.lastIndexOf(".");
    if (dot > 0) {
      const payload = cookie.slice(0, dot);
      const sig = cookie.slice(dot + 1);
      const expected = await hmacHex(secret, payload);
      if (timingSafeEqual(sig, expected)) {
        return NextResponse.next();
      }
    }
  }

  return NextResponse.json({ error: "Unauthorized — set x-api-key or sign in via /api/auth" }, { status: 401 });
}

export const config = {
  matcher: ["/api/:path*"],
};
