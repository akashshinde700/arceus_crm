import { db } from "@/lib/db";
import { scrapeLeads, type ScrapeParams } from "@/lib/lead-scraper";
import { enrollAutoOutreach } from "@/lib/automations";
import { noteHunterFailure, noteHunterSuccess } from "@/lib/autopilot-health";
import { findExistingDuplicate, dedupeIdentity } from "@/lib/dedupe";

/**
 * Sellbird-style AUTONOMOUS AI HUNTER.
 *
 * Each HunterConfig is a set-and-forget hunting brief:
 *   business types x location x filters, hunting every N minutes.
 * The scheduler (src/lib/scheduler.ts) ticks every 60s and starts due
 * hunters automatically - no human has to press anything.
 *
 * Every run:
 *   1. scrapes fresh leads (resilient web search + AI extraction)
 *   2. auto-imports qualifying leads into the CRM (source AI_HUNTER)
 *   3. auto-enrolls them into intro Email + WhatsApp outreach
 *   4. notifies the owner with a summary
 *   5. books the next run (now + intervalMinutes)
 */

export interface HunterFilters {
  leadType?: string;
  businessSize?: string;
  hasPhone?: boolean;
  hasEmail?: boolean;
  hasWebsite?: boolean;
  hint?: string;
  cities?: string[]; // auto-rotate: the hunter walks this list one city per run
}

const globalHunter = globalThis as unknown as { __hunterTicking?: boolean };

function parseFilters(raw: string | null | undefined): HunterFilters {
  if (!raw) return {};
  try {
    const f = JSON.parse(raw) as HunterFilters;
    return typeof f === "object" && f ? f : {};
  } catch {
    return {};
  }
}

