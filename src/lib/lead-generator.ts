import { db } from "@/lib/db";
import ZAI from "z-ai-web-dev-sdk";
import { aiChat, extractJson, type AiMessage } from "@/lib/ai-router";

/**
 * AI Lead Generator (Sellbird-style) for Arceus India.
 *
 * The CRM's business = manufacturing/supplying PACKING & PROCESSING MACHINERY
 * (filling machines, packing machines, sealing machines, conveyors, etc.).
 * The engine therefore hunts for machinery BUYERS:
 * food & snacks manufacturers, spice mills, pharma packers, FMCG co-packers,
 * dairy/beverage bottlers, chemical/cosmetic fillers, distributors & dealers.
 *
 * Pipeline:
 *  1. AI drafts search queries tuned to the machinery business + optional city/industry
 *  2. Live web search (z-ai-web-dev-sdk web_search) for each query
 *  3. AI extracts structured B2B leads from the search results
 *     (falls back to AI-knowledge-based prospect generation when search yields nothing)
 *  4. Dedupe against existing CRM contacts by phone/email
 */

export interface GeneratedLead {
  name: string;
  company?: string;
  email?: string;
  phone?: string;
  city?: string;
  industry?: string;
  interest?: string; // which machine they likely need
  sourceUrl?: string;
  score: number; // 0-100
  reason: string; // why this is relevant to the machinery business
}

export interface GenerateResult {
  leads: GeneratedLead[];
  queries: string[];
  provider: string;
  usedSearch: boolean;
  note?: string;
}

const BUSINESS_CONTEXT = `Arceus India is a manufacturer & supplier of PACKAGING and PROCESSING MACHINERY in India:
- Machines: auger/liquid/powder FILLING machines, PACKING machines, CUP SEALING machines, VACUUM packing, FFS (form-fill-seal), labeling machines, conveyors, pouch packing machines
- Buyers: food & snack manufacturers, spice mills & masala packers, pharma packaging units, FMCG co-packers, dairy & beverage bottlers, chemical/cosmetic fillers, flour mills, packaging machine dealers & distributors
- Typical ticket: INR 1.5L - 20L per machine. Good leads = businesses that produce or pack any physical product in bulk.`;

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

