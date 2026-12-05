/**
 * Import the TeleCRM export (scripts/leads-data.json, converted from
 * Arceus_India_All_Leads.xlsx) into the CRM Contact table.
 *
 * - assigns every lead to the team member named in the export's Assignee column
 * - preserves the original enquiry date (createdAt)
 * - dedups against existing CRM contacts (phone / email / company+city)
 *   and against itself (already done by the converter)
 * - does NOT trigger Auto Outreach - historical leads must never be
 *   mass-mailed by the autopilot
 *
 * Safe to re-run: already-known identities are skipped.
 *
 * Run:  DATABASE_URL="mysql://..." npx tsx scripts/import-leads.ts
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

interface LeadRow {
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  city: string | null;
  address: string | null;
  machineInterest: string | null;
  notes: string | null;
  status: string;
  rawStatus: string | null;
  tags: string;
  rating: number;
  createdAt: string | null;
  assignee: string | null;
}

function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 10) return null;
  return digits.slice(-10);
}

function normalizeEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const e = raw.trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(e) ? e : null;
}

function slug(s: string | null | undefined): string | null {
  if (!s) return null;
  const v = s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  return v.length >= 4 ? v : null;
}

async function main() {
  const file = path.join(process.cwd(), "scripts", "leads-data.json");
  if (!fs.existsSync(file)) {
    console.error(`leads file not found: ${file}`);
    process.exit(1);
  }
  const rows = JSON.parse(fs.readFileSync(file, "utf-8")) as LeadRow[];
  console.log(`leads in file : ${rows.length}`);

  // team members by name (the Assignee column holds full names)
  const members = await db.teamMember.findMany({ select: { id: true, name: true } });
  const byName = new Map<string, string>();
  for (const m of members) byName.set(m.name.trim().toLowerCase(), m.id);
  console.log(`team members  : ${members.length}`);

  // existing identities in the CRM (skip anything already known)
  const existing = await db.contact.findMany({ select: { phone: true, email: true, company: true, city: true } });
  const knownPhones = new Set<string>();
  const knownEmails = new Set<string>();
  const knownCompanyCity = new Set<string>();
  for (const c of existing) {
    const p = normalizePhone(c.phone);
    if (p) knownPhones.add(p);
    const e = normalizeEmail(c.email);
    if (e) knownEmails.add(e);
    const b = slug(c.company);
    const ct = slug(c.city);
    if (b && ct) knownCompanyCity.add(`${b}|${ct}`);
  }
  console.log(`existing contacts: ${existing.length}`);

  const perAssignee = new Map<string, number>();
  const perStatus = new Map<string, number>();
  let created = 0;
  let dupes = 0;
  let unassigned = 0;
  let missingMember = 0;

  for (const row of rows) {
    const pk = normalizePhone(row.phone);
    const ek = normalizeEmail(row.email);
    if (pk && knownPhones.has(pk)) {
      dupes++;
      continue;
    }
    if (!pk && ek && knownEmails.has(ek)) {
      dupes++;
      continue;
    }
    const b = slug(row.company);
    const ct = slug(row.city);
    if (!pk && !ek && b && ct && knownCompanyCity.has(`${b}|${ct}`)) {
      dupes++;
      continue;
    }

    let assignedToId: string | null = null;
    if (row.assignee) {
      assignedToId = byName.get(row.assignee.trim().toLowerCase()) ?? null;
      if (!assignedToId) missingMember++;
    }
    if (!assignedToId) unassigned++;

    // lost / dead leads: suppress automated outreach for them
    const doNotContact = row.status === "LOST";
    const notes = row.notes
      ? row.rawStatus && row.rawStatus !== row.status
        ? `[TeleCRM: ${row.rawStatus}] ${row.notes}`
        : row.notes
      : row.rawStatus
        ? `[TeleCRM: ${row.rawStatus}]`
        : null;

    await db.contact.create({
      data: {
        name: row.name,
        email: ek,
        phone: row.phone, // keep the original full number (incl. country code)
        company: row.company,
        city: row.city,
        address: row.address,
        machineInterest: row.machineInterest,
        notes,
        source: "INDIA_MART",
        status: row.status,
        tags: row.tags,
        rating: row.rating,
        score: 50,
        assignedToId,
        doNotContact,
        notInterestedAt: doNotContact ? new Date() : null,
        ...(row.createdAt ? { createdAt: new Date(row.createdAt) } : {}),
      },
    });
    if (pk) knownPhones.add(pk);
    if (ek) knownEmails.add(ek);
    created++;
    perStatus.set(row.status, (perStatus.get(row.status) ?? 0) + 1);
    if (assignedToId && row.assignee) {
      perAssignee.set(row.assignee, (perAssignee.get(row.assignee) ?? 0) + 1);
    }
  }

  await db.activity
    .create({
      data: {
        type: "IMPORT",
        content: `TeleCRM / IndiaMART import: ${created} leads added (dupes skipped: ${dupes}). No auto-outreach was enrolled.`,
      },
    })
    .catch(() => {});

  console.log(`\ncreated  : ${created}`);
  console.log(`dupes    : ${dupes}`);
  console.log(`unassigned: ${unassigned} (rows whose member name did not match: ${missingMember})`);
  console.log("per status :");
  for (const [s, c] of perStatus) console.log(`   ${s.padEnd(10)} ${c}`);
  console.log("per assignee:");
  for (const [a, c] of [...perAssignee.entries()].sort((x, y) => y[1] - x[1])) console.log(`   ${a.padEnd(22)} ${c}`);
  console.log("\n[NOTE] no auto-outreach enrolled - historical leads stay untouched by the autopilot.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());

