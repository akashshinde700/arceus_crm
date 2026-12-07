import { db } from "@/lib/db";
import { sendViaSmtp, smtpConfigured } from "@/lib/mailer";
import { sendWaText, sendWaMedia, waConfigured, guessMediaType, cachedWaState, type EvolutionSettings } from "@/lib/evolution";
import { pickSender, withInstance } from "@/lib/wa-instances";
import { campaignAhead } from "@/lib/campaign-sender";
import { inSendWindow } from "@/lib/autopilot-health";
import { resolveSafeAttachmentPath } from "@/lib/security";

/**
 * Humanized campaign queue.
 *
 * - WhatsApp: waits a RANDOM delay between sends (default 12-120 seconds,
 *   configurable) so Meta cannot fingerprint a bot-like burst pattern.
 * - Email: smaller random delay (default 3-10s) to stay out of spam filters.
 * - Recipients flagged Not-Interested / LOST / Do-Not-Contact are skipped.
 * - Survives server restarts: on boot the scheduler resumes RUNNING campaigns.
 */

const globalQueue = globalThis as unknown as {
  __campaignRunning?: Set<string>;
};

const running: Set<string> = globalQueue.__campaignRunning ?? new Set<string>();
globalQueue.__campaignRunning = running;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function randomInt(min: number, max: number): number {
  const lo = Math.max(1, Math.min(min, max));
  const hi = Math.max(lo, max);
  return Math.floor(lo + Math.random() * (hi - lo + 1));
}

/** Fill {{name}} {{company}} {{city}} {{machine}} variables. */
export function fillVars(
  tpl: string,
  contact?: { name?: string | null; company?: string | null; city?: string | null; machineInterest?: string | null } | null
): string {
  if (!contact) return tpl;
  return tpl
    .replace(/\{\{\s*name\s*\}\}/gi, contact.name?.split(" ")[0] || "there")
    .replace(/\{\{\s*fullname\s*\}\}/gi, contact.name || "there")
    .replace(/\{\{\s*company\s*\}\}/gi, contact.company || "your company")
    .replace(/\{\{\s*city\s*\}\}/gi, contact.city || "your area")
    .replace(/\{\{\s*machine\s*\}\}/gi, contact.machineInterest || "machinery");
}

/** Kick off (or no-op if already processing) a campaign. Fire-and-forget. */
export function kickCampaign(campaignId: string): void {
  if (running.has(campaignId)) return;
  running.add(campaignId);
  processCampaign(campaignId)
    .catch((e) => console.error(`[campaign-queue] campaign ${campaignId} crashed:`, e))
    .finally(() => running.delete(campaignId));
}

/**
 * BOUNCE AUTO-SUPPRESSION.
 * Repeated send failures to the same lead mean the address/number is dead
 * (typo, closed inbox, number no longer on WhatsApp). Burning more sends on
 * it only damages the sender domain / number. After 3 email bounces (7d) or
 * 4 WhatsApp failures (7d) the lead is auto-flagged doNotContact and the
 * owner gets one notification. LOST leads are left alone entirely.
 */
async function maybeAutoSuppress(contactId: string | null, channel: "WHATSAPP" | "EMAIL"): Promise<void> {
  if (!contactId) return;
  try {
    const since = new Date(Date.now() - 7 * 86_400_000);
    const threshold = channel === "EMAIL" ? 3 : 4;
    const counter =
      channel === "EMAIL"
        ? db.emailLog.count({ where: { contactId, status: "FAILED", createdAt: { gte: since } } })
        : db.whatsAppLog.count({ where: { contactId, status: "FAILED", createdAt: { gte: since } } });
    const fails = await counter;
    if (fails < threshold) return;

    const contact = await db.contact.findUnique({
      where: { id: contactId },
      select: { id: true, name: true, status: true, doNotContact: true },
    });
    if (!contact || contact.doNotContact || contact.status === "LOST" || contact.status === "CUSTOMER") return;

    await db.contact.update({ where: { id: contact.id }, data: { doNotContact: true } });
    await db.activity.create({
      data: {
        type: "STATUS_CHANGE",
        content: `Auto-suppressed after ${fails} repeated ${channel === "EMAIL" ? "email bounces" : "WhatsApp failures"} in 7 days (dead contact details).`,
        contactId: contact.id,
      },
    });
    await db.notification.create({
      data: {
        type: "SYSTEM",
        title: `Lead auto-suppressed: ${contact.name}`,
        body: `${fails} ${channel === "EMAIL" ? "emails bounced" : "WhatsApp sends failed"} in the last 7 days, so the autopilot flagged this lead Do-Not-Contact to protect the sender domain/number. Fix the contact details and unflag it to resume outreach.`,
      },
    });
  } catch (e) {
    console.error("[campaign-queue] auto-suppress check failed:", e);
  }
}

/** Resume every RUNNING campaign (called by scheduler on boot + every tick). */
export async function resumeCampaigns(): Promise<number> {
  const camps = await db.campaign.findMany({ where: { status: "RUNNING" }, select: { id: true }, take: 50 });
  let resumed = 0;
  for (const c of camps) {
    if (!running.has(c.id)) {
      kickCampaign(c.id);
      resumed++;
    }
  }
  return resumed;
}

