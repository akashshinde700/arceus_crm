import { db } from "@/lib/db";
import ZAI from "z-ai-web-dev-sdk";
import { aiChat, extractJson, type AiMessage } from "@/lib/ai-router";

/**
 * Team Lead Scraper (Round 7).
 *
 * Any team member can scrape leads business-type wise AND location wise:
 *   - business types: pick one or many (snacks manufacturers, pharma units, hotels...)
 *   - area / locality: "Sitapura Industrial Area", "Phase II MIDC" ...
 *   - pincode: "302022" -> scrape businesses from that exact pin code zone
 *   - filters: must have phone, must have email, min score, count
 *
 * Pipeline:
 *  1. Build targeted search queries from businessTypes x (area|pincode|city)
 *     (directory flavoured: IndiaMART / JustDial / trade directories)
 *  2. Live web search for every query (z-ai-web-dev-sdk web_search)
 *  3. AI extracts structured B2B leads from the results (never invents contacts)
 *  4. Post filters (hasPhone / hasEmail / minScore) + dedupe against CRM contacts
 */

export interface ScrapedLead {
  name: string;
  company?: string;
  contactPerson?: string;
  email?: string;
  phone?: string;
  whatsapp?: string;
  address?: string;
  area?: string;
  city?: string;
  pincode?: string;
  businessType?: string;
  website?: string;
  sourceUrl?: string;
  score: number; // 0-100
  reason: string;
}

export interface ScrapeParams {
  businessTypes?: string[];
  city?: string;
  area?: string;
  pincode?: string;
  count?: number;
  hasPhone?: boolean;
  hasEmail?: boolean;
  minScore?: number;
  hint?: string;
}

export interface ScrapeResult {
  leads: ScrapedLead[];
  queries: string[];
  provider: string;
  usedSearch: boolean;
  droppedCount: number; // leads found but removed by filters/dedupe
  note?: string;
}

interface SearchItem {
  url: string;
  name: string;
  snippet: string;
  host_name: string;
}

async function webSearch(query: string, num = 8): Promise<SearchItem[]> {
  try {
    const zai = await ZAI.create();
    const result = await zai.functions.invoke("web_search", { query, num });
    return (result || []).map((r) => ({
      url: r.url,
      name: r.name,
      snippet: r.snippet || "",
      host_name: r.host_name || "",
    }));
  } catch {
    return [];
  }
}

/** Fallback business types (Arceus India = packaging machinery buyers) */
const DEFAULT_BUSINESS_TYPES = [
  "food & snacks manufacturers",
  "spice mills & masala packers",
  "pharma packaging units",
  "FMCG co-packers",
];

function buildQueries(p: {
  businessTypes: string[];
  city: string;
  area: string;
  pincode: string;
  hint: string;
}): string[] {
  const queries: string[] = [];
  const place = [p.area, p.city, p.pincode].filter(Boolean).join(" ");
  const locPhrase = place || "India";

  for (const bt of p.businessTypes) {
    if (p.pincode || p.area) {
      queries.push(`${bt} ${place} contact phone email`);
      queries.push(`${bt} near ${p.area || p.pincode} ${p.city} owner mobile number`);
    } else {
      queries.push(`${bt} ${p.city || "India"} contact phone email`);
    }
    queries.push(`${bt} ${p.pincode ? p.pincode + " " : ""}${p.city || "India"} IndiaMART JustDial listing`);
  }

  if (p.hint) {
    queries.push(`${p.hint} ${locPhrase} contact details`);
  }
  if (!p.businessTypes.length) {
    queries.push(`manufacturing companies ${locPhrase} contact list`);
    queries.push(`small scale industries ${locPhrase} directory phone email`);
  }

  // Dedupe + cap (each query = 1 web search call, keep it fast)
  return Array.from(new Set(queries.map((q) => q.replace(/\s+/g, " ").trim()))).slice(0, 8);
}

