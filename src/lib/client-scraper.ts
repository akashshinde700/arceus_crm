import { db } from "@/lib/db";
import { webSearch } from "@/lib/web-search";
import { aiChat, extractJson, type AiMessage } from "@/lib/ai-router";
import { scrapeLeads } from "@/lib/lead-scraper";
import { noteClientHuntFailure, noteClientHuntSuccess } from "@/lib/autopilot-health";
import { isSafeExternalUrl } from "@/lib/security";

/**
 * Lead-gen agency engine.
 *
 * 1. takeAnyBusinessWebsite -> deep scrape (direct pages + search-index fallback)
 * 2. AI understands the business model, target audience and builds an ICP
 *    (ideal customer profile) + ready-to-send outreach templates
 * 3. huntForClient() finds PROSPECT BUSINESSES (the client's future customers)
 *    using the ICP and imports them into the CRM tagged to the client
 * 4. outreach goes out on the client's behalf (their name / their pitch)
 */

interface PageFetchResult {
  url: string;
  ok: boolean;
  text: string;
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/** Optional Obscura sidecar fallback when `OBSCURA_FETCH_URL` is configured for JS-rendered SPAs. */
async function fetchViaObscuraSidecar(url: string): Promise<string | null> {
  const endpoint = process.env.OBSCURA_FETCH_URL?.trim();
  if (!endpoint || !isSafeExternalUrl(url)) return null;
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { text?: string; html?: string } | null;
    const raw = data?.text || (data?.html ? stripHtml(data.html) : "");
    return raw ? raw.slice(0, 5000) : null;
  } catch {
    return null;
  }
}

/** Direct-fetch the site's key pages (best effort - many hosts block bots; that's fine). */
async function fetchSitePages(website: string): Promise<PageFetchResult[]> {
  if (!isSafeExternalUrl(website)) return [];
  const base = website.replace(/\/+$/, "");
  const paths = ["", "/contact", "/contact-us", "/about", "/about-us", "/services"];
  const results = await Promise.allSettled(
    paths.map(async (p) => {
      const url = `${base}${p}`;
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml",
        },
        signal: AbortSignal.timeout(8000),
        redirect: "follow",
      });
      if (!res.ok) {
        const rendered = await fetchViaObscuraSidecar(url);
        return rendered ? { url, ok: true, text: rendered } : { url, ok: false, text: "" };
      }
      const html = await res.text();
      let text = stripHtml(html);
      if (text.length < 180) {
        const rendered = await fetchViaObscuraSidecar(url);
        if (rendered && rendered.length > text.length) text = rendered;
      }
      return { url, ok: true, text: text.slice(0, 5000) };
    })
  );
  return results.map((r) => (r.status === "fulfilled" ? r.value : { url: "(failed)", ok: false, text: "" }));
}

function brandFromWebsite(website: string): string {
  try {
    const host = new URL(website.startsWith("http") ? website : `https://${website}`).hostname.replace(/^www\./, "");
    const core = host.split(".").slice(0, -1).join(" ") || host;
    return core.replace(/[-_]/g, " ").trim() || host;
  } catch {
    return website.replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[./]/).slice(0, 2).join(" ");
  }
}

function domainFromWebsite(website: string): string {
  try {
    return new URL(website.startsWith("http") ? website : `https://${website}`).hostname.replace(/^www\./, "");
  } catch {
    return website.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  }
}

/** Search-index fallback: works even when the site itself blocks direct fetching. */
async function searchSiteData(website: string): Promise<{ snippets: string[]; sources: string[] }> {
  const domain = domainFromWebsite(website);
  const brand = brandFromWebsite(website);
  const queries = [
    `site:${domain}`,
    `${domain}`,
    `"${brand}" contact email phone address`,
    `"${brand}" services products company`,
    `"${brand}" about founder team`,
  ];
  const snippets: string[] = [];
  const sources: string[] = [];
  for (const q of queries) {
    try {
      const result = await webSearch(q, 8);
      for (const r of result) {
        if (r?.snippet) snippets.push(`${r.name || ""} (${r.url || ""}): ${r.snippet}`);
        if (r?.url && !sources.includes(r.url)) sources.push(r.url);
      }
    } catch {
      // single query failing is fine
    }
  }
  return { snippets: snippets.slice(0, 60), sources: sources.slice(0, 40) };
}

export interface ClientUnderstanding {
  name?: string;
  about?: string;
  businessModel?: string;
  targetAudience?: string;
  icpBusinessTypes?: string[];
  icpLocations?: string[];
  pitchAngle?: string;
  senderName?: string;
  emailSubject?: string;
  emailBody?: string;
  waBody?: string;
}

const UNDERSTAND_SYSTEM =
  "You are a sharp business analyst helping a lead-generation agency. Return ONLY valid JSON, no commentary, no markdown fences.";