async function pauseForUnlinkedNumber(campaignId: string, name: string, state: string): Promise<void> {
  await db.campaign.update({ where: { id: campaignId }, data: { status: "PAUSED" } });
  await db.notification.create({
    data: {
      type: "SYSTEM",
      title: `Campaign paused: ${name}`,
      body: `The WhatsApp number it sends from is disconnected (${state}). Reconnect it in WhatsApp > My WhatsApp, then press Resume - the remaining leads are still waiting.`,
    },
  });
  console.warn(`[campaign-queue] paused ${campaignId}: sender number ${state}`);
}

async function markCompletedIfDone(campaignId: string): Promise<void> {
  const pending = await db.campaignMessage.count({ where: { campaignId, status: "PENDING" } });
  if (pending === 0) {
    await db.campaign.update({ where: { id: campaignId }, data: { status: "COMPLETED", completedAt: new Date() } });
  }
}

async function processCampaign(campaignId: string): Promise<void> {
  for (;;) {
    const campaign = await db.campaign.findUnique({ where: { id: campaignId } });
    if (!campaign || campaign.status !== "RUNNING") return;
    // One campaign per WhatsApp number at a time (two would double its send
    // rate): wait for the older one on this number to end - the scheduler
    // re-kicks this campaign every minute.
    if (campaign.channel === "WHATSAPP" && !campaign.system && (await campaignAhead(campaign))) return;

    const next = await db.campaignMessage.findFirst({
      where: { campaignId, status: "PENDING" },
      orderBy: { createdAt: "asc" },
    });
    if (!next) {
      await markCompletedIfDone(campaignId);
      return;
    }

    const contact = next.contactId ? await db.contact.findUnique({ where: { id: next.contactId } }) : null;

    // Suppression: never contact Not-Interested / LOST / do-not-contact leads
    if (contact && (contact.doNotContact || contact.status === "LOST")) {
      await db.campaignMessage.update({
        where: { id: next.id },
        data: { status: "SKIPPED", error: "Not interested / do-not-contact" },
      });
      await db.campaign.update({ where: { id: campaignId }, data: { skipped: { increment: 1 } } });
      continue; // no delay for skips
    }
    if (!contact && !next.to) {
      await db.campaignMessage.update({ where: { id: next.id }, data: { status: "SKIPPED", error: "No recipient" } });
      await db.campaign.update({ where: { id: campaignId }, data: { skipped: { increment: 1 } } });
      continue;
    }

    // Human-like random delay BEFORE each send (skipped when the channel is not
    // configured - fail fast instead of burning minutes of waiting)
    const settings = await db.settings.findUnique({ where: { id: "default" } });

    // QUIET SEND WINDOW - never wake a prospect at 3 AM. Outside the window
    // the queue simply stops; the scheduler re-kicks it every tick and sending
    // resumes automatically the moment the window opens. Campaign stays RUNNING.
    if (!inSendWindow(settings)) return;

    const waReady = waConfigured(settings);
    const emailReady = smtpConfigured(settings);
    const [min, max] =
      campaign.channel === "WHATSAPP"
        ? [settings?.waDelayMinSec ?? 12, settings?.waDelayMaxSec ?? 120]
        : [settings?.emailDelayMinSec ?? 3, settings?.emailDelayMaxSec ?? 10];
    let delaySec = 0;
    if ((campaign.channel === "WHATSAPP" && waReady) || (campaign.channel === "EMAIL" && emailReady)) {
      delaySec = randomInt(min, max);
      await sleep(delaySec * 1000);
    }

    // Campaign may have been paused/cancelled while sleeping
    const stillRunning = await db.campaign.findUnique({ where: { id: campaignId }, select: { status: true } });
    if (!stillRunning || stillRunning.status !== "RUNNING") return;

    const rendered = fillVars(campaign.body, contact);
    let status = "SENT";
    let error: string | null = null;

    // Uploaded files live at /uploads/... - the Evolution API gateway needs a full URL
    const origin = settings?.appBaseUrl?.trim() || process.env.APP_BASE_URL || "http://localhost:3000";
    const absUrl = (u: string, base: string) => (u.startsWith("/") ? `${base}${u}` : u);

    if (campaign.channel === "WHATSAPP") {
      const target = contact?.phone || next.to;
      if (!target) {
        status = "SKIPPED";
        error = "No phone number on lead";
      } else if (!waConfigured(settings)) {
        status = "FAILED";
        error = "Evolution API not configured - add WhatsApp gateway in Settings";
      } else {
        const mediaUrl = campaign.mediaUrl?.trim() ? absUrl(campaign.mediaUrl.trim(), origin) : undefined;
        let sender: EvolutionSettings;
        if (campaign.waInstance) {
          // a person's campaign goes out from THEIR number only; if it got
          // unlinked, pause (the leads stay pending) instead of failing them all
          sender = withInstance(settings as unknown as EvolutionSettings, campaign.waInstance);
          const state = await cachedWaState(sender);
          if (state && state !== "open") {
            await pauseForUnlinkedNumber(campaign.id, campaign.name, state);
            return;
          }
        } else {
          // each lead hears from its owner's own number when linked (spreads load across numbers)
          sender = await pickSender(settings as unknown as EvolutionSettings, { contactId: contact?.id });
        }
        const res = mediaUrl
          ? await sendWaMedia(sender, target, mediaUrl, rendered)
          : await sendWaText(sender, target, rendered);
        status = res.ok ? "SENT" : "FAILED";
        error = res.ok ? null : res.error || "WhatsApp send failed";
        if (res.ok && contact) {
          await db.whatsAppLog.create({
            data: {
              toPhone: target,
              message: rendered + (campaign.mediaUrl ? `\n[Media: ${campaign.mediaUrl}]` : ""),
              mediaUrl: campaign.mediaUrl?.trim() || null,
              status: "SENT",
              contactId: contact.id,
            },
          });
          await db.activity.create({
            data: {
              type: "WHATSAPP",
              content: `Campaign "${campaign.name}" WhatsApp sent (${delaySec}s human delay)${campaign.mediaUrl ? " with media" : ""}`,
              contactId: contact.id,
            },
          });
        } else if (!res.ok) {
          // failed sends get logged too - the auto-suppression watchdog needs them
          await db.whatsAppLog
            .create({
              data: {
                toPhone: target,
                message: rendered,
                status: "FAILED",
                error: error || "send failed",
                template: "CAMPAIGN",
                contactId: contact?.id ?? null,
              },
            })
            .catch(() => {});
          await maybeAutoSuppress(contact?.id ?? null, "WHATSAPP");
        }
      }
    } else {
      // EMAIL
      const target = contact?.email || next.to;
      if (!target || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(target)) {
        status = "SKIPPED";
        error = "No valid email on lead";
      } else if (!smtpConfigured(settings)) {
        status = "FAILED";
        error = "SMTP not configured - add email credentials in Settings";
      } else {
        // Prefer the multi-file attachment list, fall back to the single media file
        let attachments: { filename?: string; path: string }[] | undefined;
        if (campaign.attachments) {
          try {
            const list = JSON.parse(campaign.attachments) as { url: string; filename?: string }[];
            attachments = list
              .filter((a) => a?.url)
              .map((a) => {
                const resolved = resolveSafeAttachmentPath(a.url);
                if (!resolved) return null;
                return {
                  filename: a.filename || a.url.split("/").pop() || "attachment",
                  path: resolved,
                };
              })
              .filter((x): x is { filename: string; path: string } => x !== null);
          } catch {
            attachments = undefined;
          }
        }
        if (!attachments?.length && campaign.mediaUrl?.trim()) {
          const resolvedMedia = resolveSafeAttachmentPath(campaign.mediaUrl.trim());
          if (resolvedMedia) {
            attachments = [{ filename: fileNameFromUrl(absUrl(campaign.mediaUrl.trim(), origin)), path: resolvedMedia }];
          }
        }
        const res = await sendViaSmtp(settings as never, {
          to: target,
          fromName: campaign.fromName || undefined,
          subject: fillVars(campaign.subject || `Hello ${contact?.name?.split(" ")[0] || "there"}`, contact),
          body: `${rendered}\n\n${(campaign.signature ?? settings?.emailSignature) || ""}`,
          attachments,
        });
        status = res.ok ? "SENT" : "FAILED";
        error = res.ok ? null : res.error || "SMTP send failed";
        if (contact) {
          await db.emailLog.create({
            data: {
              toEmail: target,
              subject: fillVars(campaign.subject || "Hello", contact),
              body: rendered,
              attachments: attachments?.length ? campaign.attachments ?? JSON.stringify([{ url: campaign.mediaUrl as string }]) : null,
              status: res.ok ? "SENT" : "FAILED",
              error: res.ok ? null : error,
              contactId: contact.id,
            },
          });
          if (res.ok) {
            await db.activity.create({
              data: {
                type: "EMAIL",
                content: `Campaign "${campaign.name}" email sent (${delaySec}s delay)${attachments?.length ? ` with ${attachments.length} attachment${attachments.length > 1 ? "s" : ""}` : ""}`,
                contactId: contact.id,
              },
            });
          } else {
            await maybeAutoSuppress(contact.id, "EMAIL");
          }
        }
      }
    }

    await db.campaignMessage.update({
      where: { id: next.id },
      data: { status, error, sentAt: status === "SENT" ? new Date() : null },
    });
    if (status === "SENT") {
      await db.campaign.update({ where: { id: campaignId }, data: { sent: { increment: 1 } } });
    } else if (status === "FAILED") {
      await db.campaign.update({ where: { id: campaignId }, data: { failed: { increment: 1 } } });
    } else {
      await db.campaign.update({ where: { id: campaignId }, data: { skipped: { increment: 1 } } });
    }

    await markCompletedIfDone(campaignId);
  }
}

function fileNameFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const last = u.pathname.split("/").filter(Boolean).pop();
    if (last) return last;
  } catch {
    // not a parseable URL - fall through
  }
  return guessMediaType(url) === "image" ? "catalog.jpg" : "catalog.pdf";
}
