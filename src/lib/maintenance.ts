import { db } from "@/lib/db";
import { nightlyDedupeScan } from "@/lib/dedupe";
import { dayStampInZone } from "@/lib/day-range";
import { mkdirSync, copyFileSync, readdirSync, unlinkSync, writeFileSync, existsSync, chmodSync, readFileSync, renameSync } from "node:fs";
import path from "node:path";
import { backupKeyMaterial, encryptBackup } from "@/lib/backup-crypto";

/**
 * AUTOPILOT v3 - SELF-START + SELF-HEAL + NIGHTLY MAINTENANCE.
 *
 * bootstrapAutopilot()   - called on every scheduler boot. Guarantees the
 *   autopilot is never idle: if the CRM has ZERO hunter configs, it seeds one
 *   starter hunter (derived from the company settings) so hunting + enrichment
 *   + outreach start working the moment the app boots - zero clicks.
 *
 * reviveAutopilot()      - runs on EVERY tick (cheap). Full self-healing:
 *   auto-paused hunters and auto-disabled client auto-hunts are REVIVED
 *   automatically after 24h with a clean failure counter. Transient API
 *   glitches heal themselves - the owner never has to re-enable anything.
 *   If the underlying problem is still there, the next failures simply
 *   re-pause the engine (the loop is safe by design).
 *
 * runNightlyMaintenance() - once per IST day (fires on the first tick after
 *   1 AM): trims notification history, archives stale conversations, tags
 *   dead-end leads, merges duplicate contacts, nudges about stale deals and
 *   takes a rotating SQLite backup (last 7 kept). Keeps the 24/7 engine lean
 *   without anyone cleaning up.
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
          // Never enrol hunted leads into outbound campaigns from the seeded
          // starter hunter: autonomous cold outreach requires an explicit
          // opt-in. The owner enables auto-enroll on the AI Hunter page once
          // they have reviewed the first batch of leads.
          autoEnroll: false,
          nextRunAt: new Date(Date.now() + 10 * 60_000), // first hunt ~10 min after boot
        },
      });
      await db.notification.create({
        data: {
          type: "SYSTEM",
          title: "Autopilot bootstrapped - starter hunter created",
          body: `No hunter was configured, so the autopilot created one for ${company}: hunts packaging-machinery buyers across India every 6h and imports them as leads. Outbound outreach is OFF until you enable auto-enroll on the AI Hunter page. Adjust business types / locations there, or disable it.`,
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

/* --------------------- AUTO-REVIVE (SELF-HEALING) --------------------- */

const REVIVE_AFTER_MS = 24 * 3_600_000; // 24h in the penalty box, then one clean retry

export interface ReviveResult {
  huntersRevived: number;
  clientsRevived: number;
}

/**
 * Cheap per-tick pass that revives everything the self-protection paused:
 * - Hunters auto-paused after 5 consecutive failures (revive after 24h)
 * - Clients whose auto-hunt was switched off after 3 failures (revive after 24h,
 *   the 24h revive slot is booked in nextHuntAt by noteClientHuntFailure)
 * A revived engine gets a ZEROED failure counter - the retry is a real retry.
 */
export async function reviveAutopilot(): Promise<ReviveResult> {
  const out: ReviveResult = { huntersRevived: 0, clientsRevived: 0 };
  const cutoff = new Date(Date.now() - REVIVE_AFTER_MS);
  try {
    // 1. auto-paused hunters - updatedAt stopped moving the moment they paused
    const pausedHunters = await db.hunterConfig.findMany({
      where: { autoPaused: true, enabled: false, consecutiveFailures: { gte: 5 }, updatedAt: { lt: cutoff } },
      select: { id: true, name: true },
      take: 5,
    });
    for (const h of pausedHunters) {
      await db.hunterConfig
        .update({
          where: { id: h.id },
          data: { enabled: true, autoPaused: false, consecutiveFailures: 0, nextRunAt: new Date(Date.now() + 2 * 60_000) },
        })
        .catch(() => {});
      await db.notification
        .create({
          data: {
            type: "SYSTEM",
            title: `Hunter auto-revived: ${h.name}`,
            body: "It was auto-paused after repeated failures 24h ago. The autopilot gave it a fresh retry with a clean slate - if the problem persists it will auto-pause again and retry the next day. Nothing needed from you.",
          },
        })
        .catch(() => {});
      out.huntersRevived++;
    }

    // 2. clients whose auto-hunt was switched off (revive slot = nextHuntAt)
    const pausedClients = await db.clientProfile.findMany({
      where: { active: true, autoHuntEnabled: false, consecutiveHuntFailures: { gte: 3 }, nextHuntAt: { not: null, lte: new Date() } },
      select: { id: true, name: true },
      take: 5,
    });
    for (const c of pausedClients) {
      await db.clientProfile
        .update({
          where: { id: c.id },
          data: { autoHuntEnabled: true, consecutiveHuntFailures: 0, nextHuntAt: new Date(Date.now() + 5 * 60_000) },
        })
        .catch(() => {});
      await db.notification
        .create({
          data: {
            type: "SYSTEM",
            title: `Client auto-hunt revived: ${c.name}`,
            body: "Auto-hunt was switched off after repeated failures 24h ago. The autopilot re-enabled it with a clean slate - the next hunt starts in minutes. If it keeps failing it will auto-disable again and retry tomorrow.",
          },
        })
        .catch(() => {});
      out.clientsRevived++;
    }
  } catch (e) {
    console.error("[revive] failed:", e);
  }
  if (out.huntersRevived || out.clientsRevived) {
    console.log(`[revive] hunters=${out.huntersRevived} clients=${out.clientsRevived}`);
  }
  return out;
}

