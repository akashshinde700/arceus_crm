import { isMuted } from "@/lib/lead-temp";
// One definition of the follow-up types (lib/types.ts, used by every dialog);
// the old duplicate here could drift out of sync with the UI.
import { FOLLOWUP_TYPES, PRIORITIES } from "@/lib/types";

/**
 * Who gets a follow-up when one is scheduled for one or many leads
 * (Leads page row menu, bulk selection, lead drawer).
 *
 *  - Callers may only schedule for their own leads; admins for anyone.
 *  - "Not interested" / do-not-contact leads are skipped: chasing them is
 *    wasted effort (same rule as bulk WhatsApp).
 *  - The task goes to the lead's owner, or to the person scheduling it when
 *    the lead has no owner yet.
 */

export { FOLLOWUP_TYPES };
export const FOLLOWUP_PRIORITIES = PRIORITIES;
export type FollowUpType = (typeof FOLLOWUP_TYPES)[number];
export type FollowUpPriority = (typeof FOLLOWUP_PRIORITIES)[number];

/** Most leads one request may schedule for. */
export const MAX_BULK_FOLLOWUPS = 500;
/** FollowUp.title is a VARCHAR(191). */
const TITLE_MAX = 191;

export interface PlanContact {
  id: string;
  name: string;
  status: string;
  doNotContact?: boolean | null;
  assignedToId?: string | null;
}

export interface PlanActor {
  isAdmin: boolean;
  userId: string | null;
}

export interface PlanInput {
  title: string;
  type: FollowUpType;
  priority: FollowUpPriority;
  dueDate: Date;
  description?: string | null;
}

export interface PlannedFollowUp {
  title: string;
  description: string | null;
  type: FollowUpType;
  priority: FollowUpPriority;
  dueDate: Date;
  contactId: string;
  assignedToId: string | null;
}

/** "{name}" in the title becomes each lead's name. */
export function fillTitle(template: string, name: string): string {
  const filled = template.replace(/\{name\}/gi, name.trim() || "lead").trim();
  return filled.length > TITLE_MAX ? filled.slice(0, TITLE_MAX) : filled;
}

export function planFollowUps(contacts: PlanContact[], actor: PlanActor, input: PlanInput) {
  const rows: PlannedFollowUp[] = [];
  let notInterested = 0;
  let notYours = 0;
  for (const c of contacts) {
    if (!actor.isAdmin && (!actor.userId || c.assignedToId !== actor.userId)) {
      notYours += 1;
      continue;
    }
    if (isMuted(c)) {
      notInterested += 1;
      continue;
    }
    rows.push({
      title: fillTitle(input.title, c.name),
      description: input.description?.trim() || null,
      type: input.type,
      priority: input.priority,
      dueDate: input.dueDate,
      contactId: c.id,
      assignedToId: c.assignedToId ?? actor.userId ?? null,
    });
  }
  return { rows, skipped: { notInterested, notYours } };
}

export function pickType(value: unknown): FollowUpType {
  return FOLLOWUP_TYPES.includes(value as FollowUpType) ? (value as FollowUpType) : "CALL";
}

export function pickPriority(value: unknown): FollowUpPriority {
  return FOLLOWUP_PRIORITIES.includes(value as FollowUpPriority) ? (value as FollowUpPriority) : "MEDIUM";
}
