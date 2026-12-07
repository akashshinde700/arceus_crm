import { db } from "@/lib/db";
import { sendViaSmtp, smtpConfigured } from "@/lib/mailer";
import { sendWaText, waConfigured } from "@/lib/evolution";
import { pickSender } from "@/lib/wa-instances";
import { fillVars, kickCampaign } from "@/lib/campaign-queue";
import { runAiAgentTasks } from "@/lib/ai-agents";
import { inSendWindow } from "@/lib/autopilot-health";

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
 *
 * 4. AUTO TOUCH - outreach sent but no reply for autoTouchDays (default 4)
 *    -> ONE gentle follow-up WhatsApp + Email per lead (once per outreach phase).
 */

export interface AutomationRunResult {
  ownerAlerts: number;
  customerNudges: { whatsapp: boolean; email: boolean; contact: string }[];
  cooldownReady: number;
  touches: { contact: string; whatsapp: boolean; email: boolean }[];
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
  const result: AutomationRunResult = { ownerAlerts: 0, customerNudges: [], cooldownReady: 0, touches: [], errors: [] };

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

    // 2) customer nudge after missedFollowUpDays - only inside the quiet-hour
    //    send window, so reminders never land at odd hours
    const daysOver = hoursOver / 24;
    if (!f.customerNudgedAt && daysOver >= (s.missedFollowUpDays || 10)) {
      const c = f.contact;
      if (!c || c.doNotContact || c.status === "LOST") {
        // suppressed lead - just mark so we never retry
        await db.followUp.update({ where: { id: f.id }, data: { customerNudgedAt: now } });
        continue;
      }
      if (!inSendWindow(s)) continue; // outside the window - retry on the next tick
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

  // ---------- 3: not-interested cool-down + AUTO RE-APPROACH ----------
  const cooldownCutoff = new Date(now.getTime() - (s.notInterestedCooldownDays || 10) * 86_400_000);
  const ready = await db.contact.findMany({
    where: { status: "LOST", notInterestedAt: { lte: cooldownCutoff }, cooldownNotified: false },
    select: { id: true, name: true, email: true, phone: true, company: true, doNotContact: true },
    take: 200,
  });
  if (ready.length > 0) {
    // Resurface + auto re-approach: the cool-down is over, the lead comes back
    // into the pipeline on its own and gets one gentle "requirement wapas aaya?"
    // email / WhatsApp. Nothing for the owner to do.
    let reapproachEnrolled = 0;
    if (s.autoReapproachEnabled) {
      try {
        reapproachEnrolled = await enrollReapproach(s, ready);
      } catch (e) {
        result.errors.push(e instanceof Error ? e.message : "auto re-approach failed");
      }
    }
    await db.notification.create({
      data: {
        type: "COOLDOWN_READY",
        title: `${ready.length} lead${ready.length > 1 ? "s" : ""} ready for re-approach`,
        body: reapproachEnrolled > 0
          ? `${ready.length} Not-Interested lead(s) completed the ${s.notInterestedCooldownDays || 10}-day cool-down. Auto re-approach started for ${reapproachEnrolled} of them (gentle follow-up email${s.sendWindowEnabled ? " inside the send window" : ""}).`
          : `${ready.length} Not-Interested lead(s) completed the ${s.notInterestedCooldownDays || 10}-day cool-down. Open Leads -> Not Interested tab to re-approach.`,
      },
    });
    await db.contact.updateMany({
      where: { id: { in: ready.map((r) => r.id) } },
      data: { cooldownNotified: true },
    });
    result.cooldownReady = ready.length;
  }

  // ---------- 4: auto follow-up touch (outreach sent, no reply) ----------
  try {
    result.touches = await runAutoTouches(s, now);
  } catch (e) {
    result.errors.push(e instanceof Error ? e.message : "auto touch failed");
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
    const res = await sendWaText(await pickSender(s, { contactId: c.id }), c.phone, text);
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

/**
 * AUTO RE-APPROACH - one gentle follow-up to leads whose not-interested
 * cool-down just finished. Resurfaces them (LOST -> CONTACTED) and enrolls
 * them into a single humanized email / WhatsApp campaign. Respect the quiet
 * send window and the configured channels; never touches do-not-contact.
 */
async function enrollReapproach(
  s: Awaited<ReturnType<typeof getSettings>>,
  ready: { id: string; name: string; email: string | null; phone: string | null; company: string | null; doNotContact: boolean }[]
): Promise<number> {
  const eligible = ready.filter((r) => !r.doNotContact && (r.email || r.phone));
  if (!eligible.length) return 0;
  if (!inSendWindow(s)) return 0; // wait for the window - next tick re-fires (cooldownNotified is set after)
  const stamp = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  const days = s.notInterestedCooldownDays || 10;
  let enrolled = 0;
  let emailCampaignId: string | null = null;
  let waCampaignId: string | null = null;

  const emailReady = eligible.filter((r) => r.email && r.email.includes("@"));
  if (emailReady.length && smtpConfigured(s)) {
    const camp = await db.campaign.create({
      data: {
        name: `Auto Re-approach - Email (${stamp})`,
        channel: "EMAIL",
        subject: s.autoReapproachEmailSubject || "Still here if you need us",
        body: s.autoReapproachEmailBody || "Hi {{name}}, if your machinery requirement is back, just reply and I will send a fresh quotation.",
        system: true,
        total: emailReady.length,
        messages: {
          create: emailReady.map((c) => ({ contactId: c.id, to: c.email as string, toName: c.name })),
        },
      },
    });
    emailCampaignId = camp.id;
    enrolled += emailReady.length;
  }

  const waReady = eligible.filter((r) => r.phone && !(r.email && emailReady.some((e) => e.id === r.id)));
  if (waReady.length && waConfigured(s)) {
    const camp = await db.campaign.create({
      data: {
        name: `Auto Re-approach - WhatsApp (${stamp})`,
        channel: "WHATSAPP",
        body: `Hi {{name}}, we spoke earlier about machinery for {{company}} and you had put it on hold. If the requirement is back, just reply here and I will share an updated quotation.`,
        system: true,
        total: waReady.length,
        messages: {
          create: waReady.map((c) => ({ contactId: c.id, to: c.phone as string, toName: c.name })),
        },
      },
    });
    waCampaignId = camp.id;
    enrolled += waReady.length;
  }

  if (emailCampaignId) kickCampaign(emailCampaignId);
  if (waCampaignId) kickCampaign(waCampaignId);

  if (enrolled > 0) {
    // resurface the re-approached leads so the campaign queue does not skip them
    const contactedIds = [...emailReady.map((r) => r.id), ...waReady.map((r) => r.id)];
    await db.contact.updateMany({
      where: { id: { in: contactedIds } },
      data: { status: "CONTACTED" },
    });
    for (const c of contactedIds) {
      await db.activity.create({
        data: {
          type: "NOTE",
          content: `Auto re-approach started after the ${days}-day cool-down - lead resurfaced to CONTACTED and enrolled into the gentle follow-up campaign.`,
          contactId: c,
        },
      });
    }
    await db.notification.create({
      data: {
        type: "SYSTEM",
        title: `Auto re-approach started for ${enrolled} lead${enrolled > 1 ? "s" : ""}`,
        body: `Cooled-down leads resurfaced with one polite follow-up (email${waReady.length ? " + WhatsApp" : ""}). Sending with humanized delays.`,
      },
    });
  }
  return enrolled;
}

/* ------------------------------------------------------------------ */
/* 4. AUTO TOUCH - one gentle follow-up when outreach got no reply      */
/* ------------------------------------------------------------------ */

export interface TouchResult {
  contact: string;
  whatsapp: boolean;
  email: boolean;
}

/**
 * Find leads where the last outreach (Auto Outreach / campaign / manual)
 * went out >= autoTouchDays ago and NOTHING happened since (no inbound
 * reply, no touch already sent). Send ONE gentle WhatsApp + Email touch.
 * Detection is log-based, so it survives restarts without extra state.
 */
async function runAutoTouches(
  s: Awaited<ReturnType<typeof getSettings>>,
  now: Date
): Promise<TouchResult[]> {
  if (!s.autoTouchEnabled) return [];
  if (!inSendWindow(s)) return []; // quiet hours - touches wait for the window
  const days = Math.max(1, Math.min(30, s.autoTouchDays || 4));
  const cutoff = new Date(now.getTime() - days * 86_400_000);
  const window90 = new Date(now.getTime() - 90 * 86_400_000);

  // recent outreach logs (any sender) - last one per contact
  const [waLogs, emailLogs] = await Promise.all([
    db.whatsAppLog.findMany({
      where: { contactId: { not: null }, status: "SENT", createdAt: { gte: window90, lte: cutoff } },
      select: { contactId: true, createdAt: true, template: true },
      orderBy: { createdAt: "desc" },
      take: 400,
    }),
    db.emailLog.findMany({
      where: { contactId: { not: null }, status: "SENT", createdAt: { gte: window90, lte: cutoff } },
      select: { contactId: true, createdAt: true, body: true },
      orderBy: { createdAt: "desc" },
      take: 400,
    }),
  ]);

  const lastOutreach = new Map<string, Date>();
  const touched = new Set<string>();
  for (const l of waLogs) {
    const cid = l.contactId as string;
    if (!lastOutreach.has(cid)) lastOutreach.set(cid, new Date(l.createdAt));
    if (l.template === "AUTO_TOUCH") touched.add(cid);
  }
  for (const l of emailLogs) {
    const cid = l.contactId as string;
    if (!lastOutreach.has(cid)) lastOutreach.set(cid, new Date(l.createdAt));
    if ((l.body || "").startsWith("[Auto-Touch]")) touched.add(cid);
  }

  // leads where the LAST outreach is older than the silence window
  const candidates = [...lastOutreach.entries()]
    .filter(([cid, at]) => at <= cutoff && !touched.has(cid))
    .sort((a, b) => a[1].getTime() - b[1].getTime())
    .slice(0, 8);

  const results: TouchResult[] = [];
  for (const [cid] of candidates) {
    const c = await db.contact.findUnique({
      where: { id: cid },
      select: {
        id: true, name: true, email: true, phone: true, company: true, status: true,
        doNotContact: true, machineInterest: true, score: true, assignedToId: true,
        city: true,
      },
    });
    if (!c || c.doNotContact || c.status === "LOST") continue;
    if (c.status === "CUSTOMER") continue; // active customers are handled by follow-up nudges

    // did the lead reply AFTER the last outreach? (any inbound chat message)
    const lastIn = await db.chatMessage.findFirst({
      where: { direction: "IN", conversation: { contactId: cid } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    if (lastIn && new Date(lastIn.createdAt) > (lastOutreach.get(cid) as Date)) continue;

    const vars = { name: c.name.split(" ")[0] || c.name, company: c.company, city: c.city, machine: c.machineInterest };
    const sentWa = await sendTouchWhatsApp(s, c, vars);
    const sentEmail = await sendTouchEmail(s, c, vars);
    if (!sentWa && !sentEmail) continue; // nothing configured - retry next tick is pointless anyway, mark below

    await db.contact.update({ where: { id: c.id }, data: { score: Math.min(100, c.score + 2) } });
    await db.activity.create({
      data: {
        type: sentWa ? "WHATSAPP" : "EMAIL",
        content: `Auto follow-up touch sent (no reply for ${days}d after outreach)${sentWa ? " - WhatsApp" : ""}${sentEmail ? " + Email" : ""}`,
        contactId: c.id,
      },
    });
    await db.notification.create({
      data: {
        type: "SYSTEM",
        title: `Auto touch sent to ${c.name}`,
        body: [
          sentWa ? "WhatsApp" : null,
          sentEmail ? "Email" : null,
        ]
          .filter(Boolean)
          .join(" + ") + ` - no reply for ${days} days after the last outreach, so a gentle follow-up went out.`,
      },
    });
    results.push({ contact: c.name, whatsapp: sentWa, email: sentEmail });
  }

  return results;
}

const AUTO_TOUCH_EMAIL_MARKER = "[Auto-Touch]";

async function sendTouchWhatsApp(
  s: Awaited<ReturnType<typeof getSettings>>,
  c: { id: string; name: string; phone: string | null; company: string | null; machineInterest: string | null },
  vars: Record<string, string | null>
): Promise<boolean> {
  if (!c.phone || !waConfigured(s)) return false;
  try {
    const text = fillVars(s.autoTouchWaBody || "Hi {{name}}, just checking in on our earlier conversation. Are you still looking?", vars);
    const res = await sendWaText(await pickSender(s, { contactId: c.id }), c.phone, text);
    await db.whatsAppLog.create({
      data: {
        toPhone: c.phone,
        message: text,
        status: res.ok ? "SENT" : "FAILED",
        template: "AUTO_TOUCH",
        contactId: c.id,
      },
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function sendTouchEmail(
  s: Awaited<ReturnType<typeof getSettings>>,
  c: { id: string; name: string; email: string | null; company: string | null; machineInterest: string | null },
  vars: Record<string, string | null>
): Promise<boolean> {
  if (!c.email || !smtpConfigured(s)) return false;
  try {
    const subject = fillVars(s.autoTouchEmailSubject || "Quick follow-up", vars);
    const body = `${AUTO_TOUCH_EMAIL_MARKER} ${fillVars(s.autoTouchEmailBody || "Hi {{name}}, just floating this back to the top of your inbox.", vars)}\n\n${s.emailSignature || ""}`;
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
    return res.ok;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* DAILY DIGEST - morning autopilot summary (9 AM IST, once per day)    */
/* ------------------------------------------------------------------ */

/** Current IST wall-clock shifted from UTC (works regardless of server TZ). */
function istNow(): Date {
  return new Date(Date.now() + 5.5 * 3_600_000);
}

/**
 * Runs on every scheduler tick; fires only once per IST day at/after 9 AM.
 * Creates the "Morning autopilot digest" notification and (optionally)
 * kicks the AI agents' daily tasks.
 */
export async function maybeDailyDigest(): Promise<boolean> {
  const s = await db.settings.findUnique({ where: { id: "default" } });
  if (!s || !s.dailyDigestEnabled) return false;

  const ist = istNow();
  const today = ist.toISOString().slice(0, 10);
  const hour = ist.getUTCHours();
  if (hour < 9) return false;
  if (s.lastDigestDate === today) return false;

  const now = new Date();
  const dayAgo = new Date(now.getTime() - 86_400_000);

  const [newLeads, enrichedLeads, waSent, emailSent, replies, overdue, convOpen] = await Promise.all([
    db.contact.count({ where: { createdAt: { gte: dayAgo } } }),
    db.contact.count({ where: { enrichedAt: { gte: dayAgo } } }),
    db.whatsAppLog.count({ where: { status: "SENT", createdAt: { gte: dayAgo } } }),
    db.emailLog.count({ where: { status: "SENT", createdAt: { gte: dayAgo } } }),
    db.chatMessage.count({ where: { direction: "IN", createdAt: { gte: dayAgo } } }),
    db.followUp.count({ where: { status: "PENDING", dueDate: { lt: now } } }),
    db.conversation.count({ where: { status: "OPEN", unread: { gt: 0 } } }),
  ]);

  await db.notification.create({
    data: {
      type: "DIGEST",
      title: `Morning autopilot digest - ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`,
      body: [
        `New leads (24h): ${newLeads}`,
        `AI-enriched (24h): ${enrichedLeads}`,
        `Outreach sent (24h): ${waSent} WhatsApp + ${emailSent} email`,
        `Customer replies (24h): ${replies}`,
        `Overdue follow-ups: ${overdue}`,
        `Unread chats: ${convOpen}`,
      ].join(" | "),
    },
  });

  // Sunday special: full WEEKLY autopilot report for the occasional review
  try {
    await maybeWeeklyReport(ist);
  } catch (e) {
    console.error("[digest] weekly report failed:", e);
  }

  await db.settings.update({ where: { id: "default" }, data: { lastDigestDate: today } });

  // let the AI agents do their daily chores right after the digest
  if (s.aiAgentsAutoRun) {
    try {
      await runAiAgentTasks("SCHEDULED");
    } catch (e) {
      console.error("[digest] AI agent tasks failed:", e);
    }
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* WEEKLY AUTOPILOT REPORT - fires with the Sunday morning digest.     */
/* The owner's "occasional review": per-client pipeline health for the */
/* last 7 days + overall engine stats, in ONE notification.            */
/* ------------------------------------------------------------------ */

async function maybeWeeklyReport(istNowShifted: Date): Promise<boolean> {
  if (istNowShifted.getUTCDay() !== 0) return false; // only Sundays (IST)

  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);

  const clients = await db.clientProfile.findMany({
    where: { active: true },
    select: { id: true, name: true, autoHuntEnabled: true, autoOutreachEnabled: true },
    take: 20,
    orderBy: { createdAt: "desc" },
  });

  const clientLines: string[] = [];
  for (const client of clients) {
    const contactIds = (
      await db.contact.findMany({ where: { clientId: client.id }, select: { id: true }, take: 2000 })
    ).map((c) => c.id);

    const [newProspects, waSentWk, emailSentWk, repliesWk] = await Promise.all([
      db.contact.count({ where: { clientId: client.id, createdAt: { gte: weekAgo } } }),
      contactIds.length ? db.whatsAppLog.count({ where: { contactId: { in: contactIds }, status: "SENT", createdAt: { gte: weekAgo } } }) : Promise.resolve(0),
      contactIds.length ? db.emailLog.count({ where: { contactId: { in: contactIds }, status: "SENT", createdAt: { gte: weekAgo } } }) : Promise.resolve(0),
      contactIds.length
        ? db.chatMessage.count({ where: { direction: "IN", createdAt: { gte: weekAgo }, conversation: { contactId: { in: contactIds } } } })
        : Promise.resolve(0),
    ]);

    const flags = [client.autoHuntEnabled ? "hunt" : null, client.autoOutreachEnabled ? "outreach" : null]
      .filter(Boolean)
      .join("+");
    clientLines.push(
      `${client.name} [${flags || "manual"}]: +${newProspects} prospects, ${waSentWk} WA + ${emailSentWk} email sent, ${repliesWk} replies`
    );
  }

  const [runs7d, runsFailed7d, huntedContacts7d, suppressed] = await Promise.all([
    db.hunterRun.count({ where: { startedAt: { gte: weekAgo } } }),
    db.hunterRun.count({ where: { startedAt: { gte: weekAgo }, status: "FAILED" } }),
    db.contact.count({ where: { createdAt: { gte: weekAgo }, source: "AI_HUNTER" } }),
    db.contact.count({ where: { doNotContact: true, status: { not: "LOST" } } }),
  ]);

  await db.notification.create({
    data: {
      type: "DIGEST",
      title: `Weekly autopilot report - ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long" })}`,
      body: [
        clientLines.length ? clientLines.join(" | ") : "No active clients yet.",
        `Engine: ${runs7d} hunter runs (${runsFailed7d} failed), ${huntedContacts7d} AI-hunted contacts added, ${suppressed} lead(s) on do-not-contact.`,
      ].join("\n"),
    },
  });
  return true;
}