/* --------------------- NIGHTLY MAINTENANCE --------------------- */

const NOTIFICATION_KEEP = 300;
const CONVO_ARCHIVE_DAYS = 45;
const DEAD_END_DAYS = 30;
const STALE_DEAL_DAYS = 7;
const BACKUP_KEEP = 7;

/** Business-day stamp in the configured zone (env CRM_TZ_OFFSET_MINUTES, IST fallback) - same basis as the rest of the CRM. */
function istDayStamp(d = new Date()): string {
  return dayStampInZone(d);
}

/* ------------------------- NIGHTLY DB BACKUP ------------------------- */

function sqlitePathFromEnv(): string | null {
  const url = (process.env.DATABASE_URL || "").trim();
  if (!url.startsWith("file:")) return null;
  const rel = url.slice("file:".length).split("?")[0];
  return path.isAbsolute(rel) ? rel : path.resolve(/*turbopackIgnore: true*/ process.cwd(), rel);
}

/**
 * Rotating nightly backup (last 7 kept):
 * - SQLite (`DATABASE_URL=file:...`): consistent VACUUM INTO / file copy
 * - MySQL (`DATABASE_URL=mysql://...`): portable JSON snapshot of core CRM tables
 */
async function takeBackup(): Promise<boolean> {
  try {
    const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), "db", "backups");
    // Backups contain raw customer PII - owner-only directory and files.
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const stamp = istDayStamp();
    const sqlitePath = sqlitePathFromEnv();

    const keyMaterial = backupKeyMaterial();
    if (sqlitePath) {
      const plainTmp = path.join(/*turbopackIgnore: true*/ dir, `.custom-${stamp}.tmp`);
      try {
        await db.$executeRawUnsafe(`VACUUM INTO '${plainTmp.replace(/'/g, "")}'`);
      } catch {
        if (!existsSync(/*turbopackIgnore: true*/ sqlitePath)) return false;
        copyFileSync(/*turbopackIgnore: true*/ sqlitePath, plainTmp);
      }
      if (keyMaterial) {
        // encrypt to a .enc file, then drop the plaintext temp
        const target = path.join(/*turbopackIgnore: true*/ dir, `custom-${stamp}.db.enc`);
        writeFileSync(target, encryptBackup(readFileSync(plainTmp), keyMaterial), { mode: 0o600 });
        unlinkSync(plainTmp);
        console.log(`[maintenance] SQLite backup taken (encrypted): ${target}`);
      } else {
        const target = path.join(/*turbopackIgnore: true*/ dir, `custom-${stamp}.db`);
        renameSync(plainTmp, target);
        try { chmodSync(target, 0o600); } catch { /* best effort */ }
        console.log(`[maintenance] SQLite backup taken: ${target}`);
      }
    } else {
      const target = path.join(/*turbopackIgnore: true*/ dir, keyMaterial ? `snapshot-${stamp}.json.enc` : `snapshot-${stamp}.json`);
      // contains contacts/deals/campaign PII - encrypted when a key is configured, else 0600 plaintext
      const [contacts, deals, campaigns, followUps, clients, settings] = await Promise.all([
        db.contact.findMany({ take: 5000 }),
        db.deal.findMany({ take: 5000 }),
        db.campaign.findMany({ take: 1000 }),
        db.followUp.findMany({ take: 5000 }),
        db.clientProfile.findMany({ take: 1000 }),
        db.settings.findUnique({ where: { id: "default" } }),
      ]);
      const sanitizedSettings = settings
        ? {
            ...settings,
            smtpPass: "",
            evolutionApiKey: "",
            indiamartApiKey: "",
            metaVerifyToken: "",
            glmApiKey: "",
            geminiApiKey: "",
            nvidiaApiKey: "",
            openrouterApiKey: "",
            claudeApiKey: "",
          }
        : null;
      const payload = Buffer.from(
        JSON.stringify({ exportedAt: new Date().toISOString(), contacts, deals, campaigns, followUps, clients, settings: sanitizedSettings }, null, 2),
        "utf8"
      );
      writeFileSync(target, keyMaterial ? encryptBackup(payload, keyMaterial) : payload, { mode: 0o600 });
      console.log(`[maintenance] MySQL JSON snapshot taken${keyMaterial ? " (encrypted)" : ""}: ${target}`);
    }

    // rotate: keep the newest BACKUP_KEEP files
    try {
      const files = readdirSync(dir)
        .filter((f) => (f.startsWith("custom-") && (f.endsWith(".db") || f.endsWith(".db.enc"))) || (f.startsWith("snapshot-") && (f.endsWith(".json") || f.endsWith(".json.enc"))))
        .sort();
      while (files.length > BACKUP_KEEP) {
        unlinkSync(path.join(/*turbopackIgnore: true*/ dir, files.shift() as string));
      }
    } catch {
      // rotation is best-effort
    }
    return true;
  } catch (e) {
    console.error("[maintenance] backup failed:", e);
    return false;
  }
}