export async function scrapeLeads(opts: ScrapeParams): Promise<ScrapeResult> {
  const count = Math.max(1, Math.min(40, Number(opts.count) || 12));
  const businessTypes = (opts.businessTypes || [])
    .map((b) => String(b).trim())
    .filter(Boolean)
    .slice(0, 6);
  const city = opts.city?.trim() || "";
  const area = opts.area?.trim() || "";
  const pincode = opts.pincode?.replace(/\D/g, "").slice(0, 6) || "";
  const hint = opts.hint?.trim() || "";
  const minScore = Math.max(0, Math.min(100, Number(opts.minScore) || 0));
  const needPhone = Boolean(opts.hasPhone);
  const needEmail = Boolean(opts.hasEmail);

  const effectiveTypes = businessTypes.length ? businessTypes : DEFAULT_BUSINESS_TYPES;
  const queries = buildQueries({ businessTypes: effectiveTypes, city, area, pincode, hint });

  // ---- Step 1: live web search ----
  const searchBatches = await Promise.allSettled(queries.map((q) => webSearch(q, 8)));
  const searchResults: SearchItem[] = searchBatches.flatMap((b) => (b.status === "fulfilled" ? b.value : []));
  const usedSearch = searchResults.length > 0;

  const systemPrompt =
    "You are a meticulous B2B lead scraping assistant for Indian local business data. Return ONLY valid JSON, no commentary. Lead objects must follow the schema: " +
    '{"name": string (business name), "company": string|null, "contactPerson": string|null, "email": string|null, "phone": string|null, "whatsapp": string|null, "address": string|null, "area": string|null (locality/industrial area), "city": string|null, "pincode": string|null, "businessType": string|null, "website": string|null, "sourceUrl": string|null, "score": number, "reason": string}. ' +
    "score = 60-100 relevance. reason = one short sentence. Extract contact details ONLY when present in the results - NEVER invent emails, phone numbers or pincodes.";

  let rawLeads: ScrapedLead[] = [];

  if (usedSearch) {
    const digest = searchResults
      .slice(0, 48)
      .map((r, i) => `[${i + 1}] ${r.name}\nURL: ${r.url}\nHost: ${r.host_name}\n${r.snippet}`)
      .join("\n\n");
    const step2: AiMessage[] = [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: `Below are live web search results from India. Extract up to ${Math.ceil(count * 1.8)} DISTINCT business leads matching these filters:
- Business types wanted: ${effectiveTypes.join(", ")}
${area ? `- Area/locality: ${area}\n` : ""}${city ? `- City: ${city}\n` : ""}${pincode ? `- Pincode: ${pincode} (only leads plausibly inside or serving this pin code zone)\n` : ""}${hint ? `- Extra hint: ${hint}\n` : ""}
If a lead has no email/phone in the snippet, still include it but leave those fields null (the user can filter later).

--- SEARCH RESULTS ---
${digest}

Respond with JSON only: {"leads": [ ... ]}`,
      },
    ];
    const routed2 = await aiChat(step2);
    if (routed2.ok) {
      const parsed = extractJson<{ leads?: ScrapedLead[] }>(routed2.content);
      rawLeads = parsed?.leads || [];
    }
  }

  // Fallback: AI-knowledge prospects (clearly flagged, no invented contacts)
  if (rawLeads.length < 3) {
    const step3: AiMessage[] = [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: `No usable web results. Generate ${count} realistic PROSPECT businesses matching:
- Business types: ${effectiveTypes.join(", ")}
${area ? `- Area: ${area}\n` : ""}${city ? `- City: ${city}\n` : ""}${pincode ? `- Pincode zone: ${pincode}\n` : ""}
Use real industrial areas/market names known for these businesses in India. Invent NO emails or phone numbers (leave null). In "reason" clearly say "Directory prospect - verify details before outreach". Set sourceUrl null.

Respond with JSON only: {"leads": [ ... ]}`,
      },
    ];
    const routed3 = await aiChat(step3);
    if (routed3.ok) {
      const parsed = extractJson<{ leads?: ScrapedLead[] }>(routed3.content);
      rawLeads = rawLeads.concat(parsed?.leads || []);
    }
  }

  // ---- Step 2: sanitize + filters + dedupe ----
  const existing = await db.contact.findMany({ select: { phone: true, email: true } });
  const seenPhones = new Set(existing.map((c) => c.phone?.replace(/\D/g, "")).filter(Boolean) as string[]);
  const seenEmails = new Set(existing.map((c) => c.email?.toLowerCase()).filter(Boolean) as string[]);

  const seenKeys = new Set<string>();
  const leads: ScrapedLead[] = [];
  let droppedCount = 0;

  for (const l of rawLeads) {
    if (!l || !l.name || typeof l.name !== "string") continue;
    const email = typeof l.email === "string" && l.email.includes("@") ? l.email.trim() : undefined;
    const phone = typeof l.phone === "string" && l.phone.replace(/\D/g, "").length >= 10 ? l.phone.trim() : undefined;
    const score = Math.max(1, Math.min(100, Math.round(Number(l.score) || 60)));

    // user filters
    if (score < minScore) { droppedCount++; continue; }
    if (needPhone && !phone) { droppedCount++; continue; }
    if (needEmail && !email) { droppedCount++; continue; }

    // CRM dedupe
    const phoneKey = phone?.replace(/\D/g, "");
    const emailKey = email?.toLowerCase();
    if (phoneKey && seenPhones.has(phoneKey)) { droppedCount++; continue; }
    if (emailKey && seenEmails.has(emailKey)) { droppedCount++; continue; }

    const key = `${(l.company || l.name).toLowerCase().replace(/[^a-z0-9]/g, "")}|${emailKey || phoneKey || ""}`;
    if (seenKeys.has(key)) { droppedCount++; continue; }
    seenKeys.add(key);
    if (phoneKey) seenPhones.add(phoneKey);
    if (emailKey) seenEmails.add(emailKey);

    leads.push({
      name: l.name.slice(0, 140),
      company: typeof l.company === "string" && l.company.trim() ? l.company.slice(0, 140) : undefined,
      contactPerson: typeof l.contactPerson === "string" && l.contactPerson.trim() ? l.contactPerson.slice(0, 100) : undefined,
      email,
      phone,
      whatsapp: typeof l.whatsapp === "string" && l.whatsapp.replace(/\D/g, "").length >= 10 ? l.whatsapp.trim() : undefined,
      address: typeof l.address === "string" && l.address.trim() ? l.address.slice(0, 240) : undefined,
      area: typeof l.area === "string" && l.area.trim() ? l.area.slice(0, 120) : undefined,
      city: typeof l.city === "string" && l.city.trim() ? l.city.slice(0, 80) : undefined,
      pincode: typeof l.pincode === "string" ? l.pincode.replace(/\D/g, "").slice(0, 6) || undefined : undefined,
      businessType: typeof l.businessType === "string" && l.businessType.trim() ? l.businessType.slice(0, 80) : undefined,
      website: typeof l.website === "string" && l.website.startsWith("http") ? l.website.slice(0, 200) : undefined,
      sourceUrl: typeof l.sourceUrl === "string" && l.sourceUrl.startsWith("http") ? l.sourceUrl.slice(0, 300) : undefined,
      score,
      reason: typeof l.reason === "string" ? l.reason.slice(0, 240) : "Relevant prospect",
    });
    if (leads.length >= count) break;
  }

  return {
    leads,
    queries,
    provider: usedSearch ? "live-web-search" : "ai-knowledge",
    usedSearch,
    droppedCount,
    note: usedSearch
      ? undefined
      : "Live search returned nothing usable - leads are AI-generated directory-style prospects. Verify contact details before outreach.",
  };
}
