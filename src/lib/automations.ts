import { db } from "@/lib/db";
import { sendViaSmtp, smtpConfigured } from "@/lib/mailer";
import { sendWaText, waConfigured } from "@/lib/evolution";
import { fillVars, kickCampaign } from "@/lib/campaign-queue";

/**
 * Automation engine (runs every minute via the scheduler):
 *
 * 1. OWNER ALERT  - follow-up overdue by >= 24h and no alert yet
 *    -> in-app Notification so "mujhe bhi pata chale".
 *
 * 2. CUSTOMER NUDGE - follow-up overdue by >= missedFollowUpDays (default 10)
 *    -> auto WhatsApp + Email reminder to the customer (skips Not-Interested),
 *    -> Notification for the owner confirming what was sent.
 *
 * 3. NOT-INTERESTED COOL-DOWN - LOST leads resurface after
 *    notInterestedCooldownDays (default 10); owner gets a digest notification
 *    and the leads appear in the "Re-approach" list.
 */

export interface AutomationRunResult {
  ownerAlerts: number;
  customerNudges: { whatsapp: boolean; email: boolean; contact: string }[];
  cooldownReady: number;
  errors: string[];
}

async function getSettings() {
  let s = await db.settings.findUnique({ where: { id: "default" } });
  if (!s) s = await db.settings.create({ data: { id: "default" } });
  return s;
}

export async function runAutomations(): Promise<AutomationRunResult> {
  const s = await getSettings();
  const now = new Date();
  const result: AutomationRunResult = { ownerAlerts: 0, customerNudges: [], cooldownReady: 0, errors: [] };

  // ---------- 1 + 2: overdue follow-ups ----------
  const overdue = await db.followUp.findMany({
    where: { status: "PENDING", dueDate: { lt: now } },
    include: { contact: true },
    take: 200,
    orderBy: { dueDate: "asc" },
  });

  for (const f of overdue) {
    const hoursOver = (now.getTime() - new Date(f.dueDate).getTime()) / 3_600_000;

    // 1) owner alert once, after 24h overdue
    if (!f.ownerAlertedAt && hoursOver >= 24) {
      await db.notification.create({
        data: {
          type: "FOLLOW_UP_OVERDUE",
          title: `Follow-up overdue: ${f.title}`,
          body: `${f.contact?.name || "Lead"} - due ${new Date(f.dueDate).toLocaleDateString("en-IN")} (${Math.floor(hoursOver / 24)}d overdue)`,
        },
      });
      await db.followUp.update({ where: { id: f.id }, data: { ownerAlertedAt: now } });
      result.ownerAlerts++;
    }

    // 2) customer nudge after missedFollowUpDays
    const daysOver = hoursOver / 24;
    if (!f.customerNudgedAt && daysOver >= (s.missedFollowUpDays || 10)) {
      const c = f.contact;
      if (!c || c.doNotContact || c.status === "LOST") {
        // suppressed lead - just mark so we never retry
        await db.followUp.update({ where: { id: f.id }, data: { customerNudgedAt: now } });
        continue;
      }
      const sentWa = await sendNudgeWhatsApp(s, c, f.title);
      const sentEmail = await sendNudgeEmail(s, c);
      await db.followUp.update({ where: { id: f.id }, data: { customerNudgedAt: now } });
      result.customerNudges.push({ contact: c.name, whatsapp: sentWa, email: sentEmail });

      await db.notification.create({
        data: {
          type: "FOLLOW_UP_ESCALATED",
          title: `Auto-reminder sent to ${c.name}`,
          body: [
            sentWa ? "WhatsApp reminder delivered" : null,
            sentEmail ? "Email reminder delivered" : null,
            !sentWa && !sentEmail ? "Could not reach - configure WhatsApp/SMTP in Settings" : null,
          ]
            .filter(Boolean)
            .join(" - "),
        },
      });
    }
  }

  // ---------- 3: not-interested cool-down ----------
  const cooldownCutoff = new Date(now.getTime() - (s.notInterestedCooldownDays || 10) * 86_400_000);
  const ready = await db.contact.findMany({
    where: { status: "LOST", notInterestedAt: { lte: cooldownCutoff }, cooldownNotified: false },
    select: { id: true, name: true },
    take: 200,
  });
  if (ready.length > 0) {
    await db.notification.create({
      data: {
        type: "COOLDOWN_READY",
        title: `${ready.length} lead${ready.length > 1 ? "s" : ""} ready for re-approach`,
        body: `${ready.length} Not-Interested lead(s) completed the ${s.notInterestedCooldownDays || 10}-day cool-down. Open Leads -> Not Interested tab to re-approach.`,
      },
    });
    await db.contact.updateMany({
      where: { id: { in: ready.map((r) => r.id) } },
      data: { cooldownNotified: true },
    });
    result.cooldownReady = ready.length;
  }

  return result;
}

