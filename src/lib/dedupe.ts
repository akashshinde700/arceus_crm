import { db } from "@/lib/db";

/**
 * AUTO-DEDUP ENGINE - the autopilot never double-touches a lead.
 *
 * Duplicates mostly arrive through repeated hunter runs, multiple import
 * sources and manual entry. The engine works at two levels so the outreach
 * queue can never spam the same business twice:
 *
 * 1. AT IMPORT TIME  - findExistingDuplicate() checks every hunted lead
 *    against the CRM (normalized phone / email / company+city) BEFORE a new
 *    contact row is created. Hunters use this to skip known businesses and
 *    count them separately in the run report.
 *
 * 2. NIGHTLY MERGE   - nightlyDedupeScan() groups the newest contacts by
 *    identity, keeps the record with the most real engagement (chats,
 *    outreach, activities) and flags the stale twin with doNotContact +
 *    a "duplicate" tag, so every sending engine skips it automatically.
 *    Nothing is ever deleted - the owner can undo with one toggle.
 */

export interface DedupeIdentity {
  phoneKey: string | null; // last 10 digits, or null
  emailKey: string | null; // lowercase email, or null
  companyKey: string | null; // lowercase company slug + city, or null
}

/** Normalize an Indian-style phone to its last 10 digits (91/+91/0 prefixes). */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 10) return null;
  return digits.slice(-10);
}

export function normalizeEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const e = raw.trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(e) ? e : null;
}

function slug(s: string | null | undefined): string | null {
  if (!s) return null;
  const v = s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  return v.length >= 4 ? v : null;
}

export function dedupeIdentity(c: { phone?: string | null; email?: string | null; company?: string | null; city?: string | null; name?: string | null }): DedupeIdentity {
  const brand = slug(c.company) || slug(c.name);
  const city = slug(c.city);
  return {
    phoneKey: normalizePhone(c.phone),
    emailKey: normalizeEmail(c.email),
    companyKey: brand && city ? `${brand}|${city}` : null,
  };
}

/**
 * Look for an existing contact that is the same business/person.
 * Checks phone -> email -> company+city (strongest first).
 * Returns the existing duplicate, or null when the lead is fresh.
 */
export async function findExistingDuplicate(id: DedupeIdentity, excludeId?: string): Promise<{ id: string; name: string } | null> {
  const filters: Record<string, unknown>[] = [];
  if (id.phoneKey) filters.push({ phone: { not: null } });
  if (id.emailKey) filters.push({ email: { not: null } });

  // phone match (normalized last-10 compare must happen in JS - SQLite LIKE is not enough)
  if (id.phoneKey) {
    const cands = await db.contact.findMany({
      where: { phone: { not: null }, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true, name: true, phone: true },
      take: 400,
      orderBy: { createdAt: "desc" },
    });
    for (const c of cands) if (normalizePhone(c.phone) === id.phoneKey) return c;
  }

  if (id.emailKey) {
    const byEmail = await db.contact.findFirst({
      where: { email: id.emailKey, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true, name: true },
    });
    if (byEmail) return byEmail;
  }

  if (id.companyKey) {
    const [brand, city] = id.companyKey.split("|");
    // slug match among recent contacts (SQLite cannot slug-compare natively)
    const cands = await db.contact.findMany({
      where: { company: { not: null }, city: { not: null }, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true, name: true, company: true, city: true },
      take: 300,
      orderBy: { createdAt: "desc" },
    });
    for (const c of cands) {
      if (slug(c.company) === brand && slug(c.city) === city) return c;
    }
  }
  return null;
}

export interface NightlyDedupeResult {
  scanned: number;
  suppressed: number;
  groups: number;
  note: string;
}

/**
 * One nightly pass: group the newest 600 contacts by phone/email identity,
 * keep the record with more engagement, suppress the stale twin.
 * Cheap by design - runs once per IST night inside nightly maintenance.
 */
export async function nightlyDedupeScan(): Promise<NightlyDedupeResult> {
  const result: NightlyDedupeResult = { scanned: 0, suppressed: 0, groups: 0, note: "" };
  try {
    const contacts = await db.contact.findMany({
      where: { doNotContact: false, status: { not: "LOST" } },
      select: { id: true, name: true, phone: true, email: true, company: true, city: true, tags: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 600,
    });
    result.scanned = contacts.length;

    const groups = new Map<string, typeof contacts>();
    for (const c of contacts) {
      const id = dedupeIdentity(c);
      for (const key of [
        id.phoneKey ? `p:${id.phoneKey}` : null,
        id.emailKey ? `e:${id.emailKey}` : null,
        id.companyKey ? `c:${id.companyKey}` : null,
      ]) {
        if (!key) continue;
        const list = groups.get(key) || [];
        list.push(c);
        groups.set(key, list);
      }
    }

    const suppressedIds = new Set<string>();
    const suppressedNames: string[] = [];

    for (const [, members] of groups) {
      const unique = members.filter((m, i, arr) => arr.findIndex((x) => x.id === m.id) === i);
      if (unique.length < 2) continue;
      // one member may already be suppressed from a previous key pass - skip
      const active = unique.filter((m) => !suppressedIds.has(m.id));
      if (active.length < 2) continue;

      // engagement score: chats + outreach + activity beats a bare row
      const scored = await Promise.all(
        active.map(async (m) => ({
          id: m.id,
          name: m.name,
          tags: m.tags,
          engagement:
            (await db.campaignMessage.count({ where: { contactId: m.id, status: { in: ["PENDING", "SENT"] } } })) +
            (await db.conversation.count({ where: { contactId: m.id } })) * 3 +
            (await db.activity.count({ where: { contactId: m.id } })),
          createdAt: m.createdAt.getTime(),
        }))
      );
      scored.sort((a, b) => b.engagement - a.engagement || b.createdAt - a.createdAt);
      const keep = scored[0];
      const drop = scored.slice(1);

      for (const d of drop) {
        const existingTags = (d.tags || "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean);
        if (!existingTags.includes("duplicate")) existingTags.push("duplicate");
        await db.contact
          .update({
            where: { id: d.id },
            data: {
              doNotContact: true,
              tags: existingTags.join(","),
            },
          })
          .catch(() => {});
        suppressedIds.add(d.id);
        suppressedNames.push(`${d.name} (= ${keep.name})`);
        result.suppressed++;
      }
      result.groups++;
    }

    if (result.suppressed > 0) {
      await db.activity
        .create({
          data: {
            type: "NOTE",
            content: `Nightly dedup suppressed ${result.suppressed} duplicate contact(s): ${suppressedNames.slice(0, 5).join(", ")}${suppressedNames.length > 5 ? ` +${suppressedNames.length - 5} more` : ""}`,
          },
        })
        .catch(() => {});
    }
    result.note = result.suppressed
      ? `${result.suppressed} duplicate contact(s) flagged across ${result.groups} group(s) - the newer/engaged record stays active.`
      : "no duplicates found";
    return result;
  } catch (e) {
    console.error("[dedupe] nightly scan failed:", e);
    result.note = "scan failed";
    return result;
  }
}
