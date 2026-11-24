import { db } from "@/lib/db";
import ZAI from "z-ai-web-dev-sdk";
import { aiChat, extractJson, type AiMessage } from "@/lib/ai-router";

/**
 * Team Lead Scraper (Round 7 -> Round 8: hierarchy + bulletproof).
 *
 * Any team member can scrape leads with a full location hierarchy:
 *   Country -> State -> District -> City -> Area/Locality -> Pin code
 * plus deep filters:
 *   - business types (chips + custom)
 *   - lead type (manufacturer / dealer / distributor / wholesaler / retailer / exporter / service)
 *   - business size (MSME / medium / large / enterprise)
 *   - must have phone / email / website
 *   - min score + count
 *
 * RELIABILITY CONTRACT ("scraping must never fail unexpectedly"):
 *   1. Every web search is retried (2 retries, backoff) and searches run in
 *      small chunks (2 at a time with a gap) so search rate-limits (429)
 *      never kill the job.
 *   2. Failed queries are skipped - successful ones still feed the extraction.
 *   3. AI extraction is retried once; the AI router itself already falls back
 *      across 5 providers (SDK -> GLM -> Gemini -> NVIDIA -> Claude).
 *   4. If live search yields nothing usable, an AI-knowledge prospect pass runs
 *      (clearly flagged) so the user ALWAYS gets results to look at.
 *   5. scrapeLeads() itself never throws - worst case it returns a calm,
 *      explanatory empty result instead of a 500.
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
  district?: string;
  state?: string;
  country?: string;
  pincode?: string;
  businessType?: string;
  leadType?: string;
  businessSize?: string;
  website?: string;
  sourceUrl?: string;
  score: number; // 0-100
  reason: string;
}

export interface ScrapeParams {
  businessTypes?: string[];
  country?: string;
  state?: string;
  district?: string;
  city?: string;
  area?: string;
  pincode?: string;
  leadType?: string;
  businessSize?: string;
  count?: number;
  hasPhone?: boolean;
  hasEmail?: boolean;
  hasWebsite?: boolean;
  minScore?: number;
  hint?: string;
}

export interface ScrapeResult {
  leads: ScrapedLead[];
  queries: string[];
  provider: string;
  usedSearch: boolean;
  droppedCount: number;
  reliability: {
    searchesPlanned: number;
    searchesSucceeded: number;
    extractionOk: boolean;
    usedFallback: boolean;
  };
  note?: string;
}

interface SearchItem {
  url: string;
  name: string;
  snippet: string;
  host_name: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Single web search call. Never throws - returns [] on failure. */
