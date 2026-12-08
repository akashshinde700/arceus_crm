import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { dayBounds, parseTzOffset } from "@/lib/day-range";
import { categoriesWhere, parseCategoryList } from "@/lib/lead-category";
import { computeFollowupCounts } from "@/lib/followup-counts";
import { getActor } from "@/lib/admin";
import { ownerScope } from "@/lib/followup-guard";

/**
 * GET /api/followups/counts?tz=&assignedTo=&category=
 *
 * The Follow-ups page tabs, its lead-type chips and the dashboard all take
 * their numbers from here, so they can never disagree again:
 *
 *  - Counts are computed in one place (lib/followup-counts) from ALL pending
 *    follow-ups, not from the capped 300-row list the page used to count in
 *    the browser.
 *  - "Today" is the caller's own calendar day: the browser sends ?tz=, the
 *    same value the list endpoint uses. Without ?tz= the server default
 *    (India) applies.
 *  - `assignedTo` narrows to one owner ("ALL" = everyone). `category` is the
 *    lead-type filter; when set, the four bucket counts are re-counted with
 *    that filter so a tab always shows what its list would show.
 *
 * Response: { overdue, today, upcoming, completed, byCategory }
 */
export async function GET(req: NextRequest) {
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to see follow-ups." }, { status: 403 });
  }
  const sp = req.nextUrl.searchParams;
  const tzOffset = parseTzOffset(sp.get("tz"));
  const { startOfToday, startOfTomorrow: endOfToday } = dayBounds(new Date(), tzOffset);

  const assignedTo = sp.get("assignedTo");
  // members always get their own counts; admins may filter freely (or see all)
  const scope = ownerScope(actor, assignedTo);
  if ("error" in scope) return scope.error;
  const ownerWhere: Record<string, unknown> = scope.assignedToId ? { assignedToId: scope.assignedToId } : {};

  const typeWhere = categoriesWhere(parseCategoryList(sp.get("category")));
  const contactWhere = typeWhere ? { contact: { is: typeWhere } } : {};

  // Chips + unfiltered buckets: every PENDING follow-up with just the lead
  // fields the counting needs (tiny rows, no cap).
  const pendingRows = await db.followUp.findMany({
    where: { status: "PENDING", ...ownerWhere },
    select: { status: true, dueDate: true, contact: { select: { status: true, category: true } } },
  });
  const counts = computeFollowupCounts(pendingRows, tzOffset);

  const completed = await db.followUp.count({
    where: { status: "COMPLETED", ...ownerWhere, ...contactWhere },
  });

  let buckets = { overdue: counts.overdue, today: counts.today, upcoming: counts.upcoming, completed };

  // A lead-type filter is active: recount the three open buckets with it so
  // the tab count always matches the list below the tabs.
  if (typeWhere) {
    const pendingWhere = { status: "PENDING", ...ownerWhere, ...contactWhere };
    const [overdue, today, upcoming] = await Promise.all([
      db.followUp.count({ where: { ...pendingWhere, dueDate: { lt: startOfToday } } }),
      db.followUp.count({ where: { ...pendingWhere, dueDate: { gte: startOfToday, lt: endOfToday } } }),
      db.followUp.count({ where: { ...pendingWhere, dueDate: { gte: endOfToday } } }),
    ]);
    buckets = { overdue, today, upcoming, completed };
  }

  return NextResponse.json({ ...buckets, byCategory: counts.byCategory });
}
