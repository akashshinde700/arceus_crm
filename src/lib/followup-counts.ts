/**
 * One source of truth for the follow-up tab counts (Overdue / Today /
 * Upcoming / Completed) and the per-lead-type counts of the chips.
 *
 * Before, the Follow-ups page counted these in the browser from
 * /api/followups, which returns at most 300 rows - with more than 300
 * pending follow-ups every count silently drifted. The dashboard, meanwhile,
 * bucketed with the server's default "today" (India) while the page used the
 * browser's time zone, so the two pages could disagree about what is due
 * today. Now every surface asks GET /api/followups/counts with the browser's
 * time zone and the numbers always agree.
 */

import { dayBounds } from "@/lib/day-range";
import { leadCategory, NO_CATEGORY, type CategoryFilter } from "@/lib/lead-category";

/** Minimal follow-up row the counting needs (API select + test fixtures). */
export interface CountRow {
  status: string;
  dueDate: string | Date;
  contact?: { status: string; category?: string | null } | null;
}

export interface FollowupCounts {
  overdue: number;
  today: number;
  upcoming: number;
  completed: number;
  /** PENDING follow-ups per lead type of their lead (lib/lead-category). */
  byCategory: Partial<Record<CategoryFilter, number>>;
}

/**
 * Bucket `rows` by due date in the given time zone.
 * `tzOffsetMin` uses the Date#getTimezoneOffset convention (India = -330),
 * the same value the list endpoint receives as ?tz=.
 */
export function computeFollowupCounts(rows: CountRow[], tzOffsetMin: number, now: Date = new Date()): FollowupCounts {
  const { startOfToday, startOfTomorrow: endOfToday } = dayBounds(now, tzOffsetMin);
  const out: FollowupCounts = { overdue: 0, today: 0, upcoming: 0, completed: 0, byCategory: {} };
  for (const r of rows) {
    if (r.status === "COMPLETED") {
      out.completed += 1;
      continue;
    }
    if (r.status !== "PENDING") continue;
    const due = new Date(r.dueDate).getTime();
    if (due < startOfToday.getTime()) out.overdue += 1;
    else if (due < endOfToday.getTime()) out.today += 1;
    else out.upcoming += 1;
    // Lead type of the follow-up's lead - exactly what the UI chips show
    // (typeOfFu): leadCategory() ?? NO_CATEGORY for leads linked at all.
    const cat = r.contact ? (leadCategory(r.contact) ?? NO_CATEGORY) : null;
    if (cat) out.byCategory[cat] = (out.byCategory[cat] ?? 0) + 1;
  }
  return out;
}