function splitTypes(raw: string | null | undefined): string[] {
  return (raw || "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 6);
}

/**
 * Start a run for a config (SCHEDULED or MANUAL).
 * Guards against double-running the same config, books the next run slot
 * immediately (so long scrapes never overlap the next tick), then executes
 * in the background. Returns the run id.
 */
export async function startHunterRun(
  configId: string,
  trigger: "SCHEDULED" | "MANUAL"
): Promise<{ runId: string | null; error?: string }> {
  const config = await db.hunterConfig.findUnique({ where: { id: configId } });
  if (!config) return { runId: null, error: "Hunter config not found" };

  const running = await db.hunterRun.findFirst({ where: { configId, status: "RUNNING" } });
  if (running) return { runId: null, error: "This hunter is already running" };

  const run = await db.hunterRun.create({
    data: { configId, trigger, status: "RUNNING" },
  });

  // Book the next slot BEFORE the heavy work so the 60s scheduler
  // never double-triggers a long-running hunt.
  const next = new Date(Date.now() + Math.max(30, config.intervalMinutes) * 60_000);
  await db.hunterConfig
    .update({
      where: { id: configId },
      data: { nextRunAt: next, lastRunAt: new Date() },
    })
    .catch(() => {});

  // Fire and forget - the API responds instantly, results stream into HunterRun.
  void executeHunterRun(run.id).catch((e) => {
    console.error(`[hunter] run ${run.id} crashed:`, e);
  });

  return { runId: run.id };
}

/** The actual hunt. Never throws - failures land in the HunterRun record. */
async function executeHunterRun(runId: string): Promise<void> {
  const run = await db.hunterRun.findUnique({ where: { id: runId } });
  if (!run) return;
  const config = await db.hunterConfig.findUnique({ where: { id: run.configId } });
  if (!config) {
    await db.hunterRun
      .update({ where: { id: runId }, data: { status: "FAILED", error: "Hunter config deleted", finishedAt: new Date() } })
      .catch(() => {});
    return;
  }

  try {
    const filters = parseFilters(config.filters);
    const params: ScrapeParams = {
      businessTypes: splitTypes(config.businessTypes),
      country: config.country || "India",
      state: config.state || undefined,
      city: config.city || undefined,
      area: config.area || undefined,
      pincode: config.pincode || undefined,
      leadType: filters.leadType,
      businessSize: filters.businessSize,
      hasPhone: filters.hasPhone,
      hasEmail: filters.hasEmail,
      hasWebsite: filters.hasWebsite,
      hint: filters.hint,
      count: Math.max(1, Math.min(25, config.maxLeadsPerRun)),
      minScore: Math.max(0, Math.min(100, config.minScore)),
    };

    // ZERO-TOUCH: auto-rotate the hunting city on every run so one hunter
    // covers a whole list of cities without anyone editing the brief.
    const cities = (filters.cities || []).map((c) => c.trim()).filter(Boolean).slice(0, 12);
    let rotatedCity: string | null = null;
    if (config.autoRotate && cities.length > 0) {
      const pastRuns = await db.hunterRun.count({ where: { configId: config.id } });
      rotatedCity = cities[pastRuns % cities.length];
      params.city = rotatedCity;
    }

    // 1. Hunt (scrapeLeads never throws - worst case returns calm empty result)
    const result = await scrapeLeads(params);

    // 2. Auto-import qualifying leads into the CRM (dedup-aware: a business
    //    already in the CRM is never imported twice)
    const createdIds: string[] = [];
    const importedNames: string[] = [];
    let duplicatesSkipped = 0;
    if (config.autoImport && result.leads.length > 0) {
      const existing = await db.teamMember.findUnique({ where: { id: config.assignedMemberId || "" } });
      const assignedToId = existing ? config.assignedMemberId : null;

      for (const l of result.leads) {
        if (!l?.name?.trim()) continue;

        // AUTO-DEDUP: skip leads the CRM already has (same phone / email / company+city)
        const dup = await findExistingDuplicate(
          dedupeIdentity({ phone: l.phone || l.whatsapp, email: l.email, company: l.company, city: l.city, name: l.name })
        ).catch(() => null);
        if (dup) {
          duplicatesSkipped++;
          continue;
        }

        const tags = [
          "ai-hunter",
          config.name ? `hunter:${config.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}` : "",
          l.businessType ? `bt:${l.businessType.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}` : "",
          l.leadType ? `type:${l.leadType.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30)}` : "",
        ]
          .filter(Boolean)
          .join(",");

        const contact = await db.contact.create({
          data: {
            name: l.name.slice(0, 140),
            email: l.email || null,
            phone: l.phone || l.whatsapp || null,
            company: l.company || null,
            position: l.contactPerson || null,
            city: l.city || null,
            address:
              [l.address, l.area, l.district, l.state, l.country, l.pincode ? `PIN ${l.pincode}` : ""]
                .filter(Boolean)
                .join(", ") || null,
            website: l.website || null,
            notes: [
              l.reason || "AI Hunter lead",
              l.area ? `Area: ${l.area}` : "",
              l.pincode ? `Pincode: ${l.pincode}` : "",
              l.leadType ? `Lead type: ${l.leadType}` : "",
              l.sourceUrl ? `source: ${l.sourceUrl}` : "",
              `AI Hunter: ${config.name}`,
            ]
              .filter(Boolean)
              .join(" | "),
            source: "AI_HUNTER",
            status: "NEW",
            score: Math.max(1, Math.min(100, Math.round(l.score) || 60)),
            tags,
            assignedToId,
          },
        });

        await db.activity
          .create({
            data: {
              type: "CREATED",
              content: `AI Hunter found this lead${l.businessType ? ` (${l.businessType})` : ""}${l.city || l.state ? ` in ${[l.city, l.state].filter(Boolean).join(", ")}` : ""} - ${contact.name}`,
              contactId: contact.id,
              userId: assignedToId,
            },
          })
          .catch(() => {});

        createdIds.push(contact.id);
        importedNames.push(l.company || l.name);
      }
    }

    // 3. Auto outreach (intro email + WhatsApp, humanized queue)
    let enrolled = 0;
    if (config.autoEnroll && createdIds.length > 0) {
      const outreach = await enrollAutoOutreach(createdIds, `AI Hunter (${config.name})`);
      enrolled = outreach.enrolled;
    }

    // 4. Close the run + update config stats
    const foundNames = result.leads.map((l) => l.company || l.name).slice(0, 30);
    const rotationNote = rotatedCity ? ` (auto-rotate city ${cities.indexOf(rotatedCity) + 1}/${cities.length}: ${rotatedCity})` : "";
    const dedupeNote = duplicatesSkipped > 0 ? ` ${duplicatesSkipped} duplicate(s) skipped by auto-dedup.` : "";
    await db.hunterRun.update({
      where: { id: runId },
      data: {
        status: "DONE",
        leadsFound: result.leads.length,
        leadsImported: createdIds.length,
        leadsEnrolled: enrolled,
        provider: result.provider,
        usedSearch: result.usedSearch,
        queries: JSON.stringify(result.queries),
        importedNames: JSON.stringify(config.autoImport ? importedNames : foundNames),
        note: `${result.note || ""}${rotationNote}${dedupeNote}`.trim() || null,
        finishedAt: new Date(),
      },
    });

    await db.hunterConfig
      .update({
        where: { id: config.id },
        data: {
          lastFound: result.leads.length,
          lastImported: createdIds.length,
          totalFound: { increment: result.leads.length },
          totalImported: { increment: createdIds.length },
        },
      })
      .catch(() => {});

    // success clears the failure streak (self-healing bookkeeping)
    await noteHunterSuccess(config.id);

    // 5. Owner notification
    if (result.leads.length > 0) {
      const preview = foundNames.slice(0, 3).join(", ");
      await db.notification
        .create({
          data: {
            type: "IMPORT",
            title: `AI Hunter: ${result.leads.length} new lead${result.leads.length > 1 ? "s" : ""} (${config.name})`,
            body: `${createdIds.length > 0 ? `${createdIds.length} imported${enrolled > 0 ? ` + auto outreach started for ${enrolled}` : ""}. ` : config.autoImport ? "" : "Auto-import is off for this hunter. "}${preview ? `Found: ${preview}${foundNames.length > 3 ? ` +${foundNames.length - 3} more` : ""}` : ""}`,
          },
        })
        .catch(() => {});
    }

    console.log(
      `[hunter] "${config.name}" done: found=${result.leads.length} imported=${createdIds.length} enrolled=${enrolled} dupSkipped=${duplicatesSkipped} provider=${result.provider}${rotatedCity ? ` city=${rotatedCity}` : ""}`
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Hunter run failed";
    await db.hunterRun
      .update({ where: { id: runId }, data: { status: "FAILED", error: msg.slice(0, 500), finishedAt: new Date() } })
      .catch(() => {});
    await db.notification
      .create({
        data: {
          type: "SYSTEM",
          title: `AI Hunter run failed (${config.name})`,
          body: msg.slice(0, 200),
        },
      })
      .catch(() => {});
    // self-healing: repeated failures auto-pause the hunter after N strikes
    await noteHunterFailure(config.id, config.name, msg);
    console.error(`[hunter] "${config.name}" failed:`, e);
  }
}

/**
 * Called by the scheduler every 60s: starts every enabled, due hunter.
 * Multiple configs can run in one tick; each is guarded against overlap.
 */
export async function tickHunters(): Promise<void> {
  if (globalHunter.__hunterTicking) return;
  globalHunter.__hunterTicking = true;
  try {
    const now = new Date();
    const due = await db.hunterConfig.findMany({
      where: { enabled: true, autoPaused: false, nextRunAt: { lte: now } },
      take: 3,
      orderBy: { nextRunAt: "asc" },
    });
    for (const cfg of due) {
      const started = await startHunterRun(cfg.id, "SCHEDULED");
      if (started.runId) {
        console.log(`[hunter] scheduled run started: "${cfg.name}" (${started.runId})`);
      }
    }
  } catch (e) {
    console.error("[hunter] tick failed:", e);
  } finally {
    globalHunter.__hunterTicking = false;
  }
}
