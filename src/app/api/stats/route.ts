import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActor } from "@/lib/admin";
import { dayBounds, parseTzOffset } from "@/lib/day-range";

// Owner/user info the dashboard shows - never the whole TeamMember row.
const member = { select: { id: true, name: true, color: true, role: true } };

/**
 * GET /api/stats - dashboard numbers.
 *
 * Everything is counted/summed in the database (count, groupBy, aggregate):
 * production has 15k+ leads, and loading every contact/deal/follow-up into
 * memory just to count them took ~1s per dashboard load.
 * Response shape is unchanged.
 */
export async function GET(req: NextRequest) {
  // dashboard aggregates the whole book - any signed-in user, never anonymous
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to see stats." }, { status: 403 });
  }
  const now = new Date();
  // The caller's calendar day (the dashboard sends ?tz= like /api/followups
  // does), not the server's UTC day - so "due today" means the same thing on
  // the dashboard and the Follow-ups page. Falls back to India (lib/day-range).
  const { startOfToday, startOfTomorrow: endOfToday } = dayBounds(now, parseTzOffset(req.nextUrl.searchParams.get("tz")));
  const weekAgo = new Date(Date.now() - 7 * 86400000);

  // last 8 weeks, oldest first
  const weeks: { label: string; start: Date; end: Date }[] = [];
  for (let i = 7; i >= 0; i--) {
    const start = new Date(startOfToday);
    start.setDate(start.getDate() - i * 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    weeks.push({ label: i === 0 ? "This wk" : `-${i}w`, start, end });
  }

  const open = { stage: { notIn: ["WON", "LOST"] } };
  const pending = { status: "PENDING" };

  const [
    contactTotal,
    statusGroups,
    sourceGroups,
    dealTotal,
    stageGroups,
    openAgg,
    wonAgg,
    openDealsForWeight,
    todayCount,
    overdueCount,
    upcomingCount,
    dueSoon,
    emailsThisWeek,
    whatsappThisWeek,
    activities,
    topDeals,
    weekLeadCounts,
    weekActivityCounts,
  ] = await Promise.all([
    db.contact.count(),
    db.contact.groupBy({ by: ["status"], _count: { _all: true } }),
    db.contact.groupBy({ by: ["source"], _count: { _all: true } }),
    db.deal.count(),
    db.deal.groupBy({ by: ["stage"], _count: { _all: true } }),
    db.deal.aggregate({ where: open, _sum: { value: true } }),
    db.deal.aggregate({ where: { stage: "WON" }, _sum: { value: true } }),
    // weighted value needs value*probability per deal; open deals are few
    db.deal.findMany({ where: open, select: { value: true, probability: true } }),
    db.followUp.count({ where: { ...pending, dueDate: { gte: startOfToday, lt: endOfToday } } }),
    db.followUp.count({ where: { ...pending, dueDate: { lt: startOfToday } } }),
    db.followUp.count({ where: { ...pending, dueDate: { gte: endOfToday } } }),
    db.followUp.findMany({
      where: { ...pending, dueDate: { lt: endOfToday } },
      include: { contact: true, deal: true, assignedTo: member },
      orderBy: { dueDate: "asc" },
      take: 8,
    }),
    db.emailLog.count({ where: { createdAt: { gte: weekAgo } } }),
    db.whatsAppLog.count({ where: { createdAt: { gte: weekAgo } } }),
    db.activity.findMany({
      include: {
        user: member,
        contact: { select: { id: true, name: true, company: true } },
        deal: { select: { id: true, title: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 15,
    }),
    db.deal.findMany({
      where: open,
      include: { contact: true, assignedTo: member },
      orderBy: { value: "desc" },
      take: 5,
    }),
    Promise.all(weeks.map((w) => db.contact.count({ where: { createdAt: { gte: w.start, lt: w.end } } }))),
    Promise.all(weeks.map((w) => db.activity.count({ where: { createdAt: { gte: w.start, lt: w.end } } }))),
  ]);

  const byStatus: Record<string, number> = {};
  for (const g of statusGroups) byStatus[g.status] = g._count._all;
  const byStage: Record<string, number> = {};
  for (const g of stageGroups) byStage[g.stage] = g._count._all;

  const won = byStage.WON || 0;
  const lost = byStage.LOST || 0;

  return NextResponse.json({
    contacts: { total: contactTotal, byStatus },
    deals: {
      total: dealTotal,
      openValue: openAgg._sum.value ?? 0,
      wonValue: wonAgg._sum.value ?? 0,
      weightedValue: openDealsForWeight.reduce((s, d) => s + (d.value * d.probability) / 100, 0),
      byStage,
    },
    followups: { today: todayCount, overdue: overdueCount, upcoming: upcomingCount, dueSoon },
    outreach: { emailsThisWeek, whatsappThisWeek },
    conversionRate: dealTotal > 0 ? Math.round((won / (won + lost || 1)) * 100) : 0,
    sourceBreakdown: sourceGroups
      .map((g) => ({ source: g.source, count: g._count._all }))
      .sort((a, b) => b.count - a.count),
    recentActivities: activities,
    topDeals,
    weekSeries: weeks.map((w, i) => ({ label: w.label, leads: weekLeadCounts[i], activities: weekActivityCounts[i] })),
    counts: { won, lost },
  });
}
