import { NextRequest, NextResponse } from "next/server";
import { getActor, type Actor } from "@/lib/admin";

/**
 * Follow-up access rules, shared by /api/followups and /api/followups/[id].
 *
 * - Admins (ADMIN/MANAGER, the API secret, or open demo mode) may see and
 *   touch every follow-up.
 * - Other team members (CALLER/REP) may only see and act on their own
 *   (assigned to them) or unassigned follow-ups, and may only schedule them
 *   for leads they own themselves - same rule as bulk scheduling
 *   (planFollowUps) and chat assignment (conversations route).
 *
 * The routes stay open when CRM_API_SECRET is unset (local single-user dev),
 * exactly like the rest of the CRM.
 */

/** Resolve the caller; returns a 403 response when nobody is signed in. */
export async function followUpActor(req: NextRequest): Promise<Actor | NextResponse> {
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to work with follow-ups." }, { status: 403 });
  }
  return actor;
}

/** Admins may act anywhere; members only on their own / unassigned follow-ups. */
export function canTouchFollowUp(actor: Actor, followUp: { assignedToId: string | null }): boolean {
  if (actor.isAdmin) return true;
  return !followUp.assignedToId || followUp.assignedToId === actor.userId;
}

/** Whose follow-ups a list query may see. Non-admins are narrowed to their own. */
export function ownerScope(actor: Actor, requested?: string | null): { assignedToId?: string } | { error: NextResponse } {
  if (actor.isAdmin) {
    return requested && requested !== "ALL" ? { assignedToId: requested } : {};
  }
  return { assignedToId: actor.userId as string };
}

/**
 * May this actor schedule a follow-up on this lead? Admins: yes. Members:
 * only their own leads (matches planFollowUps + chat rules).
 */
export function canScheduleOnLead(actor: Actor, contact: { assignedToId: string | null }): boolean {
  if (actor.isAdmin) return true;
  return !!actor.userId && contact.assignedToId === actor.userId;
}

/** Pick the assignee for a NEW follow-up; null means "unassigned". */
export function pickAssignee(
  actor: Actor,
  requested: unknown,
  contactOwner: string | null | undefined,
): { assignedToId: string | null } | { error: NextResponse } {
  const want = typeof requested === "string" && requested.trim() ? requested.trim() : null;
  if (actor.isAdmin) {
    return { assignedToId: want ?? contactOwner ?? null };
  }
  // members: themselves or (when they own the lead) the lead's owner - never someone else
  if (want && want !== actor.userId && want !== contactOwner) {
    return {
      error: NextResponse.json(
        { error: "Only an admin can assign a follow-up to someone else." },
        { status: 403 }
      ),
    };
  }
  return { assignedToId: want ?? contactOwner ?? actor.userId ?? null };
}

const STATUSES = new Set(["PENDING", "COMPLETED"]);

/** Status must be one of the two the app understands; anything else -> null (caller rejects). */
export function pickStatus(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const s = value.trim().toUpperCase();
  return STATUSES.has(s) ? s : null;
}

export const TITLE_MAX = 191; // FollowUp.title is a VARCHAR(191)
export const DESCRIPTION_MAX = 5000;

/** Normalize a free-text title; returns null when unusable. */
export function pickTitle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim().slice(0, TITLE_MAX);
  return t.length > 0 ? t : null;
}

/** Clamp a free-text description; undefined/null passes through as null. */
export function pickDescription(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== "string") return null;
  const d = value.trim();
  return d.length > 0 ? d.slice(0, DESCRIPTION_MAX) : null;
}
