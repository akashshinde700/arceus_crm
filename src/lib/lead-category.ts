/**
 * Lead type - the stage the sales team works a lead by ("Fresh AI",
 * "Follow up", "Quotation", ...). Set by people (lead drawer, Leads table,
 * bulk) and, for new leads, guessed once by the upkeep job
 * (lib/lead-groups.ts -> classifyNewLeads) from the TeleCRM tags or the source.
 *
 * "Lost" is the existing Not-interested status (status LOST, messaging
 * blocked); it is never stored in Contact.category, so the two can never
 * disagree. A LOST lead keeps its stored type and gets it back when it is
 * re-approached.
 *
 * Shared by the API and the UI so filters and badges always agree.
 */

export const LEAD_CATEGORIES = [
  "FRESH_AI",
  "GOOGLE_AI",
  "PLANT_VISIT",
  "POTENTIAL",
  "FOLLOW_UP",
  "QUOTATION",
  "LOAN_PROCESS",
  "ORDER_PLACED",
  "LOST",
  "LONG_TERM",
] as const;

export type LeadCategory = (typeof LEAD_CATEGORIES)[number];

/** Filter value for leads with no type yet. */
export const NO_CATEGORY = "NONE";
export type CategoryFilter = LeadCategory | typeof NO_CATEGORY;

export const CATEGORY_LABEL: Record<LeadCategory, string> = {
  FRESH_AI: "Fresh AI",
  GOOGLE_AI: "Google AI",
  PLANT_VISIT: "Plant to visit",
  POTENTIAL: "Potential",
  FOLLOW_UP: "Follow up",
  QUOTATION: "Quotation",
  LOAN_PROCESS: "Loan process",
  ORDER_PLACED: "Order placed",
  LOST: "Lost",
  LONG_TERM: "Long term planning",
};

export function isLeadCategory(v: unknown): v is LeadCategory {
  return typeof v === "string" && (LEAD_CATEGORIES as readonly string[]).includes(v);
}

/** Types that are stored in Contact.category (everything but LOST). */
export function isStoredCategory(v: unknown): v is Exclude<LeadCategory, "LOST"> {
  return isLeadCategory(v) && v !== "LOST";
}

/** The type a lead shows: LOST status wins, then the stored type. */
export function leadCategory(c: { status: string; category?: string | null }): LeadCategory | null {
  if (c.status === "LOST") return "LOST";
  return isStoredCategory(c.category) ? c.category : null;
}

/** Prisma `where` for one type (or NONE) - must match leadCategory() exactly. */
export function categoryWhere(cat: CategoryFilter): Record<string, unknown> {
  if (cat === "LOST") return { status: "LOST" };
  if (cat === NO_CATEGORY) {
    return {
      status: { not: "LOST" },
      OR: [{ category: null }, { category: { notIn: LEAD_CATEGORIES.filter((c) => c !== "LOST") } }],
    };
  }
  return { status: { not: "LOST" }, category: cat };
}

/** Parse "FOLLOW_UP,QUOTATION,NONE" -> valid filter values only. */
export function parseCategoryList(v: string | null | undefined): CategoryFilter[] {
  const out: CategoryFilter[] = [];
  for (const raw of (v || "").split(",")) {
    const x = raw.trim().toUpperCase();
    if ((x === NO_CATEGORY || isLeadCategory(x)) && !out.includes(x as CategoryFilter)) out.push(x as CategoryFilter);
  }
  return out;
}

/** Prisma `where` for a list of types (empty list = no filter). */
export function categoriesWhere(cats: CategoryFilter[]): Record<string, unknown> | null {
  if (!cats.length) return null;
  return cats.length === 1 ? categoryWhere(cats[0]) : { OR: cats.map(categoryWhere) };
}

/**
 * TeleCRM stage tags (imported as "telecrm,<stage>") -> lead type.
 * "dealer" says who the lead is, not where the sale stands, so it is left
 * for a person to set.
 */
export const TAG_CATEGORY: Record<string, Exclude<LeadCategory, "LOST">> = {
  fresh: "FRESH_AI",
  "long-term-planning": "LONG_TERM",
  "follow-up": "FOLLOW_UP",
  "not-responding-call-again": "FOLLOW_UP",
  "call-not-connected": "FOLLOW_UP",
  "plans-to-visit": "PLANT_VISIT",
  potential: "POTENTIAL",
  "sample-shown": "POTENTIAL",
  "visit-done": "POTENTIAL",
  "price-quoted": "QUOTATION",
  negotiation: "QUOTATION",
  "p-i-sent": "QUOTATION",
  "loan-processing": "LOAN_PROCESS",
  "order-placed": "ORDER_PLACED",
  "order-delivered": "ORDER_PLACED",
  "payment-received": "ORDER_PLACED",
};

/**
 * Best first guess for a lead nobody has typed yet. LOST leads need no stored
 * type (they show as Lost); null = leave it for a person.
 */
export function guessCategory(c: { status: string; tags?: string | null; source?: string | null }): Exclude<LeadCategory, "LOST"> | null {
  for (const raw of (c.tags || "").split(",")) {
    const hit = TAG_CATEGORY[raw.trim().toLowerCase()];
    if (hit) return hit;
  }
  const source = (c.source || "").toUpperCase();
  if (source === "AI_HUNTER") return "FRESH_AI";
  if (source === "SCRAPER" || source === "GOOGLE_MAPS") return "GOOGLE_AI";
  if (c.status === "CUSTOMER") return "ORDER_PLACED";
  if (c.status === "NEW") return "FRESH_AI";
  return null;
}

/**
 * Contact fields to write when a person sets the type. "Lost" marks the lead
 * Not interested (same suppression as status LOST); any other type on a LOST
 * lead re-approaches it. `prevStatus` is the lead's status before the change.
 */
export function categoryUpdate(value: CategoryFilter | null, prevStatus: string, now = new Date()): Record<string, unknown> {
  if (value === "LOST") {
    if (prevStatus === "LOST") return { categoryAt: now };
    return { status: "LOST", doNotContact: true, notInterestedAt: now, cooldownNotified: false, categoryAt: now };
  }
  const data: Record<string, unknown> = { category: value && value !== NO_CATEGORY ? value : null, categoryAt: now };
  if (prevStatus === "LOST") {
    data.status = "CONTACTED";
    data.doNotContact = false;
    data.notInterestedAt = null;
    data.cooldownNotified = false;
  }
  return data;
}
