import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { guessCategory } from "@/lib/lead-category";

/**
 * Campaign groups: leads are numbered into groups of 400 so a bulk send
 * (max 500 per campaign) can go group by group, and the campaign history
 * shows which group got which campaign when.
 *
 *  - groupNo       numbers ALL leads   (Group 1..N of "All leads")
 *  - ownerGroupNo  numbers each owner's own leads separately, so "Rohit's
 *                  leads" also come in groups of 400. When a lead gets a new
 *                  owner it joins the new owner's groups.
 *
 * A lead never moves once grouped. New leads first top up groups that have
 * room (lowest number first), then open the next group number. Group numbers
 * of emptied groups are not reused, so old campaign history stays true.
 *
 * Writes use raw SQL on purpose: Prisma would bump Contact.updatedAt, which
 * the "recently updated" sort and the follow-up agent rely on.
 */

export const GROUP_SIZE = 400;

export interface GroupFill {
  groupNo: number;
  ids: string[];
}

/** Which new leads go into which group (pure - unit tested). */
export function planGroupFill(sizes: ReadonlyMap<number, number>, newIds: readonly string[], size = GROUP_SIZE): GroupFill[] {
  const out: GroupFill[] = [];
  const existing = [...sizes.entries()].filter(([no]) => Number.isInteger(no) && no > 0).sort((a, b) => a[0] - b[0]);
  let i = 0;
  for (const [groupNo, count] of existing) {
    if (i >= newIds.length) break;
    const room = size - count;
    if (room <= 0) continue;
    const ids = newIds.slice(i, i + room);
    out.push({ groupNo, ids });
    i += ids.length;
  }
  let next = existing.length ? existing[existing.length - 1][0] + 1 : 1;
  while (i < newIds.length) {
    const ids = newIds.slice(i, i + size);
    out.push({ groupNo: next++, ids });
    i += ids.length;
  }
  return out;
}

