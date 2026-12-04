import { db } from "@/lib/db";
import { aiChat, type AiMessage, extractJson } from "@/lib/ai-router";
import { webSearch } from "@/lib/web-search";
import { enrollAutoOutreach } from "@/lib/automations";
import { normalizeEmail, normalizePhone } from "@/lib/dedupe";
import { isSafeExternalUrl } from "@/lib/security";

/**
 * Universal Autopilot Enrichment Engine.
 *
 * Every lead that is missing an email or phone gets AI web research:
 *   2 targeted web searches -> strict "never invent" AI extraction ->
 *   missing fields are filled (email / phone / website / address).
 *
 * Runs automatically every scheduler tick (capped per tick), and can be
 * triggered manually via POST /api/enrich.
 *
 * THE LOOP CLOSER: leads imported WITHOUT any contact info used to be dead
 * ends for Auto Outreach. Once enrichment finds an email/phone and the lead
 * is still NEW, it is automatically enrolled into the Auto Outreach engine -
 * so the full autopilot chain is: hunt -> enrich -> outreach -> reply.
 */

export interface EnrichStats {
  checked: number;
  enriched: number;
  skipped: number;
  enrolled: number;
  note: string;
}

interface EnrichItem {
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  address?: string | null;
  sourceUrl?: string | null;
}

const ENRICH_SYSTEM =
  "You are a meticulous contact-data researcher. Return ONLY valid JSON, no commentary. NEVER invent emails, phone numbers, websites or addresses - extract ONLY what is clearly present in the provided search results. If something is not found, leave it null.";

function isPlausibleEmail(e: string | null | undefined): e is string {
  return Boolean(e && /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(e.trim()));
}

function isPlausiblePhone(p: string | null | undefined): p is string {
  return Boolean(p && p.replace(/\D/g, "").length >= 10);
}

/** One web search with retry; never throws. */
async function enrichSearch(query: string, num = 8): Promise<{ name: string; url: string; snippet: string }[]> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const items = await webSearch(query, num);
      if (items.length) {
        return items.map((r) => ({ name: r.name || "", url: r.url || "", snippet: r.snippet || "" }));
      }
    } catch {
      // retry after a short backoff
    }
    await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
  }
  return [];
}

/* ------------------- WEBSITE SCRAPE FALLBACK -------------------
 * Search-based enrichment sometimes finds nothing. When the lead has its
 * own website, we fetch the HTML directly and regex out the contact
 * details (mailto:, tel:, plain emails, IN phone formats). Zero AI cost,
 * eight-second timeout, never throws.
 */

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const IN_PHONE_RE = /(?:\+91[-\s]?|91[-\s]?|0)?[6-9]\d{4}[-\s]?\d{5}/g;

