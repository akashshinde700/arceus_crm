import crypto from "node:crypto";
import type { NextRequest } from "next/server";

/**
 * Lightweight API & Webhook authentication helpers.
 *
 * - When `CRM_API_SECRET` is configured, mutating/private API calls require either
 *   a matching `Authorization: Bearer <secret>` header, `x-api-key` header, or
 *   an HMAC-signed `arceus_session` cookie.
 * - When `CRM_API_SECRET` is unset (local dev / demo mode), API routes remain open
 *   for single-workspace / Playwright E2E convenience.
 */

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyWebhookToken(req: NextRequest, expectedSecret: string | undefined | null): boolean {
  const secret = (expectedSecret || "").trim();
  if (!secret) return true; // not configured -> open
  // `?token=` on the webhook URL is the gateway-friendly option: Evolution API
  // and most bridges cannot attach custom headers to outgoing webhooks.
  const queryToken = req.nextUrl.searchParams.get("token") || "";
  const auth = req.headers.get("authorization") || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const headerSecret =
    queryToken ||
    req.headers.get("x-webhook-secret") ||
    req.headers.get("apikey") ||
    req.headers.get("x-api-key") ||
    bearer;
  if (!headerSecret) return false;
  return timingSafeEqualStr(headerSecret, secret);
}

/** Verify Meta X-Hub-Signature-256 header (`sha256=<hex>`) against raw request body. */
export function verifyMetaSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string | undefined | null
): boolean {
  const secret = (appSecret || "").trim();
  if (!secret) return true; // not configured
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;
  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  return timingSafeEqualStr(signatureHeader, expected);
}

export function signSessionToken(secret: string): string {
  const payload = `crm-admin:${Math.floor(Date.now() / 86_400_000)}`;
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

/** Verify the API-secret (owner) session cookie: signature + day tolerance (issue day or today). */
export function verifyAdminToken(secret: string, token: string | null | undefined): boolean {
  if (!token) return false;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!payload.startsWith("crm-admin:")) return false;
  const day = Number(payload.slice("crm-admin:".length));
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  if (!timingSafeEqualStr(sig, expected)) return false;
  const today = Math.floor(Date.now() / 86_400_000);
  return Number.isFinite(day) && day >= today - 1 && day <= today + 1;
}

/* ------------------------------------------------------------------ */
/* User login sessions (POST /api/auth/login)                          */
/*                                                                    */
/* Cookie payload:  crm-user:<teamMemberId>:<dayIndex>                 */
/* signed with HMAC-SHA256(CRM_API_SECRET). The middleware validates   */
/* the same signature (with Web Crypto, edge runtime) for page and    */
/* API access; these node:crypto helpers are for the route handlers.   */
/* ------------------------------------------------------------------ */

const SESSION_MAX_AGE_DAYS = 30;

export function signUserToken(secret: string, userId: string): string {
  const payload = `crm-user:${userId}:${Math.floor(Date.now() / 86_400_000)}`;
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

export function verifyUserToken(secret: string, token: string | null | undefined): { userId: string } | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  if (!timingSafeEqualStr(sig, expected)) return null;

  const parts = payload.split(":");
  if (parts.length !== 3 || parts[0] !== "crm-user" || !parts[1]) return null;
  const day = Number(parts[2]);
  const today = Math.floor(Date.now() / 86_400_000);
  if (!Number.isFinite(day) || day < today - SESSION_MAX_AGE_DAYS || day > today + 1) return null;
  return { userId: parts[1] };
}

/** Read the signed-in team member id from the request's session cookie. */
export function sessionUserId(req: NextRequest): string | null {
  const secret = (process.env.CRM_API_SECRET || "").trim();
  if (!secret) return null;
  return verifyUserToken(secret, req.cookies.get("arceus_session")?.value)?.userId ?? null;
}

export function isRequestAuthorized(req: NextRequest): boolean {
  const secret = (process.env.CRM_API_SECRET || "").trim();
  if (!secret) return true;
  const auth = req.headers.get("authorization") || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const key = req.headers.get("x-api-key") || bearer;
  if (key && timingSafeEqualStr(key, secret)) return true;

  const cookie = req.cookies.get("arceus_session")?.value || "";
  // any validly-signed session cookie (admin API token or user login) authorises API calls
  if (cookie && (verifyUserToken(secret, cookie) || verifyAdminToken(secret, cookie))) {
    return true;
  }
  return false;
}