/** Understand a client's business from scraped page text + search snippets. */
async function understandClient(website: string, pageTexts: PageFetchResult[], snippets: string[]): Promise<ClientUnderstanding> {
  const pages = pageTexts
    .filter((p) => p.ok && p.text)
    .map((p) => `--- PAGE ${p.url} ---\n${p.text}`)
    .join("\n\n")
    .slice(0, 14000);
  const search = snippets.slice(0, 45).join("\n").slice(0, 8000);

  const prompt: AiMessage[] = [
    { role: "system", content: UNDERSTAND_SYSTEM },
    {
      role: "user",
      content: `A lead-generation agency has a NEW CLIENT. Below is everything scraped from the client's website (page text + live search snippets).

Analyze it and produce a JSON object with EXACTLY these keys:
{
 "name": "company name",
 "about": "2-3 sentence summary of what the company does",
 "businessModel": "what products/services they sell and how they make money (SaaS subscription / one-time projects / hardware sales etc.)",
 "targetAudience": "who buys from them - their actual customers",
 "icpBusinessTypes": ["4 to 8 prospect business types that would BUY their product - each 2 to 6 words, e.g. 'child therapy centers', 'speech therapy clinics'"],
 "icpLocations": ["3 to 5 Indian cities/regions where such prospects are dense"],
 "pitchAngle": "one short paragraph - how to pitch their product to a prospect business",
 "senderName": "best sender display name for outreach (founder/owner name if found, else company name)",
 "emailSubject": "short prospecting email subject mentioning their product",
 "emailBody": "80-130 word prospecting email in simple warm Indian English. Use {{name}} for prospect person, {{company}} for prospect company, {{city}} for prospect city. Introduce the client's product, one concrete benefit, end with a soft question about their requirement. Sign off as the senderName with the company name. NEVER invent prices, discounts or fake client counts.",
 "waBody": "40-70 word WhatsApp version of the same pitch using {{name}} and {{company}}. End with a question. No prices."
}

Rules: only use facts present in the scraped data - do not invent contact details, prices or awards. If some field cannot be determined, give your best inference from the evidence but never fabricate specific numbers.

--- CLIENT WEBSITE: ${website} ---
${pages || "(direct page fetch was blocked - rely on search snippets below)"}

--- LIVE SEARCH SNIPPETS ---
${search || "(none)"}

Respond with JSON only.`,
    },
  ];

  for (let attempt = 0; attempt < 2; attempt++) {
    const routed = await aiChat(prompt, { temperature: 0.3, maxTokens: 2400 });
    if (routed.ok) {
      const parsed = extractJson<ClientUnderstanding>(routed.content);
      if (parsed?.name || parsed?.about) return parsed;
    }
  }
  return {};
}

/** Scrape + understand a client's website, then persist the profile. Never throws. */
export async function runClientScrape(clientId: string): Promise<{ ok: boolean; note: string }> {
  const client = await db.clientProfile.findUnique({ where: { id: clientId } });
  if (!client) return { ok: false, note: "Client not found" };

  await db.clientProfile.update({ where: { id: clientId }, data: { scrapeStatus: "RUNNING", scrapeNote: null } });

  try {
    const website = client.website.startsWith("http") ? client.website : `https://${client.website}`;
    const [pageTexts, searchData] = await Promise.all([fetchSitePages(website), searchSiteData(website)]);

    const gotPages = pageTexts.some((p) => p.ok && p.text.length > 200);
    const gotSearch = searchData.snippets.length > 0;
    if (!gotPages && !gotSearch) {
      await db.clientProfile.update({
        where: { id: clientId },
        data: { scrapeStatus: "FAILED", scrapeNote: "Website unreachable and search index empty - check the URL." },
      });
      return { ok: false, note: "no data" };
    }

    const u = await understandClient(website, pageTexts, searchData.snippets);

    await db.clientProfile.update({
      where: { id: clientId },
      data: {
        name: u.name?.trim() || client.name,
        about: u.about || client.about,
        businessModel: u.businessModel || client.businessModel,
        targetAudience: u.targetAudience || client.targetAudience,
        icpBusinessTypes: (u.icpBusinessTypes || []).length ? u.icpBusinessTypes!.join(", ") : client.icpBusinessTypes,
        icpLocations: (u.icpLocations || []).length ? u.icpLocations!.join(", ") : client.icpLocations,
        pitchAngle: u.pitchAngle || client.pitchAngle,
        senderName: u.senderName || client.senderName || client.contactName || client.name,
        emailSubject: u.emailSubject || client.emailSubject,
        emailBody: u.emailBody || client.emailBody,
        waBody: u.waBody || client.waBody,
        scrapeStatus: "READY",
        scrapeNote: gotPages
          ? `Scraped ${pageTexts.filter((p) => p.ok && p.text).length} website pages${gotSearch ? ` + ${searchData.snippets.length} search snippets` : ""}.`
          : `Website blocked direct fetching - used ${searchData.snippets.length} live search snippets (${searchData.sources.length} sources).`,
      },
    });
    return { ok: true, note: "ready" };
  } catch (e) {
    await db.clientProfile.update({
      where: { id: clientId },
      data: { scrapeStatus: "FAILED", scrapeNote: e instanceof Error ? e.message.slice(0, 300) : "Scrape failed" },
    });
    return { ok: false, note: "failed" };
  }
}

