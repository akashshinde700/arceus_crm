import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { scrapeLeads, type ScrapeParams } from "@/lib/lead-scraper";

/**
 * Team Lead Scraper API.
 *
 * GET               -> recent scrape jobs (history, with the team member who ran it)
 * GET ?id=xxx       -> single job detail (results snapshot included + live
 *                      droppedCount/reliability for a just-finished job)
 * POST              -> START a scrape and answer INSTANTLY with
 *                      { jobId, status: "RUNNING" }. The hunt (web search +
 *                      AI extraction) runs in the background exactly like the
 *                      AI Hunter; the UI polls GET ?id=<jobId> until the
 *                      status leaves RUNNING - a long scrape can never hit a
 *                      proxy / browser timeout.
 *
 * Body (unchanged): businessTypes, country, state, district, city, area,
 * pincode, leadType, businessSize, count, hasPhone, hasEmail, hasWebsite,
 * minScore, hint, scrapedById.
 *
 * Reliability: scrapeLeads() itself never throws - every search is retried,
 * searches are chunked to dodge rate limits, and an AI-knowledge fallback
 * guarantees results even when live search is unavailable.
 */

interface ScrapeJobMeta {
  droppedCount?: number;
  reliability?: {
    searchesPlanned: number;
    searchesSucceeded: number;
    extractionOk: boolean;
    usedFallback: boolean;
  };
}

// survives dev hot-reload like the other module-level caches in this app
const globalScrape = globalThis as unknown as { __scrapeJobMeta?: Map<string, ScrapeJobMeta> };
const jobMeta: Map<string, ScrapeJobMeta> =
  globalScrape.__scrapeJobMeta ?? (globalScrape.__scrapeJobMeta = new Map());

function rememberJobMeta(id: string, meta: ScrapeJobMeta) {
  if (jobMeta.size > 100) {
    // bound memory: drop the oldest entry
    const first = jobMeta.keys().next().value;
    if (first) jobMeta.delete(first);
  }
  jobMeta.set(id, meta);
}

export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const id = req.nextUrl.searchParams.get("id");
  if (id) {
    const job = await db.scrapeJob.findUnique({ where: { id }, include: { scrapedBy: true } });
    if (!job) return NextResponse.json({ error: "Scrape job not found" }, { status: 404 });
    // merge the just-finished job's live meta for the poller, then forget it
    const meta = jobMeta.get(id);
    if (job.status !== "RUNNING") jobMeta.delete(id);
    return NextResponse.json({ ...job, ...(meta || {}) });
  }
  const jobs = await db.scrapeJob.findMany({
    include: { scrapedBy: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return NextResponse.json(jobs);
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  let jobId: string | null = null;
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
    jobId = createdJob.id;

    const params: ScrapeParams = {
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
    };

    // Fire and forget - the API answers instantly; the UI polls the job row.
    void executeScrapeJob(createdJob.id, params).catch((e) => {
      console.error(`[scrape] job ${createdJob.id} crashed:`, e);
    });

    return NextResponse.json(
      {
        jobId: createdJob.id,
        status: "RUNNING",
        note: "Scrape started - hunting in the background. Poll GET /api/leads/scrape?id=<jobId> until status is DONE or FAILED.",
      },
      { status: 202 }
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : "Scraping failed";
    if (jobId) {
      await db.scrapeJob
        .update({ where: { id: jobId }, data: { status: "FAILED", error: message.slice(0, 500), completedAt: new Date() } })
        .catch(() => {});
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/** The actual scrape. Never throws - failures land in the ScrapeJob record. */
async function executeScrapeJob(jobId: string, params: ScrapeParams): Promise<void> {
  try {
    const result = await scrapeLeads(params);
    rememberJobMeta(jobId, { droppedCount: result.droppedCount, reliability: result.reliability });
    await db.scrapeJob.update({
      where: { id: jobId },
      data: {
        status: "DONE",
        totalFound: result.leads.length,
        provider: result.provider,
        usedSearch: result.usedSearch,
        queries: JSON.stringify(result.queries),
        results: JSON.stringify(result.leads),
        note:
          result.note ||
          (result.droppedCount > 0 ? `${result.droppedCount} results skipped (filters / duplicates / already in CRM).` : null),
        completedAt: new Date(),
      },
    });
    console.log(`[scrape] job ${jobId} done: found=${result.leads.length} provider=${result.provider}`);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Scrape failed";
    await db.scrapeJob
      .update({ where: { id: jobId }, data: { status: "FAILED", error: message.slice(0, 500), completedAt: new Date() } })
      .catch(() => {});
    console.error(`[scrape] job ${jobId} failed:`, e);
  }
}
