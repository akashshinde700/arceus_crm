import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getActor } from "@/lib/admin";
import { categoriesWhere, parseCategoryList } from "@/lib/lead-category";
import { GROUP_SIZE, eligibleWhere, groupWhere, resolveScope, runLeadUpkeep, scopeWhere, type LeadScope } from "@/lib/lead-groups";

type Where = Prisma.ContactWhereInput;

/** Lead count per group number of a scope (All leads -> groupNo, an owner -> ownerGroupNo). */
async function countByGroup(scope: LeadScope, where: Where): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (scope === "ALL") {
    const rows = await db.contact.groupBy({ by: ["groupNo"], where: { AND: [where, { groupNo: { not: null } }] }, _count: { _all: true } });
    for (const r of rows) if (r.groupNo !== null) out.set(r.groupNo, r._count._all);
  } else {
    const rows = await db.contact.groupBy({ by: ["ownerGroupNo"], where: { AND: [where, { ownerGroupNo: { not: null } }] }, _count: { _all: true } });
    for (const r of rows) if (r.ownerGroupNo !== null) out.set(r.ownerGroupNo, r._count._all);
  }
  return out;
}

/** Optional Campaigns-page "Filter" narrowing: ?status=NEW,CONTACTED&source=INDIAMART&tag=hot */
function filterWhere(sp: URLSearchParams): Where[] {
  const list = (v: string | null) =>
    (v || "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s && s !== "all");
  const out: Where[] = [];
  const statuses = list(sp.get("status"));
  const sources = list(sp.get("source"));
  const tag = sp.get("tag")?.trim();
  if (statuses.length) out.push({ status: { in: statuses } });
  if (sources.length) out.push({ source: { in: sources } });
  if (tag) out.push({ tags: { contains: tag } });
  return out;
}

/**
 * GET /api/lead-groups?scope=ALL|me|UNASSIGNED|<member id>&channel=WHATSAPP|EMAIL&category=FOLLOW_UP,...
 *   (+ optional status / source / tag, the Campaigns page "Filter" mode)
 *
 * The groups of 400 of one scope (admins pick it; callers always get their
 * own leads) with, per group:
 *   leads      leads in the group (room = 400 - leads)
 *   ready      leads a campaign on `channel` can reach, with the lead-type
 *              (and status/source/tag) filter
 *   campaigns  campaigns sent to the group on `channel`, newest first (last 5)
 *   unsent     ready leads that did not get the group's last campaign (new
 *              leads that joined since, or ones it skipped)
 * plus `next`: the group to send to next (first never-sent group, else the
 * one sent longest ago).
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = await getActor(req);
  const resolved = await resolveScope(actor, sp.get("scope"));
  if ("error" in resolved) return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  const { scope, label } = resolved;
  const channel = sp.get("channel") === "EMAIL" ? "EMAIL" : "WHATSAPP";
  const cat = categoriesWhere(parseCategoryList(sp.get("category")));

  try {
    // new leads join their group first, so the list is always complete
    await runLeadUpkeep();
  } catch (e) {
    console.error("[lead-groups] upkeep failed:", e);
  }

  const owner = scopeWhere(scope) as Where;
  const ready: Where = { AND: [owner, eligibleWhere(channel) as Where, ...(cat ? [cat as Where] : []), ...filterWhere(sp)] };

  const [members, readyCounts, campaigns] = await Promise.all([
    countByGroup(scope, owner),
    countByGroup(scope, ready),
    db.campaign.findMany({
      where: { groupScope: scope, groupNo: { not: null }, channel },
      orderBy: { createdAt: "desc" },
      take: 2000,
      select: {
        id: true,
        name: true,
        status: true,
        total: true,
        sent: true,
        failed: true,
        skipped: true,
        replies: true,
        groupNo: true,
        audienceLabel: true,
        createdAt: true,
        completedAt: true,
        createdBy: { select: { id: true, name: true, color: true } },
      },
    }),
  ]);

  const byGroup = new Map<number, typeof campaigns>();
  for (const c of campaigns) {
    if (c.groupNo === null) continue;
    const list = byGroup.get(c.groupNo) ?? [];
    list.push(c);
    byGroup.set(c.groupNo, list);
  }

  const numbers = [...new Set([...members.keys(), ...byGroup.keys()])].sort((a, b) => a - b);
  const unsent = new Map<number, number>();
  await Promise.all(
    numbers
      .filter((no) => byGroup.has(no) && (readyCounts.get(no) ?? 0) > 0)
      .map(async (no) => {
        const last = byGroup.get(no)![0];
        const n = await db.contact.count({
          where: { AND: [ready, groupWhere(scope, no) as Where, { campaignMessages: { none: { campaignId: last.id } } }] },
        });
        unsent.set(no, n);
      })
  );

  const groups = numbers.map((no) => {
    const leads = members.get(no) ?? 0;
    const history = byGroup.get(no) ?? [];
    return {
      no,
      leads,
      ready: readyCounts.get(no) ?? 0,
      room: Math.max(0, GROUP_SIZE - leads),
      campaignCount: history.length,
      campaigns: history.slice(0, 5),
      unsent: history.length ? (unsent.get(no) ?? 0) : null,
    };
  });

  const sendable = groups.filter((g) => g.ready > 0);
  const neverSent = sendable.find((g) => g.campaignCount === 0);
  const oldest = [...sendable].sort(
    (a, b) => new Date(a.campaigns[0]?.createdAt ?? 0).getTime() - new Date(b.campaigns[0]?.createdAt ?? 0).getTime()
  )[0];
  const next = neverSent?.no ?? oldest?.no ?? null;

  return NextResponse.json({
    scope,
    scopeLabel: label,
    channel,
    groupSize: GROUP_SIZE,
    totals: {
      leads: groups.reduce((s, g) => s + g.leads, 0),
      ready: groups.reduce((s, g) => s + g.ready, 0),
      groups: groups.length,
    },
    next,
    groups,
  });
}
