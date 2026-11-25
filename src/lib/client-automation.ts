import { db } from "@/lib/db";
import { kickCampaign } from "@/lib/campaign-queue";
import { startClientHunt } from "@/lib/client-scraper";
import { smtpConfigured } from "@/lib/mailer";
import { waConfigured } from "@/lib/evolution";
/**
 * CLIENT AUTOPILOT - the software runs itself, the owner does nothing.
 *
 * Every 60s (via the scheduler) tickClientAutomation() does two things:
 *
 * 1. AUTO HUNT - for every active client with autoHuntEnabled whose
 *    nextHuntAt is due (and who has no hunt running): start a hunt in the
 *    least-covered ICP location. The hunt imports prospects + auto-enriches
 *    their contact details (existing client-scraper pipeline).
 *
 * 2. AUTO OUTREACH - for every active client with autoOutreachEnabled:
 *    enroll fresh, high-scoring prospects (score >= minScore, never messaged
 *    before, doNotContact off) into a client-branded EMAIL / WHATSAPP
 *    campaign. A per-client daily cap (maxOutreachPerDay) keeps sending
 *    slow and human - the counter resets at midnight (IST business date).
 *
 * Safety rails:
 * - nextHuntAt is booked BEFORE the heavy work (no overlap on the next tick)
 * - a client can never have two RUNNING hunts
 * - prospects already having any CampaignMessage are never re-enrolled
 * - LOST / doNotContact prospects are always skipped (also enforced by the
 *   campaign queue itself at send time)
 */

const globalClientAuto = globalThis as unknown as { __clientAutoTicking?: boolean };

function dayStamp(d = new Date()): string {
  // IST business day so the cap resets at midnight IST
  const ist = new Date(d.getTime() + 5.5 * 3_600_000);
  return ist.toISOString().slice(0, 10);
}

function normalizeLocation(loc: string): string {
  return loc.trim().replace(/\s+/g, " ");
}

/** Pick the ICP location with the fewest prospects so coverage rotates. */
async function pickLeastCoveredLocation(client: {
  icpLocations: string;
}): Promise<string | null> {
  const locations = client.icpLocations
    .split(",")
    .map(normalizeLocation)
    .filter(Boolean)
    .slice(0, 6);
  if (!locations.length) return null;

  const prospects = await db.contact.findMany({
    where: { clientId: client.id },
    select: { city: true },
  });
  const counts = new Map<string, number>();
  for (const p of prospects) {
    const city = (p.city || "").trim();
    if (!city) continue;
    counts.set(city, (counts.get(city) || 0) + 1);
  }
  let best = locations[0];
  let bestCount = Number.MAX_SAFE_INTEGER;
  for (const loc of locations) {
    const city = loc.split(",")[0].trim();
    const c = counts.get(city) || counts.get(city.toLowerCase()) || 0;
    if (c < bestCount) {
      best = loc;
      bestCount = c;
    }
  }
  return best;
}

/** Remaining outreach budget for a client today (IST day stamp). */
export function remainingOutreachBudget(client: {
  maxOutreachPerDay: number;
  outreachSentToday: number;
  outreachDayStamp: string | null;
}): number {
  const today = dayStamp();
  const sent = client.outreachDayStamp === today ? client.outreachSentToday : 0;
  return Math.max(0, client.maxOutreachPerDay - sent);
}

/**
 * The autopilot tick - called every 60s by the scheduler.
 * One tick starts at most 1 hunt (heavy) and enrolls outreach for all ready
 * clients (light - the campaign queue does the actual sending).
 */
export async function tickClientAutomation(): Promise<void> {
  if (globalClientAuto.__clientAutoTicking) return;
  globalClientAuto.__clientAutoTicking = true;
  try {
    // master pause (autopilot control) gates the outbound engines
    const s = await db.settings.findUnique({ where: { id: "default" }, select: { autopilotPaused: true } });
    if (s?.autopilotPaused) return;
    await tickAutoHunt();
    await tickAutoOutreach();
  } catch (e) {
    console.error("[client-autopilot] tick failed:", e);
  } finally {
    globalClientAuto.__clientAutoTicking = false;
  }
}

