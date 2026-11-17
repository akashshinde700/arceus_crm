import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function GET() {
  const [contacts, deals, followUps, emails, whatsapps, activities] = await Promise.all([
    db.contact.findMany({ include: { assignedTo: true } }),
    db.deal.findMany({ include: { contact: true, assignedTo: true } }),
    db.followUp.findMany({ include: { contact: true, deal: true, assignedTo: true } }),
    db.emailLog.findMany({ where: { createdAt: { gte: new Date(Date.now() - 7 * 86400000) } } }),
    db.whatsAppLog.findMany({ where: { createdAt: { gte: new Date(Date.now() - 7 * 86400000) } } }),
    db.activity.findMany({ include: { user: true, contact: { select: { id: true, name: true, company: true } }, deal: { select: { id: true, title: true } } }, orderBy: { createdAt: "desc" }, take: 15 }),
  ]);

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endOfToday = new Date(startOfToday);
  endOfToday.setDate(endOfToday.getDate() + 1);

  const byStatus: Record<string, number> = {};
  const bySource: Record<string, number> = {};
  for (const c of contacts) {
    byStatus[c.status] = (byStatus[c.status] || 0) + 1;
    bySource[c.source] = (bySource[c.source] || 0) + 1;
  }

  const byStage: Record<string, number> = {};
  for (const d of deals) byStage[d.stage] = (byStage[d.stage] || 0) + 1;

  const openDeals = deals.filter((d) => !["WON", "LOST"].includes(d.stage));
  const wonDeals = deals.filter((d) => d.stage === "WON");
  const lostDeals = deals.filter((d) => d.stage === "LOST");

  const pending = followUps.filter((f) => f.status === "PENDING");
  const dueSoon = pending
    .filter((f) => new Date(f.dueDate) < endOfToday)
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
    .slice(0, 8);

  // last 8 weeks lead-creation series
  const weekSeries: { label: string; leads: number; activities: number }[] = [];
  for (let i = 7; i >= 0; i--) {
    const start = new Date(startOfToday);
    start.setDate(start.getDate() - i * 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    weekSeries.push({
      label: i === 0 ? "This wk" : `-${i}w`,
      leads: contacts.filter((c) => new Date(c.createdAt) >= start && new Date(c.createdAt) < end).length,
      activities: activities.filter((a) => new Date(a.createdAt) >= start && new Date(a.createdAt) < end).length,
    });
  }

  return NextResponse.json({
    contacts: { total: contacts.length, byStatus },
    deals: {
      total: deals.length,
      openValue: openDeals.reduce((s, d) => s + d.value, 0),
      wonValue: wonDeals.reduce((s, d) => s + d.value, 0),
      weightedValue: openDeals.reduce((s, d) => s + (d.value * d.probability) / 100, 0),
      byStage,
    },
    followups: {
      today: pending.filter((f) => new Date(f.dueDate) >= startOfToday && new Date(f.dueDate) < endOfToday).length,
      overdue: pending.filter((f) => new Date(f.dueDate) < startOfToday).length,
      upcoming: pending.filter((f) => new Date(f.dueDate) >= endOfToday).length,
      dueSoon,
    },
    outreach: { emailsThisWeek: emails.length, whatsappThisWeek: whatsapps.length },
    conversionRate: deals.length > 0 ? Math.round((wonDeals.length / (wonDeals.length + lostDeals.length || 1)) * 100) : 0,
    sourceBreakdown: Object.entries(bySource).map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count),
    recentActivities: activities,
    topDeals: openDeals.sort((a, b) => b.value - a.value).slice(0, 5),
    weekSeries,
    counts: { won: wonDeals.length, lost: lostDeals.length },
  });
}