export async function generateLeads(opts: {
  city?: string;
  industry?: string;
  count?: number;
  queriesHint?: string;
}): Promise<GenerateResult> {
  const count = Math.max(1, Math.min(20, Number(opts.count) || 8));
  const city = opts.city?.trim() || "";
  const industry = opts.industry?.trim() || "";

  const focus = [industry ? `${industry} industry` : "", city ? `in ${city}, India` : "in India"].filter(Boolean).join(" ");

  // ---- Step 1: AI drafts targeted search queries ----
  const step1: AiMessage[] = [
    {
      role: "system",
      content:
        "You generate high-signal web search queries for B2B lead generation. Respond with valid JSON only: {\"queries\": string[]}. Max 6 queries, each under 12 words.",
    },
    {
      role: "user",
      content: `${BUSINESS_CONTEXT}\n\nGenerate ${Math.min(6, Math.max(3, Math.ceil(count / 2)))} web search queries to FIND POTENTIAL BUYER COMPANIES ${focus} for packaging machinery (companies who would need filling/packing/sealing machines). Include queries like manufacturer directories, IndiaMART/Glassdoor/company listings with contacts, and industry clusters. ${opts.queriesHint ? `User hint: ${opts.queriesHint}.` : ""} Respond JSON only.`,
    },
  ];

  const routed1 = await aiChat(step1);
  let queries: string[] = [];
  if (routed1.ok) {
    const parsed = extractJson<{ queries?: string[] }>(routed1.content);
    queries = (parsed?.queries || [])
      .filter((q) => typeof q === "string" && q.trim())
      .slice(0, 6);
  }
  if (queries.length === 0) {
    queries = [
      `packaging machine buyers contact list India`,
      industry ? `${industry} manufacturing companies ${city || "India"} contact` : `food processing companies ${city || "India"} contact`,
      city ? `snacks manufacturer ${city} phone email` : `snacks manufacturer India email`,
      `pharma packaging unit India contact directory`,
      `FMCG co-packer India contact details`,
    ];
  }

  // ---- Step 2: live web search ----
  const searchBatches = await Promise.allSettled(queries.map((q) => webSearch(q)));
  const searchResults: SearchItem[] = searchBatches.flatMap((b) => (b.status === "fulfilled" ? b.value : []));
  const usedSearch = searchResults.length > 0;

  // ---- Step 3: AI extracts structured leads ----
  const systemPrompt =
    "You are a meticulous B2B lead research assistant. Return ONLY valid JSON, no commentary. Lead objects must follow the schema: " +
    '{"name": string, "company": string|null, "email": string|null, "phone": string|null, "city": string|null, "industry": string|null, "interest": string|null, "sourceUrl": string|null, "score": number, "reason": string}. ' +
    "score = 60-100 relevance for packaging-machinery sales. reason = one short sentence. Only include leads relevant to machinery/packaging/processing businesses.";

  let rawLeads: GeneratedLead[] = [];

  if (usedSearch) {
    const digest = searchResults
      .slice(0, 40)
      .map((r, i) => `[${i + 1}] ${r.name}\nURL: ${r.url}\nHost: ${r.host_name}\n${r.snippet}`)
      .join("\n\n");
    const step2: AiMessage[] = [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: `${BUSINESS_CONTEXT}\n\nBelow are live web search results. Extract up to ${Math.ceil(count * 1.5)} DISTINCT potential buyer leads ${focus} for packaging machinery. Extract contact details ONLY when present in the results (do not invent emails/phones). Use the source URL of the result you extracted from.\n\n--- SEARCH RESULTS ---\n${digest}\n\nRespond with JSON only: {"leads": [ ... ]}`,
      },
    ];
    const routed2 = await aiChat(step2);
    if (routed2.ok) {
      const parsed = extractJson<{ leads?: GeneratedLead[] }>(routed2.content);
      rawLeads = parsed?.leads || [];
    }
  }

  // Fallback: AI-knowledge prospect generation (clearly flagged)
  if (rawLeads.length < 3) {
    const step3: AiMessage[] = [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: `${BUSINESS_CONTEXT}\n\nNo usable web results were found. Generate ${count} realistic PROSPECT companies ${focus} that would buy packaging machinery (publicly known business types, plausible generic company names, real industrial areas). Set sourceUrl to null and clearly state in "reason" that contact details need verification (e.g. "Directory prospect - verify contact details before outreach"). Invent NO emails or phone numbers.\n\nRespond with JSON only: {"leads": [ ... ]}`,
      },
    ];
    const routed3 = await aiChat(step3);
    if (routed3.ok) {
      const parsed = extractJson<{ leads?: GeneratedLead[] }>(routed3.content);
      rawLeads = rawLeads.concat(parsed?.leads || []);
    }
  }

  // ---- Step 4: sanitize + dedupe against CRM ----
  const existing = await db.contact.findMany({ select: { phone: true, email: true } });
  const seenPhones = new Set(existing.map((c) => c.phone?.replace(/\D/g, "")).filter(Boolean) as string[]);
  const seenEmails = new Set(existing.map((c) => c.email?.toLowerCase()).filter(Boolean) as string[]);

  const seenKeys = new Set<string>();
  const leads: GeneratedLead[] = [];
  for (const l of rawLeads) {
    if (!l || !l.name || typeof l.name !== "string") continue;
    const email = typeof l.email === "string" && l.email.includes("@") ? l.email.trim() : undefined;
    const phone = typeof l.phone === "string" && l.phone.replace(/\D/g, "").length >= 10 ? l.phone.trim() : undefined;
    const phoneKey = phone?.replace(/\D/g, "");
    const emailKey = email?.toLowerCase();
    if (phoneKey && seenPhones.has(phoneKey)) continue;
    if (emailKey && seenEmails.has(emailKey)) continue;
    const key = `${(l.company || l.name).toLowerCase().replace(/[^a-z0-9]/g, "")}|${emailKey || phoneKey || ""}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    if (phoneKey) seenPhones.add(phoneKey);
    if (emailKey) seenEmails.add(emailKey);
    leads.push({
      name: l.name.slice(0, 120),
      company: l.company || undefined,
      email,
      phone,
      city: typeof l.city === "string" ? l.city : undefined,
      industry: typeof l.industry === "string" ? l.industry : undefined,
      interest: typeof l.interest === "string" ? l.interest : undefined,
      sourceUrl: typeof l.sourceUrl === "string" && l.sourceUrl.startsWith("http") ? l.sourceUrl : undefined,
      score: Math.max(1, Math.min(100, Math.round(Number(l.score) || 60))),
      reason: typeof l.reason === "string" ? l.reason.slice(0, 240) : "Relevant prospect",
    });
    if (leads.length >= count) break;
  }

  return {
    leads,
    queries,
    provider: routed1.provider,
    usedSearch,
    note: usedSearch
      ? undefined
      : "Live search returned nothing usable - leads are AI-generated directory-style prospects. Verify contact details before outreach.",
  };
}