/* ------------------------- STALE DEAL NUDGES ------------------------- */

/** Deals stuck in the same stage for > STALE_DEAL_DAYS get one batched nudge. */
async function staleDealNudges(): Promise<number> {
  try {
    const cutoff = new Date(Date.now() - STALE_DEAL_DAYS * 86_400_000);
    const stuck = await db.deal.findMany({
      where: { stage: { notIn: ["WON", "LOST"] }, updatedAt: { lt: cutoff } },
      select: { id: true, title: true, stage: true, updatedAt: true },
      orderBy: { updatedAt: "asc" },
      take: 8,
    });
    if (!stuck.length) return 0;
    await db.notification
      .create({
        data: {
          type: "SYSTEM",
          title: `${stuck.length} deal${stuck.length > 1 ? "s" : ""} stuck in the pipeline (7+ days)`,
          body: stuck.map((d) => `${d.title} (${d.stage.toLowerCase()}, idle since ${d.updatedAt.toLocaleDateString("en-IN", { day: "numeric", month: "short" })})`).join(" | ") + ". A quick call or a fresh quotation usually unsticks these - open the Pipeline board.",
        },
      })
      .catch(() => {});
    return stuck.length;
  } catch {
    return 0;
  }
}

export interface MaintenanceResult {
  ran: boolean;
  notificationsTrimmed: number;
  conversationsArchived: number;
  deadEndsTagged: number;
  duplicatesFlagged: number;
  staleDealsNotified: number;
  backupTaken: boolean;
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
    duplicatesFlagged: 0,
    staleDealsNotified: 0,
    backupTaken: false,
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
        AND: [
          { OR: [{ email: null }, { email: "" }] },
          { OR: [{ phone: null }, { phone: "" }] },
        ],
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

    // 4. auto-dedup: merge/flag duplicate contacts so outreach never double-touches
    const dedupe = await nightlyDedupeScan();
    out.duplicatesFlagged = dedupe.suppressed;

    // 5. stale deal nudges (one batched notification)
    out.staleDealsNotified = await staleDealNudges();

    // 6. rotating DB backup (VACUUM INTO snapshot, keep last 7)
    out.backupTaken = await takeBackup();
    if (!out.backupTaken) {
      await db.notification
        .create({
          data: {
            type: "SYSTEM",
            title: "Nightly database backup failed",
            body: "Snapshot could not be written to db/backups. Check disk space and database permissions - your leads are NOT backed up until this succeeds. The reminder will fire again tomorrow night.",
          },
        })
        .catch(() => {});
    }
    await db.settings.update({ where: { id: "default" }, data: { lastMaintenanceDate: today, lastBackupDate: out.backupTaken ? today : s.lastBackupDate } });
    out.ran = true;
    out.note = [
      `${out.notificationsTrimmed} notification(s) trimmed`,
      `${out.conversationsArchived} conversation(s) archived`,
      `${out.deadEndsTagged} dead-end lead(s) tagged`,
      dedupe.suppressed ? `${out.duplicatesFlagged} duplicate(s) merged` : null,
      out.staleDealsNotified ? `${out.staleDealsNotified} stale deal(s) flagged` : null,
      out.backupTaken ? "backup taken" : null,
    ]
      .filter(Boolean)
      .join(", ");

    if (out.notificationsTrimmed || out.conversationsArchived || out.deadEndsTagged || out.duplicatesFlagged || out.staleDealsNotified) {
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
