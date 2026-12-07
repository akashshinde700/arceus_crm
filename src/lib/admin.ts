import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { signSessionToken, timingSafeEqualStr, verifyUserToken } from "@/lib/auth";

/**
 * Who is calling, and are they an admin?
 *
 * Admin when:
 *  - CRM_API_SECRET is unset (single-user / local dev mode)
 *  - the request carries the API secret (x-api-key / Bearer) or the API-secret
 *    session cookie (server automations, owner login via /api/auth)
 *  - the signed-in team member is active and has role ADMIN or MANAGER
 *
 * Everyone else (CALLER / REP) is not an admin.
 */
/** Roles with admin rights (AI Hunter, Lead Scraper, AI Team, lead assignment). */
export const ADMIN_ROLES = new Set(["ADMIN", "MANAGER"]);

export interface Actor {
  isAdmin: boolean;
  /** signed-in team member id (null for API-secret / dev callers) */
  userId: string | null;
}

export async function getActor(req: NextRequest): Promise<Actor> {
  const secret = (process.env.CRM_API_SECRET || "").trim();
  if (!secret) return { isAdmin: true, userId: null };

  const auth = req.headers.get("authorization") || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const key = req.headers.get("x-api-key") || bearer;
  if (key && timingSafeEqualStr(key, secret)) return { isAdmin: true, userId: null };

  const cookie = req.cookies.get("arceus_session")?.value || "";
  if (cookie && timingSafeEqualStr(cookie, signSessionToken(secret))) return { isAdmin: true, userId: null };

  const session = verifyUserToken(secret, cookie);
  if (!session) return { isAdmin: false, userId: null };
  const member = await db.teamMember.findUnique({
    where: { id: session.userId },
    select: { role: true, active: true },
  });
  if (!member || member.active === false) return { isAdmin: false, userId: null };
  return { isAdmin: ADMIN_ROLES.has(member.role), userId: session.userId };
}

export function forbidden(message = "Only an admin can do this.") {
  return NextResponse.json({ error: message }, { status: 403 });
}

/** Returns a 403 response for non-admins, or null when the caller is an admin. */
export async function requireAdmin(req: NextRequest): Promise<NextResponse | null> {
  const actor = await getActor(req);
  return actor.isAdmin ? null : forbidden();
}
