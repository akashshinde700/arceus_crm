import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { scrapeLeads } from "@/lib/lead-scraper";

/**
 * Team Lead Scraper API.
 *
 * GET               -> recent scrape jobs (history, with the team member who ran it)
 * GET ?id=xxx       -> single job detail (results snapshot included)
 * POST              -> run a new scrape:
 *   {
 *     businessTypes?: string[],   // e.g. ["snacks manufacturers", "hotels"]
 *     country?: string,           // default "India"
 *     state?: string,             // e.g. "Rajasthan"
 *     district?: string,          // e.g. "Jaipur District"
 *     city?: string,              // e.g. "Jaipur"
 *     area?: string,              // locality / industrial area
 *     pincode?: string,           // 6 digit pin code -> scrape that zone
 *     leadType?: string,          // manufacturer | dealer | distributor | wholesaler | retailer | exporter | service provider
 *     businessSize?: string,      // msme | medium | large | enterprise
 *     count?: number,             // max leads to return (default 12, max 50)
 *     hasPhone?: boolean,         // filter: only leads with a phone number
 *     hasEmail?: boolean,         // filter: only leads with an email
 *     hasWebsite?: boolean,       // filter: only leads with a website
 *     minScore?: number,          // filter: min lead score 0-100
 *     hint?: string,              // free text extra hint
 *     scrapedById?: string        // team member who ran this scrape
 *   }
 *
 * Reliability: scrapeLeads() itself never throws - every search is retried,
 * searches are chunked to dodge rate limits, and an AI-knowledge fallback
 * guarantees results even when live search is unavailable.
 */
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  if (id) {
    const job = await db.scrapeJob.findUnique({ where: { id }, include: { scrapedBy: true } });
    if (!job) return NextResponse.json({ error: "Scrape job not found" }, { status: 404 });
    return NextResponse.json(job);
  }
  const jobs = await db.scrapeJob.findMany({
    include: { scrapedBy: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return NextResponse.json(jobs);
}

export async function POST(req: NextRequest) {
  let job: { id: string } | null = null;
  try {
    const body = await req.json();

    const businessTypes: string[] = Array.isArray(body.businessTypes)
      ? body.businessTypes.map((b: unknown) => String(b)).filter((b: string) => b.trim())
      : typeof body.businessTypes === "string" && body.businessTypes.trim()
        ? body.businessTypes.split(",").map((s: string) => s.trim()).filter(Boolean)
        : [];

    const hasLocation = Boolean(
      body.country?.trim() ||
        body.state?.trim() ||
        body.district?.trim() ||
        body.city?.trim() ||
        body.area?.trim() ||
        body.pincode?.trim()
    );
    if (businessTypes.length === 0 && !hasLocation && !body.hint?.trim()) {
      return NextResponse.json(
        { error: "Pick at least one business type, or enter any of country / state / district / city / area / pin code." },
        { status: 400 }
      );
    }

    // Create the job row first so the history always shows the attempt
    const createdJob = await db.scrapeJob.create({
      data: {
        businessTypes: businessTypes.join(", "),
        country: body.country?.trim() || "India",
        state: body.state?.trim() || null,
        district: body.district?.trim() || null,
        city: body.city?.trim() || null,
        area: body.area?.trim() || null,
        pincode: body.pincode?.trim() || null,
        filters: JSON.stringify({
          hasPhone: Boolean(body.hasPhone),
          hasEmail: Boolean(body.hasEmail),
          hasWebsite: Boolean(body.hasWebsite),
          minScore: Number(body.minScore) || 0,
          count: Number(body.count) || 12,
          leadType: body.leadType?.trim() || "",
          businessSize: body.businessSize?.trim() || "",
          hint: body.hint?.trim() || "",
        }),
        status: "RUNNING",
        scrapedById: body.scrapedById?.trim() || null,
      },
    });
    job = createdJob;

    const result = await scrapeLeads({
      businessTypes,
      country: body.country,
      state: body.state,
      district: body.district,
      city: body.city,
      area: body.area,
      pincode: body.pincode,
      leadType: body.leadType,
      businessSize: body.businessSize,
      count: body.count,
      hasPhone: body.hasPhone,
      hasEmail: body.hasEmail,
      hasWebsite: body.hasWebsite,
      minScore: body.minScore,
      hint: body.hint,
    });

    const updated = await db.scrapeJob.update({
      where: { id: createdJob.id },
      data: {
        status: "DONE",
        totalFound: result.leads.length,
        provider: result.provider,
        usedSearch: result.usedSearch,
        queries: JSON.stringify(result.queries),
        results: JSON.stringify(result.leads),
        note: result.note || (result.droppedCount > 0 ? `${result.droppedCount} results skipped (filters / duplicates / already in CRM).` : null),
        completedAt: new Date(),
      },
      include: { scrapedBy: true },
    });

    return NextResponse.json({ jobId: createdJob.id, ...result, job: updated });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Scraping failed";
    if (job) {
      await db.scrapeJob
        .update({ where: { id: job.id }, data: { status: "FAILED", error: message.slice(0, 500), completedAt: new Date() } })
        .catch(() => {});
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