export async function scrapeContactWebsite(url: string): Promise<{ email: string | null; phone: string | null }> {
  const out: { email: string | null; phone: string | null } = { email: null, phone: null };
  if (!isSafeExternalUrl(url)) return out;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; CRM-Autopilot/1.0; contact-enrichment)" },
    });
    clearTimeout(timer);
    if (!res.ok) return out;
    const html = (await res.text()).slice(0, 400_000);

    // emails: mailto first, then plain text; skip junk (image filenames, sentry-like)
    const mailtos = [...html.matchAll(/mailto:([^"'?\s>]+)/gi)].map((m) => m[1]);
    const plain = html.match(EMAIL_RE) || [];
    const emails = [...mailtos, ...plain]
      .map((e) => normalizeEmail(e))
      .filter((e): e is string => Boolean(e))
      .filter((e) => !/\.(png|jpg|jpeg|gif|webp|svg|css|js)$/i.test(e))
      .filter((e) => !/(example\.com|sentry\.io|domain\.com|yourdomain|email\.com)$/i.test(e));
    // prefer role-free addresses lightly: first found wins, ownership is
    // already implied because it is the company's own website
    if (emails.length) out.email = emails[0];

    const phones = [...html.matchAll(IN_PHONE_RE)].map((m) => m[0]);
    // tel: links are the strongest signal
    const tels = [...html.matchAll(/tel:([+\d\s-]{10,20})/gi)].map((m) => m[1]);
    for (const t of [...tels, ...phones]) {
      const norm = normalizePhone(t);
      if (norm && norm.length === 10) {
        out.phone = t.trim();
        break;
      }
    }
  } catch {
    // site unreachable - silently skip, search results remain the fallback
  }
  return out;
}

async function getSettings() {
  let s = await db.settings.findUnique({ where: { id: "default" } });
  if (!s) s = await db.settings.create({ data: { id: "default" } });
  return s;
}

/** Guard: prevent two enrichment passes from racing (scheduler + manual run). */
const globalEnrich = globalThis as unknown as { __crmEnrichRunning?: boolean };

/**
 * One enrichment pass over the leads that need it most.
 * `limit` overrides settings.autoEnrichPerTick for manual runs.
 */
export async function tickEnrichment(opts?: { limit?: number }): Promise<EnrichStats> {
  const s = await getSettings();
  const result: EnrichStats = { checked: 0, enriched: 0, skipped: 0, enrolled: 0, note: "" };

  if (!s.autoEnrichEnabled) {
    result.note = "Auto-enrich is disabled in Settings";
    return result;
  }

  if (globalEnrich.__crmEnrichRunning) {
    result.note = "Enrichment already running";
    return result;
  }
  globalEnrich.__crmEnrichRunning = true;

  try {
    const limit = Math.max(1, Math.min(20, Number(opts?.limit) || s.autoEnrichPerTick || 8));
    const now = Date.now();
    const retryWindow = new Date(now - 7 * 86_400_000); // allow a 2nd/3rd attempt after a week

    const need = await db.contact.findMany({
      where: {
        AND: [
          { status: { not: "LOST" } },
          { doNotContact: false },
          { OR: [{ email: null }, { email: "" }] },
          { OR: [{ phone: null }, { phone: "" }] },
          { OR: [{ enrichedAt: null }, { enrichedAt: { lte: retryWindow } }] },
          { enrichAttempts: { lt: 3 } },
        ],
      },
      orderBy: [{ score: "desc" }, { createdAt: "asc" }],
      take: limit,
    });

    result.checked = need.length;

    for (const c of need) {
      const brand = (c.company || c.name || "").trim();
      if (!brand || brand.length < 3) {
        await db.contact.update({ where: { id: c.id }, data: { enrichAttempts: 3, enrichedAt: new Date() } });
        result.skipped++;
        continue;
      }
      const city = c.city || "India";
      const queries = [
        `"${brand}" ${city} contact email phone`,
        `"${brand}" ${city} address website`,
      ];

      const collected: { name: string; url: string; snippet: string }[] = [];
      for (const q of queries) {
        const items = await enrichSearch(q);
        collected.push(...items.slice(0, 8));
        if (collected.length >= 12) break;
        await new Promise((r) => setTimeout(r, 800));
      }

      if (!collected.length && !c.website) {
        await db.contact.update({ where: { id: c.id }, data: { enrichAttempts: { increment: 1 }, enrichedAt: new Date() } });
        result.skipped++;
        continue;
      }

      let extracted: EnrichItem | null = null;
      if (collected.length > 0) {
        const digest = collected
          .slice(0, 12)
          .map((r, i) => `[${i + 1}] ${r.name}\nURL: ${r.url}\n${r.snippet}`)
          .join("\n\n")
          .slice(0, 6000);

        const messages: AiMessage[] = [
          { role: "system", content: ENRICH_SYSTEM },
          {
            role: "user",
            content: `Find the PUBLIC business contact details of this business:
Business: ${brand}
City: ${city}
Address so far: ${c.address || "unknown"}

Rules:
- Extract email / phone / website / address ONLY when they clearly belong to THIS business in the results.
- Ignore phone numbers belonging to other businesses, aggregators' hotlines (JustDial generic numbers) or customer-care numbers of unrelated brands.
- For phone prefer numbers shown with the business's own listing/site.
- Set sourceUrl to the best page where you found the details.

--- SEARCH RESULTS ---
${digest}

Respond with JSON only: {"email": string|null, "phone": string|null, "website": string|null, "address": string|null, "sourceUrl": string|null}`,
          },
        ];

        for (let attempt = 0; attempt < 2 && !extracted; attempt++) {
          const routed = await aiChat(messages, { temperature: 0.1, maxTokens: 700 });
          if (routed.ok) {
            const parsed = extractJson<EnrichItem>(routed.content);
            if (parsed) extracted = parsed;
          }
        }
      }

      const data: Record<string, string> = {};
      let websiteFallbackUsed = false;
      if (extracted) {
        const email = isPlausibleEmail(extracted.email) ? extracted.email.trim().toLowerCase() : null;
        const phone = isPlausiblePhone(extracted.phone) ? extracted.phone.trim() : null;
        const website =
          extracted.website && extracted.website.startsWith("http") ? extracted.website.slice(0, 200) : null;
        const address =
          extracted.address && extracted.address.length > 6 && !c.address ? extracted.address.slice(0, 240) : null;
        if (email && !c.email) data.email = email;
        if (phone && !c.phone) data.phone = phone;
        if (website && !c.website) data.website = website;
        if (address) data.address = address;
      }

      // WEBSITE FALLBACK: search + AI found nothing but the lead has a site -
      // fetch the site directly and pull email/phone out of the HTML.
      const site = (c.website || (extracted?.website?.startsWith("http") ? extracted.website : "") || "").trim();
      if (!data.email && !data.phone && site && isSafeExternalUrl(site)) {
        const scraped = await scrapeContactWebsite(site);
        if (scraped.email && !c.email) {
          data.email = scraped.email;
          websiteFallbackUsed = true;
        }
        if (scraped.phone && !c.phone) {
          data.phone = scraped.phone;
          websiteFallbackUsed = true;
        }
      }

      await db.contact.update({
        where: { id: c.id },
        data: { enrichAttempts: { increment: 1 }, enrichedAt: new Date() },
      });

      if (Object.keys(data).length) {
        const found = Object.keys(data).join(" + ");
        const sourceUrl = websiteFallbackUsed
          ? site
          : extracted?.sourceUrl?.startsWith("http")
            ? extracted.sourceUrl.slice(0, 300)
            : null;
        await db.contact.update({
          where: { id: c.id },
          data: {
            ...data,
            score: Math.min(100, c.score + 5),
            notes: sourceUrl
              ? `${c.notes || ""}\nAutopilot enrichment: ${found}${websiteFallbackUsed ? " (from their website)" : ` (from ${sourceUrl})`}`.slice(0, 800)
              : c.notes,
          },
        });
        await db.activity.create({
          data: {
            type: "ENRICHED",
            content: `Autopilot enrichment found: ${found}${websiteFallbackUsed ? " (from their own website)" : sourceUrl ? ` (source: ${sourceUrl})` : ""}`,
            contactId: c.id,
          },
        });
        result.enriched++;

        // THE LOOP CLOSER: a NEW lead that just got its first contact channel
        // is automatically pushed into the Auto Outreach engine.
        if (c.status === "NEW") {
          const enroll = await enrollAutoOutreach([c.id], "Enrichment");
          result.enrolled += enroll.enrolled;
        }
      } else {
        result.skipped++;
      }

      // small gap between prospects keeps search + AI usage human-paced
      await new Promise((r) => setTimeout(r, 900));
    }

    result.note = `${result.enriched} enriched, ${result.skipped} skipped, ${result.enrolled} auto-enrolled into outreach`;
    if (result.enriched > 0) {
      await db.notification.create({
        data: {
          type: "SYSTEM",
          title: `Autopilot enriched ${result.enriched} lead${result.enriched > 1 ? "s" : ""}`,
          body: result.enrolled > 0
            ? `${result.note}. Newly enriched leads were pushed into Auto Outreach automatically.`
            : result.note,
        },
      });
    }
    return result;
  } finally {
    globalEnrich.__crmEnrichRunning = false;
  }
}

/** Status snapshot for the Settings / API consumers. */
export async function enrichmentStatus() {
  const s = await getSettings();
  const [missingBoth, missingEmail, missingPhone, enrichedTotal] = await Promise.all([
    db.contact.count({
      where: {
        status: { not: "LOST" },
        doNotContact: false,
        AND: [{ OR: [{ email: null }, { email: "" }] }, { OR: [{ phone: null }, { phone: "" }] }, { enrichAttempts: { lt: 3 } }],
      },
    }),
    db.contact.count({ where: { OR: [{ email: null }, { email: "" }], phone: { not: null }, status: { not: "LOST" } } }),
    db.contact.count({ where: { OR: [{ phone: null }, { phone: "" }], email: { not: null }, status: { not: "LOST" } } }),
    db.contact.count({ where: { enrichedAt: { not: null } } }),
  ]);
  return {
    enabled: s.autoEnrichEnabled,
    perTick: s.autoEnrichPerTick,
    pending: missingBoth,
    missingEmailOnly: missingEmail,
    missingPhoneOnly: missingPhone,
    enrichedTotal,
    running: Boolean(globalEnrich.__crmEnrichRunning),
  };
}
