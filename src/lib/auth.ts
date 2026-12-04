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
  const auth = req.headers.get("authorization") || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const headerSecret =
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

export function isRequestAuthorized(req: NextRequest): boolean {
  const secret = (process.env.CRM_API_SECRET || "").trim();
  if (!secret) return true;
  const auth = req.headers.get("authorization") || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const key = req.headers.get("x-api-key") || bearer;
  if (key && timingSafeEqualStr(key, secret)) return true;

  const cookie = req.cookies.get("arceus_session")?.value || "";
  if (cookie && timingSafeEqualStr(cookie, signSessionToken(secret))) return true;
  return false;
}