export interface ClientHuntParams {
  location?: string;
  count?: number;
  minScore?: number;
  trigger?: "MANUAL" | "AUTO";
}

function clientTag(name: string): string {
  return `client:${name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40)}`;
}

/**
 * Start a "find customers" hunt for a client. Returns immediately with the
 * hunt row id - the heavy work runs in the background (UI polls the hunt).
 */
export async function startClientHunt(clientId: string, params: ClientHuntParams): Promise<{ ok: boolean; huntId?: string; error?: string }> {
  const client = await db.clientProfile.findUnique({ where: { id: clientId } });
  if (!client) return { ok: false, error: "Client not found" };

  const icpTypes = client.icpBusinessTypes.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 6);
  if (!icpTypes.length) return { ok: false, error: "No ICP business types yet - let the AI understand the website first (Overview tab)." };

  const hunt = await db.clientHunt.create({
    data: { clientId, location: params.location || client.icpLocations.split(",")[0]?.trim() || null, trigger: params.trigger || "MANUAL" },
  });

  executeHunt(hunt.id, client.id, icpTypes, params).catch(() => {});
  return { ok: true, huntId: hunt.id };
}

/** The heavy hunt work - runs in the background, updates the ClientHunt row. */
async function executeHunt(huntId: string, clientId: string, icpTypes: string[], params: ClientHuntParams): Promise<void> {
  const client = await db.clientProfile.findUnique({ where: { id: clientId } });
  if (!client) return;

  try {
    const location = (params.location || client.icpLocations.split(",")[0] || "India").trim();
    const [city, state] = location.includes(",") ? location.split(",").map((s) => s.trim()) : [location, ""];

    const result = await scrapeLeads({
      businessTypes: icpTypes,
      city,
      state: state || undefined,
      country: "India",
      count: Math.max(1, Math.min(30, Number(params.count) || 10)),
      minScore: Math.max(0, Math.min(100, Number(params.minScore) || 55)),
      hint: client.pitchAngle || client.about ? `Prospects that would buy: ${client.name} - ${client.about || client.businessModel || ""}` : undefined,
    });

    // Import as prospects linked to the client (NO Arceus auto-outreach here)
    const tag = clientTag(client.name);
    let imported = 0;
    for (const l of result.leads) {
      const contact = await db.contact.create({
        data: {
          name: l.contactPerson || l.company || l.name,
          email: l.email || null,
          phone: l.phone || l.whatsapp || null,
          company: l.company || l.name,
          position: null,
          source: "SCRAPER",
          status: "NEW",
          tags: `${tag},prospect`,
          city: l.city || city || null,
          address: [l.address, l.area].filter(Boolean).join(", ") || null,
          website: l.website || null,
          rating: l.score >= 80 ? 4 : 3,
          score: l.score,
          notes: `Hunted for client "${client.name}" - ${l.reason || "ICP match"}.${l.sourceUrl ? `\nSource: ${l.sourceUrl}` : ""}`,
          clientId: client.id,
        },
      });
      await db.activity.create({
        data: { type: "CREATED", content: `Prospect hunted for client ${client.name} - ${contact.name}`, contactId: contact.id },
      });
      imported++;
    }

    await db.clientHunt.update({
      where: { id: huntId },
      data: {
        status: "DONE",
        found: result.leads.length,
        imported,
        queries: JSON.stringify(result.queries),
        results: JSON.stringify({ note: result.note, reliability: result.reliability, leads: result.leads }),
        finishedAt: new Date(),
      },
    });
    await db.clientProfile.update({ where: { id: clientId }, data: { lastHuntAt: new Date() } });
    await noteClientHuntSuccess(clientId);
    await db.notification.create({
      data: {
        type: "SYSTEM",
        title: `Client hunt done - ${client.name}`,
        body: `${imported} prospects imported (${result.leads.length} found) for "${location}".${result.note ? ` Note: ${result.note}` : ""}`,
      },
    });

    // Auto-enrich: give the fresh prospects real email/phone/website details
    // (best effort, background - a failure here never fails the hunt).
    try {
      const enrichResult = await enrichClientProspects(clientId, { limit: Math.min(imported, 12) });
      await db.notification.create({
        data: {
          type: "SYSTEM",
          title: `Prospect enrichment done - ${client.name}`,
          body: enrichResult.note,
        },
      });
    } catch {
      // enrichment is optional sugar
    }
  } catch (e) {
    await db.clientHunt.update({
      where: { id: huntId },
      data: { status: "FAILED", error: e instanceof Error ? e.message.slice(0, 300) : "Hunt failed", finishedAt: new Date() },
    });
    // self-healing: 3 consecutive failed hunts switch the client's auto-hunt off
    await noteClientHuntFailure(clientId, client?.name || "", e instanceof Error ? e.message : "Hunt failed");
  }
}

