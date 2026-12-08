import { NextRequest, NextResponse } from "next/server";

/**
 * Auth middleware: page gate + API protection.
 *
 * When `CRM_API_SECRET` is set in the environment:
 *   - every PAGE (except /login) requires a signed-in session
 *     -> unauthenticated visitors are redirected to /login?next=<path>
 *   - every `/api/*` request (except `/api` health, `/api/auth/*` (login/
 *     logout manage their own credentials) and `/api/webhooks/*` (verified
 *     by their own webhook tokens/signatures)) must carry either:
 *       - `Authorization: Bearer <CRM_API_SECRET>`
 *       - `x-api-key: <CRM_API_SECRET>`
 *       - a valid HMAC-signed `arceus_session` cookie
 *         (user login from POST /api/auth/login, or the API-secret
 *         session from POST /api/auth)
 *
 * When `CRM_API_SECRET` is not set, everything passes through in development /
 * local single-user mode. In production (NODE_ENV=production) a missing secret
 * fails closed with HTTP 500 instead of exposing the whole CRM.
 *
 * `/api/autopilot/health` is NOT public: it reports queue depths, failures and
 * client names, so it requires the same session/key as any other API route.
 *
 * Static assets, PWA files (sw.js, manifest, icons) and uploaded media are
 * excluded via the matcher regex below - they carry no session state and
 * must stay reachable for service workers / WhatsApp media fetches.
 */

const PUBLIC_API_PREFIXES = ["/api/auth", "/api/webhooks/"];
const PUBLIC_API_PATHS = ["/api"];
const PUBLIC_PAGE_PATHS = ["/login", "/offline"];

const SESSION_MAX_AGE_DAYS = 30;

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

/** Verify an `arceus_session` cookie (any signed form) -> user id or null. */
async function verifySession(secret: string, cookie: string): Promise<{ userId: string | null } | null> {
  const dot = cookie.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = cookie.slice(0, dot);
  const sig = cookie.slice(dot + 1);
  const expected = await hmacHex(secret, payload);
  if (!timingSafeEqual(sig, expected)) return null;

  if (payload.startsWith("crm-user:")) {
    const parts = payload.split(":");
    if (parts.length !== 3 || !parts[1]) return null;
    const day = Number(parts[2]);
    const today = Math.floor(Date.now() / 86_400_000);
    if (!Number.isFinite(day) || day < today - SESSION_MAX_AGE_DAYS || day > today + 1) return null;
    return { userId: parts[1] };
  }
  // legacy API-secret session (`crm-admin:<day>`) - API access only
  if (payload.startsWith("crm-admin:")) return { userId: null };
  return null;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const secret = (process.env.CRM_API_SECRET || "").trim();
  if (!secret) {
    // Fail closed in production: without CRM_API_SECRET the CRM would be a
    // world-open send/read/write API (email + WhatsApp relays, imports, settings).
    if (process.env.NODE_ENV === "production") {
      if (pathname.startsWith("/api")) {
        return NextResponse.json(
          { error: "Server misconfigured: CRM_API_SECRET is not set. Set it and redeploy." },
          { status: 500 }
        );
      }
      return new NextResponse(
        "CRM misconfigured: CRM_API_SECRET is not set. Set it and redeploy.",
        { status: 500 }
      );
    }
    // dev/local single-user mode: everything passes through
    return NextResponse.next();
  }

  const cookie = req.cookies.get("arceus_session")?.value || "";
  const session = cookie ? await verifySession(secret, cookie) : null;

  if (pathname.startsWith("/api")) {
    if (
      PUBLIC_API_PATHS.includes(pathname) ||
      PUBLIC_API_PREFIXES.some((p) => pathname.startsWith(p))
    ) {
      return NextResponse.next();
    }

    const auth = req.headers.get("authorization") || "";
    const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    const apiKey = req.headers.get("x-api-key") || bearer;
    if (apiKey && timingSafeEqual(apiKey, secret)) {
      return NextResponse.next();
    }

    if (session) {
      return NextResponse.next();
    }

    return NextResponse.json(
      { error: "Unauthorized — sign in at /login or set x-api-key" },
      { status: 401 }
    );
  }

  // ---- Pages ----
  if (PUBLIC_PAGE_PATHS.includes(pathname)) {
    // already signed in -> skip the login screen
    if (session?.userId && pathname === "/login") {
      return NextResponse.redirect(new URL("/", req.url));
    }
    return NextResponse.next();
  }

  if (session?.userId) {
    return NextResponse.next();
  }

  const loginUrl = new URL("/login", req.url);
  if (pathname !== "/") loginUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  // everything except Next internals and extension-terminated asset paths
  // (favicon, icons, manifest.json, sw.js, robots.txt, /uploads/... media)
  matcher: ["/((?!_next/|.*\\.[\\w]+$).*)"],
};