function chunks<T>(list: readonly T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

const oldestFirst = [{ createdAt: "asc" as const }, { id: "asc" as const }];

/** Give every lead nobody has typed yet a first lead type (once per lead). */
async function classifyNewLeads(): Promise<number> {
  const rows = await db.contact.findMany({
    where: { categoryAt: null },
    select: { id: true, status: true, tags: true, source: true, category: true },
    orderBy: oldestFirst,
    take: 20_000,
  });
  if (!rows.length) return 0;
  const now = new Date();
  const byType = new Map<string, string[]>();
  const stampOnly: string[] = [];
  for (const r of rows) {
    const guess = r.category ? null : guessCategory(r);
    if (!guess) {
      stampOnly.push(r.id);
      continue;
    }
    const list = byType.get(guess) ?? [];
    list.push(r.id);
    byType.set(guess, list);
  }
  for (const [type, ids] of byType) {
    for (const part of chunks(ids, 1000)) {
      await db.$executeRaw`UPDATE Contact SET category = ${type}, categoryAt = ${now} WHERE categoryAt IS NULL AND category IS NULL AND id IN (${Prisma.join(part)})`;
    }
  }
  for (const part of chunks(stampOnly, 1000)) {
    await db.$executeRaw`UPDATE Contact SET categoryAt = ${now} WHERE categoryAt IS NULL AND id IN (${Prisma.join(part)})`;
  }
  return rows.length;
}

/** Put leads without a group into the "All leads" groups. */
async function fillAllLeadGroups(): Promise<number> {
  const waiting = await db.contact.count({ where: { groupNo: null } });
  if (!waiting) return 0;
  const counts = await db.contact.groupBy({ by: ["groupNo"], where: { groupNo: { not: null } }, _count: { _all: true } });
  const sizes = new Map<number, number>();
  for (const c of counts) if (c.groupNo !== null) sizes.set(c.groupNo, c._count._all);
  const ids = (await db.contact.findMany({ where: { groupNo: null }, select: { id: true }, orderBy: oldestFirst })).map((r) => r.id);
  for (const fill of planGroupFill(sizes, ids)) {
    await db.$executeRaw`UPDATE Contact SET groupNo = ${fill.groupNo} WHERE groupNo IS NULL AND id IN (${Prisma.join(fill.ids)})`;
  }
  return ids.length;
}

/** Put leads without an owner-group into their owner's groups. */
async function fillOwnerGroups(): Promise<number> {
  // a lead whose owner changed starts again in the new owner's groups
  await db.$executeRaw`UPDATE Contact SET ownerGroupNo = NULL, ownerGroupOf = NULL WHERE ownerGroupNo IS NOT NULL AND NOT (ownerGroupOf <=> assignedToId)`;
  const waiting = await db.contact.count({ where: { ownerGroupNo: null } });
  if (!waiting) return 0;

  const counts = await db.contact.groupBy({
    by: ["assignedToId", "ownerGroupNo"],
    where: { ownerGroupNo: { not: null } },
    _count: { _all: true },
  });
  const sizesByOwner = new Map<string, Map<number, number>>();
  for (const c of counts) {
    if (c.ownerGroupNo === null) continue;
    const key = c.assignedToId ?? "";
    const m = sizesByOwner.get(key) ?? new Map<number, number>();
    m.set(c.ownerGroupNo, c._count._all);
    sizesByOwner.set(key, m);
  }
  const rows = await db.contact.findMany({ where: { ownerGroupNo: null }, select: { id: true, assignedToId: true }, orderBy: oldestFirst });
  const idsByOwner = new Map<string, string[]>();
  for (const r of rows) {
    const key = r.assignedToId ?? "";
    const list = idsByOwner.get(key) ?? [];
    list.push(r.id);
    idsByOwner.set(key, list);
  }
  for (const [key, ids] of idsByOwner) {
    const owner = key || null;
    for (const fill of planGroupFill(sizesByOwner.get(key) ?? new Map(), ids)) {
      await db.$executeRaw`UPDATE Contact SET ownerGroupNo = ${fill.groupNo}, ownerGroupOf = ${owner} WHERE ownerGroupNo IS NULL AND (assignedToId <=> ${owner}) AND id IN (${Prisma.join(fill.ids)})`;
    }
  }
  return rows.length;
}

export interface UpkeepResult {
  typed: number;
  grouped: number;
  ownerGrouped: number;
}

let running: Promise<UpkeepResult> | null = null;

/**
 * Type new leads and put them into groups. Cheap when there is nothing to do
 * (a few COUNTs). Runs every scheduler tick and before the groups are shown
 * or a group campaign starts; overlapping calls share one run.
 */
export function runLeadUpkeep(): Promise<UpkeepResult> {
  if (!running) {
    running = (async () => {
      const typed = await classifyNewLeads();
      const grouped = await fillAllLeadGroups();
      const ownerGrouped = await fillOwnerGroups();
      if (typed || grouped || ownerGrouped) {
        console.log(`[lead-upkeep] typed ${typed} lead(s), grouped ${grouped} (all leads) / ${ownerGrouped} (per owner)`);
      }
      return { typed, grouped, ownerGrouped };
    })().finally(() => {
      running = null;
    });
  }
  return running;
}

/* ---------------- scopes: whose leads a group list / campaign covers ---------------- */

/** ALL = every lead; UNASSIGNED = leads without an owner; else a team member id. */
export type LeadScope = string;

export function scopeWhere(scope: LeadScope): Record<string, unknown> {
  if (scope === "ALL") return {};
  if (scope === "UNASSIGNED") return { assignedToId: null };
  return { assignedToId: scope };
}

/** Prisma `where` for group N of a scope (All leads -> groupNo, an owner -> ownerGroupNo). */
export function groupWhere(scope: LeadScope, groupNo: number): Record<string, unknown> {
  return scope === "ALL" ? { groupNo } : { ...scopeWhere(scope), ownerGroupNo: groupNo };
}

export function scopeLabel(scope: LeadScope, memberName?: string | null): string {
  if (scope === "ALL") return "All leads";
  if (scope === "UNASSIGNED") return "Unassigned leads";
  return memberName ? `${memberName}'s leads` : "One person's leads";
}

export type ResolvedScope = { scope: LeadScope; label: string } | { error: string; status: number };

/**
 * Whose leads a request covers. Admins pick (ALL | me | UNASSIGNED | member
 * id, default ALL); callers always get their own leads, whatever they ask for.
 */
export async function resolveScope(actor: { isAdmin: boolean; userId: string | null }, requested?: string | null): Promise<ResolvedScope> {
  if (!actor.isAdmin) {
    if (!actor.userId) return { error: "Sign in to see your leads.", status: 403 };
    const me = await db.teamMember.findUnique({ where: { id: actor.userId }, select: { name: true } });
    return { scope: actor.userId, label: scopeLabel(actor.userId, me?.name) };
  }
  const want = (requested || "ALL").trim();
  if (want === "ALL" || want === "UNASSIGNED") return { scope: want, label: scopeLabel(want) };
  const id = want === "me" ? actor.userId : want;
  if (!id) return { error: "No signed-in team member for \"my leads\".", status: 400 };
  const member = await db.teamMember.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!member) return { error: "Team member not found.", status: 400 };
  return { scope: member.id, label: scopeLabel(member.id, member.name) };
}

export type SendChannel = "WHATSAPP" | "EMAIL";

/** Leads a bulk send may reach - the same rule as /api/contacts?eligible=. */
export function eligibleWhere(channel: SendChannel): Record<string, unknown> {
  const alive = { doNotContact: false, status: { not: "LOST" } };
  return channel === "EMAIL"
    ? { ...alive, email: { contains: "@" } }
    : { ...alive, phone: { not: null }, NOT: { phone: "" } };
}
