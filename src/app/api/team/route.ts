import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";

export async function GET() {
  const members = await db.teamMember.findMany({
    include: {
      _count: { select: { contacts: true } }, // count in SQL - 15k+ leads
      deals: { select: { id: true, stage: true, value: true } },
      followUps: { select: { id: true, status: true, dueDate: true } },
      scrapeJobs: { select: { id: true, totalFound: true, importedCount: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  const withStats = members.map((m) => ({
    id: m.id,
    name: m.name,
    email: m.email,
    role: m.role,
    color: m.color,
    phone: m.phone,
    active: m.active,
    createdAt: m.createdAt,
    stats: {
      leads: m._count.contacts,
      deals: m.deals.length,
      openDeals: m.deals.filter((d) => !["WON", "LOST"].includes(d.stage)).length,
      wonValue: m.deals.filter((d) => d.stage === "WON").reduce((s, d) => s + d.value, 0),
      openValue: m.deals.filter((d) => !["WON", "LOST"].includes(d.stage)).reduce((s, d) => s + d.value, 0),
      pendingFollowUps: m.followUps.filter((f) => f.status === "PENDING").length,
      overdueFollowUps: m.followUps.filter((f) => f.status === "PENDING" && new Date(f.dueDate) < new Date()).length,
      scrapes: m.scrapeJobs.length,
      scrapedLeads: m.scrapeJobs.reduce((s, j) => s + j.totalFound, 0),
      importedFromScrapes: m.scrapeJobs.reduce((s, j) => s + j.importedCount, 0),
    },
  }));
  return NextResponse.json(withStats);
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    if (!body.name?.trim() || !body.email?.trim()) {
      return NextResponse.json({ error: "Name and email are required" }, { status: 400 });
    }
    const palette = ["#10b981", "#f59e0b", "#8b5cf6", "#ec4899", "#14b8a6", "#f97316", "#84cc16", "#06b6d4"];
    const member = await db.teamMember.create({
      data: {
        name: body.name.trim(),
        email: body.email.trim().toLowerCase(),
        role: body.role || "REP",
        color: body.color || palette[Math.floor(Math.random() * palette.length)],
        phone: body.phone || null,
      },
    });
    return NextResponse.json(member, { status: 201 }); // passwordHash omitted globally (lib/db)
  } catch (e) {
    const msg = e instanceof Error && e.message.includes("Unique") ? "Email already exists" : "Failed to create";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