async function sendNudgeWhatsApp(
  s: Awaited<ReturnType<typeof getSettings>>,
  c: { id: string; name: string; phone: string | null; company: string | null },
  followUpTitle: string
): Promise<boolean> {
  if (!c.phone || !waConfigured(s)) return false;
  try {
    const text = fillVars(s.followUpNudgeWaBody, { name: c.name, company: c.company });
    const res = await sendWaText(s, c.phone, text);
    await db.whatsAppLog.create({
      data: {
        toPhone: c.phone,
        message: text,
        status: res.ok ? "SENT" : "FAILED",
        template: "AUTO_NUDGE",
        contactId: c.id,
      },
    });
    await db.activity.create({
      data: {
        type: "WHATSAPP",
        content: `Auto follow-up reminder sent (overdue follow-up: ${followUpTitle})`,
        contactId: c.id,
      },
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function sendNudgeEmail(
  s: Awaited<ReturnType<typeof getSettings>>,
  c: { id: string; name: string; email: string | null; company: string | null }
): Promise<boolean> {
  if (!c.email || !smtpConfigured(s)) return false;
  try {
    const subject = fillVars(s.followUpNudgeEmailSubject, { name: c.name, company: c.company });
    const body = `${fillVars(s.followUpNudgeEmailBody, { name: c.name, company: c.company })}\n\n${s.emailSignature || ""}`;
    const res = await sendViaSmtp(s, { to: c.email, subject, body });
    await db.emailLog.create({
      data: {
        toEmail: c.email,
        subject,
        body,
        status: res.ok ? "SENT" : "FAILED",
        error: res.ok ? null : res.error || null,
        contactId: c.id,
      },
    });
    if (res.ok) {
      await db.activity.create({
        data: { type: "EMAIL", content: "Auto follow-up reminder email sent", contactId: c.id },
      });
    }
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Auto Outreach: enroll freshly imported leads into intro email + WhatsApp
 * campaigns (with catalog media). Called by every import endpoint.
 */
export async function enrollAutoOutreach(
  contactIds: string[],
  sourceLabel: string
): Promise<{ emailCampaignId: string | null; waCampaignId: string | null; enrolled: number }> {
  const s = await getSettings();
  if (!s.autoOutreachEnabled || contactIds.length === 0) {
    return { emailCampaignId: null, waCampaignId: null, enrolled: 0 };
  }

  const contacts = await db.contact.findMany({
    where: { id: { in: contactIds }, status: "NEW", doNotContact: false },
  });
  if (contacts.length === 0) return { emailCampaignId: null, waCampaignId: null, enrolled: 0 };

  const stamp = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  const media = s.autoOutreachMediaUrl?.trim() || null;
  let emailCampaignId: string | null = null;
  let waCampaignId: string | null = null;
  let enrolled = 0;

  const emailContacts = contacts.filter((c) => c.email && c.email.includes("@"));
  if (emailContacts.length > 0) {
    const camp = await db.campaign.create({
      data: {
        name: `Auto Outreach - Email - ${sourceLabel} (${stamp})`,
        channel: "EMAIL",
        subject: s.autoOutreachEmailSubject,
        body: s.autoOutreachEmailBody,
        mediaUrl: media,
        system: true,
        total: emailContacts.length,
        messages: {
          create: emailContacts.map((c) => ({
            contactId: c.id,
            to: c.email as string,
            toName: c.name,
          })),
        },
      },
    });
    emailCampaignId = camp.id;
    enrolled += emailContacts.length;
  }

  const waContacts = contacts.filter((c) => c.phone);
  if (waContacts.length > 0) {
    const camp = await db.campaign.create({
      data: {
        name: `Auto Outreach - WhatsApp - ${sourceLabel} (${stamp})`,
        channel: "WHATSAPP",
        body: s.autoOutreachWaBody,
        mediaUrl: media,
        system: true,
        total: waContacts.length,
        messages: {
          create: waContacts.map((c) => ({
            contactId: c.id,
            to: c.phone as string,
            toName: c.name,
          })),
        },
      },
    });
    waCampaignId = camp.id;
    enrolled += waContacts.length;
  }

  if (enrolled > 0) {
    await db.notification.create({
      data: {
        type: "IMPORT",
        title: `Auto Outreach started for ${enrolled} new lead${enrolled > 1 ? "s" : ""}`,
        body: `${sourceLabel} import - intro email + WhatsApp with random human delays is now sending automatically.`,
      },
    });
  }

  if (emailCampaignId) kickCampaign(emailCampaignId);
  if (waCampaignId) kickCampaign(waCampaignId);

  return { emailCampaignId, waCampaignId, enrolled };
}