async function webSearchOnce(query: string, num = 8): Promise<SearchItem[]> {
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

/** Search with retries + backoff so one rate-limit blip never kills a query. */
async function webSearchResilient(query: string, num = 8, retries = 2): Promise<SearchItem[]> {
  let items = await webSearchOnce(query, num);
  for (let attempt = 0; attempt < retries && items.length === 0; attempt++) {
    await sleep(1200 * (attempt + 1)); // 1.2s, 2.4s backoff
    items = await webSearchOnce(query, num);
  }
  return items;
}

/**
 * Run searches in small chunks (2 concurrent + 500ms gap between chunks).
 * Keeps us well under search rate limits while staying reasonably fast.
 */
async function runSearches(queries: string[]): Promise<{ results: SearchItem[]; succeeded: number }> {
  const results: SearchItem[] = [];
  let succeeded = 0;
  const CHUNK = 2;
  for (let i = 0; i < queries.length; i += CHUNK) {
    const chunk = queries.slice(i, i + CHUNK);
    const settled = await Promise.allSettled(chunk.map((q) => webSearchResilient(q)));
    for (const s of settled) {
      if (s.status === "fulfilled" && s.value.length > 0) {
        results.push(...s.value);
        succeeded++;
      }
    }
    if (i + CHUNK < queries.length) await sleep(500);
  }
  return { results, succeeded };
}

/** Fallback business types (Arceus India = packaging machinery buyers) */
const DEFAULT_BUSINESS_TYPES = [
  "food & snacks manufacturers",
  "spice mills & masala packers",
  "pharma packaging units",
  "FMCG co-packers",
];

export const LEAD_TYPES = [
  "manufacturer",
  "dealer",
  "distributor",
  "wholesaler",
  "retailer",
  "exporter",
  "service provider",
] as const;

export const BUSINESS_SIZES = [
  { key: "msme", label: "Micro / Small (MSME)", query: "MSME small scale" },
  { key: "medium", label: "Medium", query: "mid-size" },
  { key: "large", label: "Large", query: "large" },
  { key: "enterprise", label: "Enterprise", query: "enterprise" },
] as const;

function buildQueries(p: {
  businessTypes: string[];
  country: string;
  state: string;
  district: string;
  city: string;
  area: string;
  pincode: string;
  leadType: string;
  businessSize: string;
  hint: string;
}): string[] {
  const queries: string[] = [];
  const btSuffix = [p.leadType, p.businessSize].filter(Boolean).join(" ");
  const place = [p.area, p.city, p.district, p.state].filter(Boolean).join(", ");
  const full = [place, p.pincode, p.country].filter(Boolean).join(" ");

  for (const bt of p.businessTypes) {
    const target = btSuffix ? `${bt} ${btSuffix}` : bt;
    // precise area/pin code targeting
    if (p.pincode || p.area) {
      queries.push(`${target} ${place} ${p.pincode} ${p.country} contact phone email`);
      queries.push(`${target} near ${p.area || p.pincode} ${p.city || p.district || p.state} owner mobile number`);
    } else {
      queries.push(`${target} ${place || p.country} contact phone email`);
    }
    // directory flavoured (IndiaMART / JustDial / trade directories)
    queries.push(`${target} ${p.pincode ? p.pincode + " " : ""}${p.city || p.district || p.state || ""} ${p.country} IndiaMART JustDial listing`);
    // state level association / MSME directory
    if (p.state && !p.area && !p.pincode) {
      queries.push(`${bt} ${btSuffix} ${p.state} MSME industry directory contact list`);
    }
  }

  if (p.hint) {
    queries.push(`${p.hint} ${[place, p.pincode, p.country].filter(Boolean).join(" ")} contact details`);
  }
  if (!p.businessTypes.length) {
    queries.push(`manufacturing companies ${full} contact list`);
    queries.push(`small scale industries ${full} directory phone email`);
  }

  // dedupe + cap (keep within rate-limit budget)
  return Array.from(new Set(queries.map((q) => q.replace(/\s+/g, " ").trim()))).slice(0, 10);
}

export async function scrapeLeads(opts: ScrapeParams): Promise<ScrapeResult> {
  const count = Math.max(1, Math.min(50, Number(opts.count) || 12));
  const businessTypes = (opts.businessTypes || [])
    .map((b) => String(b).trim())
    .filter(Boolean)
    .slice(0, 6);
  const country = opts.country?.trim() || "India";
  const state = opts.state?.trim() || "";
  const district = opts.district?.trim() || "";
  const city = opts.city?.trim() || "";
  const area = opts.area?.trim() || "";
  const pincode = opts.pincode?.replace(/\D/g, "").slice(0, 6) || "";
  const leadType = opts.leadType?.trim() || "";
  const sizeMeta = BUSINESS_SIZES.find((s) => s.key === opts.businessSize);
  const businessSize = sizeMeta?.query || "";
  const hint = opts.hint?.trim() || "";
  const minScore = Math.max(0, Math.min(100, Number(opts.minScore) || 0));
  const needPhone = Boolean(opts.hasPhone);
  const needEmail = Boolean(opts.hasEmail);
  const needWebsite = Boolean(opts.hasWebsite);

  const effectiveTypes = businessTypes.length ? businessTypes : DEFAULT_BUSINESS_TYPES;
  const queries = buildQueries({
    businessTypes: effectiveTypes,
    country,
    state,
    district,
    city,
    area,
    pincode,
    leadType,
    businessSize,
    hint,
  });

  // ---- Step 1: resilient live web search (chunked, retried) ----
  const { results: searchResults, succeeded } = await runSearches(queries);
  const usedSearch = searchResults.length > 0;

  const systemPrompt =
    "You are a meticulous B2B lead scraping assistant for local business data. Return ONLY valid JSON, no commentary. Lead objects must follow the schema: " +
    '{"name": string (business name), "company": string|null, "contactPerson": string|null, "email": string|null, "phone": string|null, "whatsapp": string|null, "address": string|null, "area": string|null (locality/industrial area), "city": string|null, "district": string|null, "state": string|null, "country": string|null, "pincode": string|null, "businessType": string|null, "leadType": string|null (manufacturer/dealer/distributor/wholesaler/retailer/exporter/service provider), "businessSize": string|null, "website": string|null, "sourceUrl": string|null, "score": number, "reason": string}. ' +
    "score = 60-100 relevance. reason = one short sentence. Extract contact details ONLY when present in the results - NEVER invent emails, phone numbers, websites or pincodes.";

  let rawLeads: ScrapedLead[] = [];
  let extractionOk = false;

  const locationSpec = [
    area ? `- Area/locality: ${area}` : "",
    city ? `- City: ${city}` : "",
    district ? `- District: ${district}` : "",
    state ? `- State: ${state}` : "",
    pincode ? `- Pin code: ${pincode} (only leads plausibly inside or serving this pin code zone)` : "",
    country ? `- Country: ${country}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  if (usedSearch) {
    const digest = searchResults
      .slice(0, 48)
      .map((r, i) => `[${i + 1}] ${r.name}\nURL: ${r.url}\nHost: ${r.host_name}\n${r.snippet}`)
      .join("\n\n");
    const step2: AiMessage[] = [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: `Below are live web search results. Extract up to ${Math.min(Math.ceil(count * 1.5), 14)} DISTINCT business leads matching:
- Business types wanted: ${effectiveTypes.join(", ")}
${leadType ? `- Lead type: ONLY ${leadType}s (skip anything else)\n` : ""}${businessSize ? `- Business size: ${businessSize}\n` : ""}
${locationSpec}
${hint ? `- Extra hint: ${hint}\n` : ""}
If a lead has no email/phone/website in the snippet, still include it but leave those fields null (the user can filter later).

--- SEARCH RESULTS ---
${digest}

Respond with JSON only: {"leads": [ ... ]}`,
      },
    ];

    // extraction with 1 retry - provider chain + retry = very unlikely to fail.
    // maxTokens raised (4096): large digests (up to 48 snippets) produce big JSON
    // outputs; at the old 2048 limit the JSON got truncated and extraction
    // silently failed -> fallback prospects polluted real results.
    for (let attempt = 0; attempt < 2 && !extractionOk; attempt++) {
      const routed = await aiChat(attempt === 0 ? step2 : step2.map((m) => ({ ...m })), { temperature: 0.2, maxTokens: 4096 });
      if (routed.ok) {
        const parsed = extractJson<{ leads?: ScrapedLead[] }>(routed.content);
        if (parsed?.leads?.length) {
          rawLeads = parsed.leads;
          extractionOk = true;
        }
      }
    }
  }

  // Fallback: AI-knowledge prospects (clearly flagged, no invented contacts)
  let usedFallback = false;
  if (rawLeads.length < 3) {
    usedFallback = true;
    const step3: AiMessage[] = [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: `No usable web results were found. Generate ${count} realistic PROSPECT businesses matching:
- Business types: ${effectiveTypes.join(", ")}
${leadType ? `- Lead type: ${leadType}\n` : ""}${businessSize ? `- Business size: ${businessSize}\n` : ""}
${locationSpec}
Use real industrial areas / market names / clusters known for these businesses${country === "India" ? " in India" : ` in ${country}`}. Invent NO emails or phone numbers (leave null). In "reason" clearly say "Directory prospect - verify details before outreach". Set sourceUrl null.

Respond with JSON only: {"leads": [ ... ]}`,
      },
    ];
    for (let attempt = 0; attempt < 2 && rawLeads.length < 3; attempt++) {
      const routed3 = await aiChat(step3);
      if (routed3.ok) {
        const parsed = extractJson<{ leads?: ScrapedLead[] }>(routed3.content);
        if (parsed?.leads?.length) rawLeads = rawLeads.concat(parsed.leads);
      }
    }
  }

  // ---- Step 2: sanitize + filters + dedupe ----
  // Deeper dedupe: phone is matched on the LAST 10 DIGITS (so +91/0 prefixes
  // and formatting variants can't sneak a duplicate through), websites are
  // matched on the bare DOMAIN, and company+city on a normalized key. The
  // same business should never be imported twice, no matter which channel
  // or hunt found it.
  const existing = await db.contact.findMany({
    select: { phone: true, email: true, website: true, company: true, name: true, city: true },
  });
  const normDigits = (p?: string | null) => (p ? p.replace(/\D/g, "") : "");
  const last10 = (p?: string | null) => {
    const d = normDigits(p);
    return d.length >= 10 ? d.slice(-10) : d;
  };
  const domainOf = (w?: string | null) => {
    if (!w) return null;
    try {
      return new URL(w.startsWith("http") ? w : `https://${w}`).hostname.replace(/^www\./, "").toLowerCase();
    } catch {
      const bare = w.replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[\/?#]/)[0].toLowerCase();
      return bare.includes(".") ? bare : null;
    }
  };
  const normKey = (s?: string | null) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

  const seenPhones = new Set(existing.map((c) => normDigits(c.phone)).filter(Boolean) as string[]);
  const seenPhones10 = new Set(existing.map((c) => last10(c.phone)).filter(Boolean) as string[]);
  const seenEmails = new Set(existing.map((c) => c.email?.toLowerCase()).filter(Boolean) as string[]);
  const seenDomains = new Set(existing.map((c) => domainOf(c.website)).filter(Boolean) as string[]);
  const seenCompanyCity = new Set(
    existing.map((c) => `${normKey(c.company || c.name)}|${normKey(c.city)}`).filter((k) => k.split("|")[0].length > 0)
  );

  const seenKeys = new Set<string>();
  const leads: ScrapedLead[] = [];
  let droppedCount = 0;

  for (const l of rawLeads) {
    if (!l || !l.name || typeof l.name !== "string") continue;
    const email = typeof l.email === "string" && l.email.includes("@") ? l.email.trim() : undefined;
    const phone = typeof l.phone === "string" && l.phone.replace(/\D/g, "").length >= 10 ? l.phone.trim() : undefined;
    const website = typeof l.website === "string" && l.website.startsWith("http") ? l.website.trim() : undefined;
    const score = Math.max(1, Math.min(100, Math.round(Number(l.score) || 60)));

    // user filters
    if (score < minScore) { droppedCount++; continue; }
    if (needPhone && !phone) { droppedCount++; continue; }
    if (needEmail && !email) { droppedCount++; continue; }
    if (needWebsite && !website) { droppedCount++; continue; }

    // CRM dedupe - phone / email / domain / company+city
    const phoneKey = normDigits(phone);
    const phone10 = last10(phone);
    const emailKey = email?.toLowerCase();
    const domain = domainOf(website);
    const companyKey = normKey(l.company || l.name);
    if (phoneKey && (seenPhones.has(phoneKey) || (phone10 && seenPhones10.has(phone10)))) { droppedCount++; continue; }
    if (emailKey && seenEmails.has(emailKey)) { droppedCount++; continue; }
    if (domain && seenDomains.has(domain)) { droppedCount++; continue; }
    const ccKey = `${companyKey}|${normKey(l.city)}`;
    if (companyKey && seenCompanyCity.has(ccKey)) { droppedCount++; continue; }

    const key = `${companyKey}|${emailKey || phoneKey || ""}`;
    if (seenKeys.has(key)) { droppedCount++; continue; }
    seenKeys.add(key);
    if (phoneKey) { seenPhones.add(phoneKey); if (phone10) seenPhones10.add(phone10); }
    if (emailKey) seenEmails.add(emailKey);
    if (domain) seenDomains.add(domain);
    if (companyKey) seenCompanyCity.add(ccKey);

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
      district: typeof l.district === "string" && l.district.trim() ? l.district.slice(0, 80) : undefined,
      state: typeof l.state === "string" && l.state.trim() ? l.state.slice(0, 80) : undefined,
      country: typeof l.country === "string" && l.country.trim() ? l.country.slice(0, 80) : undefined,
      pincode: typeof l.pincode === "string" ? l.pincode.replace(/\D/g, "").slice(0, 6) || undefined : undefined,
      businessType: typeof l.businessType === "string" && l.businessType.trim() ? l.businessType.slice(0, 80) : undefined,
      leadType: typeof l.leadType === "string" && l.leadType.trim() ? l.leadType.slice(0, 40) : undefined,
      businessSize: typeof l.businessSize === "string" && l.businessSize.trim() ? l.businessSize.slice(0, 40) : undefined,
      website,
      sourceUrl: typeof l.sourceUrl === "string" && l.sourceUrl.startsWith("http") ? l.sourceUrl.slice(0, 300) : undefined,
      score,
      reason: typeof l.reason === "string" ? l.reason.slice(0, 240) : "Relevant prospect",
    });
    if (leads.length >= count) break;
  }

  // calm notes instead of failures
  let note: string | undefined;
  if (!usedSearch) {
    note =
      "Live web search is temporarily unavailable (rate limits / network) - leads are AI-generated directory-style prospects. Verify contact details before outreach. Try again in a few minutes for live data.";
  } else if (usedFallback) {
    note = `Live search delivered enough data for ${succeeded}/${queries.length} queries but too few usable leads - directory-style prospects were added from AI knowledge. Verify these details.`;
  } else if (succeeded < queries.length) {
    note = `${succeeded}/${queries.length} searches succeeded (the rest stayed rate-limited even after retries) - results may be incomplete.`;
  }

  return {
    leads,
    queries,
    provider: usedSearch ? "live-web-search" : "ai-knowledge",
    usedSearch,
    droppedCount,
    reliability: {
      searchesPlanned: queries.length,
      searchesSucceeded: succeeded,
      extractionOk,
      usedFallback,
    },
    note,
  };
}