/* --------------------------- AUTO HUNT --------------------------- */

async function tickAutoHunt(): Promise<void> {
  const now = new Date();
  const due = await db.clientProfile.findMany({
    where: {
      active: true,
      autoHuntEnabled: true,
      scrapeStatus: "READY",
      nextHuntAt: { lte: now },
    },
    take: 3,
    orderBy: { nextHuntAt: "asc" },
  });

  for (const client of due) {
    // never overlap: one RUNNING hunt per client
    const running = await db.clientHunt.findFirst({
      where: { clientId: client.id, status: "RUNNING" },
      select: { id: true },
    });
    if (running) continue;

    // Book the next slot BEFORE the heavy work (same pattern as AI Hunter)
    const interval = Math.max(1, client.huntIntervalHours || 24);
    await db.clientProfile
      .update({
        where: { id: client.id },
        data: { nextHuntAt: new Date(Date.now() + interval * 3_600_000) },
      })
      .catch(() => {});

    const location = await pickLeastCoveredLocation(client);
    const started = await startClientHunt(client.id, {
      location: location || undefined,
      count: Math.max(3, Math.min(30, client.maxProspectsPerHunt || 10)),
      minScore: Math.max(0, Math.min(100, client.minScore || 75)),
      trigger: "AUTO",
    });

    if (started.ok) {
      console.log(
        `[client-autopilot] hunt started for "${client.name}" @ ${location || "default"} (next in ${interval}h)`
      );
    } else {
      await db.notification
        .create({
          data: {
            type: "SYSTEM",
            title: `Autopilot hunt could not start - ${client.name}`,
            body: started.error || "Unknown reason",
          },
        })
        .catch(() => {});
    }
  }
}

/* ------------------------- AUTO OUTREACH ------------------------- */

interface EnrollableProspect {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  score: number;
  city: string | null;
  company: string | null;
}

// one "channel not configured" warning per client per day (never spam)
const warnNotified = new Map<string, string>(); // clientId -> dayStamp