/* ------------------------------------------------------------------ */
/* Prospect enrichment: give hunted prospects REAL contact details.    */
/* Hunted prospects sometimes come back without email/phone (search    */
/* snippets were thin). For each such prospect we search the web for   */
/* the business's own contact info and fill in the blanks - ONLY from  */
/* evidence, never invented.                                           */
/* ------------------------------------------------------------------ */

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

/**
 * Enrich the client's prospects that are missing contact details.
 * Runs a small web search per prospect + strict AI extraction.
 */
export async function enrichClientProspects(
  clientId: string,
  opts?: { limit?: number }
): Promise<{ checked: number; enriched: number; skipped: number; note: string }> {
  const client = await db.clientProfile.findUnique({ where: { id: clientId } });
  if (!client) return { checked: 0, enriched: 0, skipped: 0, note: "Client not found" };

  const limit = Math.max(1, Math.min(20, Number(opts?.limit) || 10));
  const targets = await db.contact.findMany({
    where: { clientId },
    orderBy: [{ score: "desc" }, { createdAt: "desc" }],
  });
  const need = targets
    .filter((c) => !c.email || !c.phone)
    .slice(0, limit);

  let enriched = 0;
  let skipped = 0;

  for (const c of need) {
    const brand = (c.company || c.name || "").trim();
    if (!brand) {
      skipped++;
      continue;
    }
    const city = c.city || client.icpLocations.split(",")[0]?.trim() || "India";
    const queries = [
      `"${brand}" ${city} contact email phone`,
      `"${brand}" ${city} address website`,
    ];

    // gather snippets (chunk of 1 per prospect, spaced)
    const collected: { name: string; url: string; snippet: string }[] = [];
    for (const q of queries) {
      const items = await enrichSearch(q);
      collected.push(...items.slice(0, 8));
      if (collected.length >= 12) break;
      await new Promise((r) => setTimeout(r, 800));
    }

    if (!collected.length) {
      skipped++;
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
        content: `Find the PUBLIC business contact details of this business (a ${client.icpBusinessTypes.split(",")[0]?.trim() || "local business"}):
Business: ${brand}
City: ${city}
Address so far: ${c.address || "unknown"}

Rules:
- Extract email / phone / website / address ONLY when they clearly belong to THIS business in the results.
- Ignore phone numbers belonging to other businesses, aggregators' hotlines (JustDial/Practo generic numbers) or customer-care numbers of unrelated brands.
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

    if (!extracted) {
      skipped++;
      continue;
    }

    const email = isPlausibleEmail(extracted.email) ? extracted.email.trim().toLowerCase() : null;
    const phone = isPlausiblePhone(extracted.phone) ? extracted.phone.trim() : null;
    const website =
      extracted.website && extracted.website.startsWith("http")
        ? extracted.website.slice(0, 200)
        : null;
    const address =
      extracted.address && extracted.address.length > 6 && !c.address
        ? extracted.address.slice(0, 240)
        : null;
    const sourceUrl =
      extracted.sourceUrl && extracted.sourceUrl.startsWith("http") ? extracted.sourceUrl.slice(0, 300) : null;

    const data: Record<string, string> = {};
    if (email && !c.email) data.email = email;
    if (phone && !c.phone) data.phone = phone;
    if (website && !c.website) data.website = website;
    if (address) data.address = address;

    if (Object.keys(data).length) {
      const newNote = sourceUrl ? `${c.notes || ""}\nEnriched from: ${sourceUrl}`.slice(0, 800) : c.notes;
      await db.contact.update({
        where: { id: c.id },
        data: { ...data, ...(newNote && newNote !== c.notes ? { notes: newNote } : {}) },
      });
      await db.activity.create({
        data: {
          type: "ENRICHED",
          content: `Contact enriched for ${c.name}: ${[
            data.email ? "email" : "",
            data.phone ? "phone" : "",
            data.website ? "website" : "",
          ].filter(Boolean).join(" + ") || "details"} found for client ${client.name}`,
          contactId: c.id,
        },
      });
      enriched++;
    } else {
      skipped++;
    }

    await new Promise((r) => setTimeout(r, 600));
  }

  return {
    checked: need.length,
    enriched,
    skipped,
    note: `${enriched}/${need.length} prospects enriched with verified contact details`,
  };
}
