import { db } from "@/lib/db";
import { aiChat, AiMessage, extractJson } from "@/lib/ai-router";
import ZAI from "z-ai-web-dev-sdk";
import { enrollAutoOutreach } from "@/lib/automations";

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
      const zai = await ZAI.create();
      const result = await zai.functions.invoke("web_search", { query, num });
      if (result?.length) {
        return result.map((r) => ({ name: r.name || "", url: r.url || "", snippet: r.snippet || "" }));
      }
    } catch {
      // retry after a short backoff
    }
    await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
  }
  return [];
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

      if (!collected.length) {
        await db.contact.update({ where: { id: c.id }, data: { enrichAttempts: { increment: 1 }, enrichedAt: new Date() } });
        result.skipped++;
        continue;
      }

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

      let extracted: EnrichItem | null = null;
      for (let attempt = 0; attempt < 2 && !extracted; attempt++) {
        const routed = await aiChat(messages, { temperature: 0.1, maxTokens: 700 });
        if (routed.ok) {
          const parsed = extractJson<EnrichItem>(routed.content);
          if (parsed) extracted = parsed;
        }
      }

      const data: Record<string, string> = {};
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

      await db.contact.update({
        where: { id: c.id },
        data: { enrichAttempts: { increment: 1 }, enrichedAt: new Date() },
      });

      if (Object.keys(data).length) {
        const found = Object.keys(data).join(" + ");
        const sourceUrl = extracted?.sourceUrl?.startsWith("http") ? extracted.sourceUrl.slice(0, 300) : null;
        await db.contact.update({
          where: { id: c.id },
          data: {
            ...data,
            score: Math.min(100, c.score + 5),
            notes: sourceUrl
              ? `${c.notes || ""}\nAutopilot enrichment: ${found} (from ${sourceUrl})`.slice(0, 800)
              : c.notes,
          },
        });
        await db.activity.create({
          data: {
            type: "ENRICHED",
            content: `Autopilot enrichment found: ${found}${sourceUrl ? ` (source: ${sourceUrl})` : ""}`,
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