async function tickAutoOutreach(): Promise<void> {
  const settings = await db.settings.findUnique({ where: { id: "default" } });
  const emailReady = smtpConfigured(settings);
  const waReady = waConfigured(settings);

  const clients = await db.clientProfile.findMany({
    where: {
      active: true,
      autoOutreachEnabled: true,
      scrapeStatus: "READY",
    },
    take: 20,
  });

  for (const client of clients) {
    const budget = remainingOutreachBudget(client);
    if (budget <= 0) continue;

    const channel = (client.outreachChannel || "BOTH").toUpperCase();
    if (!["EMAIL", "WHATSAPP", "BOTH"].includes(channel)) continue;

    const emailTemplate = client.emailBody?.trim();
    const waTemplate = client.waBody?.trim();
    const wantEmail = (channel === "EMAIL" || channel === "BOTH") && Boolean(emailTemplate);
    const wantWa = (channel === "WHATSAPP" || channel === "BOTH") && Boolean(waTemplate);

    // Don't enroll if the channel cannot actually send - otherwise messages
    // would fail one by one and burn the daily cap for nothing.
    const needEmail = wantEmail && !emailReady;
    const needWa = wantWa && !waReady;
    if ((wantEmail && needEmail) || (wantWa && needWa)) {
      // at least warn the owner once per day, only if there is something to send
      const today = dayStamp();
      if (warnNotified.get(client.id) !== today) {
        const haveEmailCap = wantEmail && needEmail;
        const haveWaCap = wantWa && needWa;
        await db.notification
          .create({
            data: {
              type: "SYSTEM",
              title: `Autopilot waiting - ${client.name}`,
              body: haveEmailCap && haveWaCap
                ? "Auto outreach is ON but neither SMTP nor WhatsApp (Evolution API) is configured in Settings. Configure at least one and it starts sending automatically."
                : haveEmailCap
                  ? "Auto outreach is ON but SMTP email is not configured in Settings. Add credentials and it starts sending automatically."
                  : "Auto outreach is ON but WhatsApp (Evolution API) is not configured in Settings. Add credentials and it starts sending automatically.",
            },
          })
          .catch(() => {});
        warnNotified.set(client.id, today);
      }
      continue;
    }

    // Fresh + good enough + never messaged before
    const prospects = await db.contact.findMany({
      where: {
        clientId: client.id,
        status: "NEW",
        doNotContact: false,
        score: { gte: Math.max(0, Math.min(100, client.minScore || 75)) },
      },
      orderBy: { score: "desc" },
      take: 60,
      select: { id: true, name: true, email: true, phone: true, score: true, city: true, company: true },
    });

    // skip anyone who was already successfully messaged or is queued
    // (FAILED/SKIPPED attempts do NOT block - they get retried another day)
    const messaged = await db.campaignMessage.findMany({
      where: { contactId: { in: prospects.map((p) => p.id) }, status: { in: ["PENDING", "SENT"] } },
      select: { contactId: true },
    });
    const alreadyMessaged = new Set(messaged.map((m) => m.contactId));
    const fresh: EnrollableProspect[] = prospects.filter((p) => !alreadyMessaged.has(p.id));
    if (!fresh.length) continue;

    const emailRecipients = wantEmail ? fresh.filter((p) => p.email?.includes("@")).slice(0, budget) : [];
    const waBudget = Math.max(0, budget - emailRecipients.length);
    const waRecipients = wantWa ? fresh.filter((p) => p.phone && !emailRecipients.some((e) => e.id === p.id)).slice(0, waBudget) : [];

    if (!emailRecipients.length && !waRecipients.length) continue;

    const signature = [client.senderName || client.contactName || "", client.name, client.website]
      .filter(Boolean)
      .join("\n")
      .trim();
    const stamp = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    let totalSent = 0;

    if (emailRecipients.length) {
      const campaign = await db.campaign.create({
        data: {
          name: `Autopilot - ${client.name} - Email (${stamp})`,
          channel: "EMAIL",
          status: "RUNNING",
          subject: client.emailSubject?.trim() || `Hello from ${client.name}`,
          body: emailTemplate as string,
          mediaUrl: client.mediaUrl?.trim() || null,
          system: true,
          fromName: client.senderName || client.name,
          signature,
          total: emailRecipients.length,
          messages: {
            create: emailRecipients.map((c) => ({
              contactId: c.id,
              to: c.email as string,
              toName: c.name,
            })),
          },
        },
      });
      totalSent += emailRecipients.length;
      kickCampaign(campaign.id);
      await db.notification
        .create({
          data: {
            type: "SYSTEM",
            title: `Autopilot email outreach - ${client.name}`,
            body: `${emailRecipients.length} prospect(s) enrolled (daily cap ${client.maxOutreachPerDay}). Sending with 3-10s humanized delays.`,
          },
        })
        .catch(() => {});
    }

    if (waRecipients.length) {
      const campaign = await db.campaign.create({
        data: {
          name: `Autopilot - ${client.name} - WhatsApp (${stamp})`,
          channel: "WHATSAPP",
          status: "RUNNING",
          body: waTemplate as string,
          mediaUrl: client.mediaUrl?.trim() || null,
          system: true,
          fromName: client.senderName || client.name,
          signature,
          total: waRecipients.length,
          messages: {
            create: waRecipients.map((c) => ({
              contactId: c.id,
              to: c.phone as string,
              toName: c.name,
            })),
          },
        },
      });
      totalSent += waRecipients.length;
      kickCampaign(campaign.id);
      await db.notification
        .create({
          data: {
            type: "SYSTEM",
            title: `Autopilot WhatsApp outreach - ${client.name}`,
            body: `${waRecipients.length} prospect(s) enrolled (daily cap ${client.maxOutreachPerDay}). Sending with 12-60s humanized delays.`,
          },
        })
        .catch(() => {});
    }

    if (totalSent > 0) {
      const today = dayStamp();
      const prior = client.outreachDayStamp === today ? client.outreachSentToday : 0;
      await db.clientProfile.update({
        where: { id: client.id },
        data: { outreachSentToday: prior + totalSent, outreachDayStamp: today },
      });
    }
  }
}
