import { db } from "@/lib/db";

/**
 * AUTOPILOT SELF-START + NIGHTLY MAINTENANCE.
 *
 * bootstrapAutopilot()  - called on every scheduler boot. Guarantees the
 *   autopilot is never idle: if the CRM has ZERO hunter configs, it seeds one
 *   starter hunter (derived from the company settings) so hunting + enrichment
 *   + outreach start working the moment the app boots - zero clicks.
 *
 * runNightlyMaintenance() - once per IST day (fires on the first tick after
 *   1 AM): trims notification history, archives stale conversations, tags
 *   dead-end leads. Keeps the 24/7 engine lean without anyone cleaning up.
 */

/* ------------------------- BOOTSTRAP ------------------------- */

const globalBootstrap = globalThis as unknown as { __crmBootstrapped?: boolean };

export async function bootstrapAutopilot(): Promise<{ settingsReady: boolean; hunterSeeded: boolean }> {
  const result = { settingsReady: false, hunterSeeded: false };
  try {
    // 1. guarantee the Settings row exists
    let s = await db.settings.findUnique({ where: { id: "default" } });
    if (!s) {
      s = await db.settings.create({ data: { id: "default" } });
      result.settingsReady = true;
    }

    if (globalBootstrap.__crmBootstrapped) return result;
    globalBootstrap.__crmBootstrapped = true;

    // 2. seed a starter hunter only when the machine has never been set up
    const hunterCount = await db.hunterConfig.count();
    if (hunterCount === 0) {
      const company = s.companyName || "PulseCRM";
      await db.hunterConfig.create({
        data: {
          name: `${company} - Starter Auto Hunter`,
          enabled: true,
          businessTypes: "food manufacturers, pharma companies, FMCG units, cosmetics manufacturers, beverage producers, confectionery units",
          country: "India",
          filters: JSON.stringify({ hint: `Businesses that would buy packaging & filling machinery from ${company}` }),
          intervalMinutes: 360,
          maxLeadsPerRun: 8,
          minScore: 60,
          autoImport: true,
          autoEnroll: true,
          nextRunAt: new Date(Date.now() + 10 * 60_000), // first hunt ~10 min after boot
        },
      });
      await db.notification.create({
        data: {
          type: "SYSTEM",
          title: "Autopilot bootstrapped - starter hunter created",
          body: `No hunter was configured, so the autopilot created one for ${company}: hunts packaging-machinery buyers across India every 6h, imports + enriches + auto-outreaches them. Adjust business types / locations on the AI Hunter page, or disable it there.`,
        },
      });
      result.hunterSeeded = true;
      console.log("[bootstrap] starter hunter seeded (zero configs existed)");
    }
  } catch (e) {
    console.error("[bootstrap] failed:", e);
  }
  return result;
}

/* --------------------- NIGHTLY MAINTENANCE --------------------- */

const NOTIFICATION_KEEP = 300;
const CONVO_ARCHIVE_DAYS = 45;
const DEAD_END_DAYS = 30;

function istDayStamp(d = new Date()): string {
  return new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

export interface MaintenanceResult {
  ran: boolean;
  notificationsTrimmed: number;
  conversationsArchived: number;
  deadEndsTagged: number;
  note: string;
}

/**
 * Runs on every scheduler tick; the first tick after 01:00 IST does the work,
 * all other ticks are a cheap date-string compare.
 */
export async function runNightlyMaintenance(): Promise<MaintenanceResult> {
  const out: MaintenanceResult = {
    ran: false,
    notificationsTrimmed: 0,
    conversationsArchived: 0,
    deadEndsTagged: 0,
    note: "",
  };
  try {
    const s = await db.settings.findUnique({ where: { id: "default" } });
    if (!s) return out;
    const today = istDayStamp();
    if (s.lastMaintenanceDate === today) {
      out.note = "already ran today";
      return out;
    }

    const now = new Date();

    // 1. trim notification history (keep the newest NOTIFICATION_KEEP)
    const total = await db.notification.count();
    if (total > NOTIFICATION_KEEP) {
      const old = await db.notification.findMany({
        orderBy: { createdAt: "asc" },
        take: total - NOTIFICATION_KEEP,
        select: { id: true },
      });
      if (old.length) {
        const res = await db.notification.deleteMany({ where: { id: { in: old.map((n) => n.id) } } });
        out.notificationsTrimmed = res.count;
      }
    }

    // 2. archive conversations with zero activity for CONVO_ARCHIVE_DAYS
    const staleCutoff = new Date(now.getTime() - CONVO_ARCHIVE_DAYS * 86_400_000);
    const res2 = await db.conversation.updateMany({
      where: { status: "OPEN", lastMessageAt: { lt: staleCutoff } },
      data: { status: "ARCHIVED" },
    });
    out.conversationsArchived = res2.count;

    // 3. tag dead-end leads: NEW, no contact channel, 3 failed enrichment
    //    attempts, older than DEAD_END_DAYS - so the review list stays honest.
    const deadCutoff = new Date(now.getTime() - DEAD_END_DAYS * 86_400_000);
    const deadEnds = await db.contact.findMany({
      where: {
        status: "NEW",
        doNotContact: false,
        createdAt: { lt: deadCutoff },
        enrichAttempts: { gte: 3 },
        OR: [{ email: null }, { email: "" }],
        AND: [{ OR: [{ phone: null }, { phone: "" }] }],
      },
      select: { id: true, tags: true },
      take: 200,
    });
    for (const c of deadEnds) {
      if (c.tags.includes("dead-end")) continue;
      await db.contact
        .update({
          where: { id: c.id },
          data: { tags: c.tags ? `${c.tags},dead-end` : "dead-end" },
        })
        .catch(() => {});
      out.deadEndsTagged++;
    }

    await db.settings.update({ where: { id: "default" }, data: { lastMaintenanceDate: today } });
    out.ran = true;
    out.note = `${out.notificationsTrimmed} notification(s) trimmed, ${out.conversationsArchived} conversation(s) archived, ${out.deadEndsTagged} dead-end lead(s) tagged`;

    if (out.notificationsTrimmed || out.conversationsArchived || out.deadEndsTagged) {
      await db.notification
        .create({
          data: {
            type: "SYSTEM",
            title: "Nightly autopilot maintenance done",
            body: out.note,
          },
        })
        .catch(() => {});
    }
    console.log(`[maintenance] nightly cleanup: ${out.note}`);
    return out;
  } catch (e) {
    console.error("[maintenance] nightly cleanup failed:", e);
    out.note = "failed";
    return out;
  }
}
