import { db } from "@/lib/db";
import { aiChat, INTERACTIVE_AI, type AiMessage } from "@/lib/ai-router";
import { sendWaText, sendWaMedia, waConfigured, normalizePhone, type EvolutionSettings } from "@/lib/evolution";
import { hourInZone } from "@/lib/day-range";
import { memberForInstance, pickSender } from "@/lib/wa-instances";
import { classifyReplyIntent, applyReplyIntent } from "@/lib/reply-intent";
import { sendViaSmtp, smtpConfigured } from "@/lib/mailer";
import { randomInt } from "@/lib/campaign-queue";

/**
 * Auto-Reply Engine - the AI receptionist of the unified inbox.
 *
 * Every inbound WhatsApp / Email message flows through `handleInboundMessage`:
 *
 *  1. DEDUPLICATE      - skip webhook retries via externalId
 *  2. MATCH CONTACT    - by phone digits / email; auto-create a lead if unknown
 *  3. RECORD           - upsert Conversation + store inbound ChatMessage
 *  4. SUPPRESS         - doNotContact / Not-Interested leads never get auto replies
 *  5. LOOP GUARD       - never auto-reply twice within autoReplyCooldownMin minutes
 *                        (stops AI <-> customer ping-pong and bot detection)
 *  6. BUSINESS HOURS   - outside 9-19 (configurable) the away message goes out
 *  7. KEYWORD RULES    - AutoReplyRule list (priority ordered, AI-enhanceable)
 *  8. GREETING         - first-ever message on a thread gets the greeting
 *  9. AI FALLBACK      - aiChat with company + machine catalog + thread history
 * 10. HUMAN SEND       - reply goes out after a small random 4-12s delay
 *                        (never instantly - bots answer in milliseconds)
 * 11. LOG & NOTIFY     - ChatMessage OUT + Activity + owner Notification
 */

export type ReplyMode = "RULE" | "RULE_AI" | "GREETING" | "AWAY" | "AI" | "SUPPRESSED" | "COOLDOWN" | "DISABLED" | "NONE";

export interface InboundParams {
  channel: "WHATSAPP" | "EMAIL";
  /** phone digits (with country code) or lowercase email */
  identifier: string;
  body: string;
  fromName?: string | null;
  subject?: string | null;
  mediaUrl?: string | null;
  mediaMime?: string | null;
  mediaName?: string | null;
  externalId?: string | null;
  /** Evolution instance (WhatsApp number) the message arrived on */
  instance?: string | null;
}

export interface InboundResult {
  conversationId: string;
  contactId: string | null;
  replied: boolean;
  mode: ReplyMode;
  reply?: string;
  ruleName?: string;
  provider?: string;
  newContact?: boolean;
  newConversation?: boolean;
  scheduledAt?: string;
}

export interface AutoReplySettings {
  autoReplyEnabled: boolean;
  autoReplyAiEnabled: boolean;
  autoReplyGreeting: string;
  autoReplyAwayBody: string;
  businessHoursEnabled: boolean;
  businessHoursStart: number;
  businessHoursEnd: number;
  autoIntentEnabled: boolean;
  autoDealEnabled: boolean;
  autoReplyCooldownMin: number;
  aiReplyPersona: string;
  notifyOnAutoReply: boolean;
  companyName: string;
  emailSignature: string;
  appBaseUrl: string;
  evolutionApiUrl: string;
  evolutionApiKey: string;
  evolutionInstance: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
}

export async function getAutoReplySettings(): Promise<AutoReplySettings> {
  let s = await db.settings.findUnique({ where: { id: "default" } });
  if (!s) s = await db.settings.create({ data: { id: "default" } });
  return s as unknown as AutoReplySettings;
}

/** Absolutize a /uploads/... URL for gateways that need a public link. */
function absUrl(url: string, base: string): string {
  if (!url) return url;
  return url.startsWith("/") ? `${base.replace(/\/$/, "")}${url}` : url;
}

/** Current hour of day (0-23) in the CRM business timezone - independent of server TZ. */
function istHour(): number {
  return hourInZone(new Date());
}

/* ------------------------------------------------------------------ */
/* Contact matching / creation                                         */
/* ------------------------------------------------------------------ */

async function findOrCreateContact(
  channel: "WHATSAPP" | "EMAIL",
  identifier: string,
  fromName?: string | null
): Promise<{ contact: { id: string; name: string; email: string | null; phone: string | null; company: string | null; status: string; doNotContact: boolean; machineInterest: string | null; score: number }; newContact: boolean }> {
  if (channel === "EMAIL") {
    const email = identifier.toLowerCase();
    const existing = await db.contact.findFirst({ where: { email } });
    if (existing) return { contact: existing, newContact: false };
    const name = (fromName || email.split("@")[0]).slice(0, 120);
    const created = await db.contact.create({
      data: {
        name,
        email,
        source: "WEBSITE",
        status: "NEW",
        score: 60,
        tags: "auto-created,inbound-email",
      },
    });
    await db.activity.create({
      data: { type: "CREATED", content: `Lead auto-created from inbound email - ${created.name}`, contactId: created.id },
    });
    return { contact: created, newContact: true };
  }

  // WhatsApp - match on normalized digits, also try last-10 (local vs +91).
  // Portable across MySQL and SQLite via Prisma `contains` prefilter on last 4 digits.
  const digits = normalizePhone(identifier);
  const last10 = digits.length > 10 ? digits.slice(-10) : digits;
  const tail = last10.slice(-4);
  const candidates = tail
    ? await db.contact.findMany({
        where: { phone: { contains: tail } },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          company: true,
          status: true,
          doNotContact: true,
          machineInterest: true,
          score: true,
        },
        take: 50,
      })
    : [];
  const existing = candidates.find((c) => {
    const d = (c.phone || "").replace(/\D/g, "");
    return d === digits || d === last10 || (d.length > 10 && d.endsWith(last10));
  });
  if (existing) return { contact: existing, newContact: false };

  const name = (fromName || `WhatsApp ${last10}`).slice(0, 120);
  const created = await db.contact.create({
    data: {
      name,
      phone: digits,
      source: "WHATSAPP",
      status: "NEW",
      score: 65,
      tags: "auto-created,inbound-whatsapp",
    },
  });
  await db.activity.create({
    data: { type: "CREATED", content: `Lead auto-created from inbound WhatsApp - ${created.name}`, contactId: created.id },
  });
  return { contact: created as never, newContact: true };
}

/* ------------------------------------------------------------------ */
/* Rule matching                                                       */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Reply detection (closed loop for outreach campaigns)                */
/* ------------------------------------------------------------------ */

/**
 * Reply-detection closed loop: this inbound message is (very likely) a reply
 * to an outreach the lead received earlier. Wire everything together:
 *   - mark the sending CampaignMessage as replied + bump Campaign.replies
 *   - create a HIGH-priority "respond to the reply" follow-up task
 *   - boost the lead score and alert the owner
 */
async function handleReplyDetection(contactId: string, contactName: string): Promise<void> {
  try {
    const lastSent = await db.campaignMessage.findFirst({
      where: { contactId, status: "SENT" },
      orderBy: { sentAt: "desc" },
      include: { campaign: { select: { id: true, name: true, channel: true } } },
    });

    if (lastSent && !lastSent.repliedAt) {
      await db.campaignMessage.update({ where: { id: lastSent.id }, data: { repliedAt: new Date() } });
      await db.campaign.update({ where: { id: lastSent.campaignId }, data: { replies: { increment: 1 } } });
      await db.contact.update({ where: { id: contactId }, data: { score: { increment: 5 } } });
    }

    // make sure exactly one "respond to the reply" task exists
    const pendingRespond = await db.followUp.findFirst({
      where: { contactId, status: "PENDING", title: { contains: `Respond to ${contactName}` } },
      select: { id: true },
    });
    if (!pendingRespond) {
      const ownerRow = await db.contact.findUnique({ where: { id: contactId }, select: { assignedToId: true } });
      const owner =
        ownerRow?.assignedToId ||
        (await db.teamMember.findFirst({ where: { active: true, role: "ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true } }))?.id ||
        null;
      const due = new Date(Date.now() + 5.5 * 3_600_000);
      due.setUTCHours(4, 30, 0, 0); // 10:00 AM IST tomorrow
      due.setUTCDate(due.getUTCDate() + 1);
      await db.followUp.create({
        data: {
          title: `Respond to ${contactName}'s reply`,
          type: "CALL",
          dueDate: due,
          priority: "HIGH",
          contactId,
          assignedToId: owner,
          description: "Auto-created: the lead replied after an outreach. Reply while the intent is hot.",
        },
      });
    }

    await db.notification.create({
      data: {
        type: "REPLY_DETECTED",
        title: `${contactName} replied to your outreach`,
        body: "A HIGH-priority follow-up task was created automatically. Open Inbox to see the reply.",
      },
    });
    await db.activity.create({
      data: { type: "NOTE", content: "Reply detected after outreach - owner alerted and follow-up task created.", contactId },
    });
  } catch (e) {
    console.error("[auto-reply] reply detection failed:", e);
  }
}

export function ruleMatches(rule: { matchType: string; keywords: string }, body: string): boolean {
  const text = body.toLowerCase().trim();
  if (!text) return false;
  if (rule.matchType === "REGEX") {
    if (rule.keywords.length > 200) return false; // basic ReDoS guard
    try {
      return new RegExp(rule.keywords, "i").test(body.slice(0, 2000));
    } catch {
      return false;
    }
  }
  const kws = rule.keywords
    .split(",")
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
  if (kws.length === 0) return false;
  if (rule.matchType === "CONTAINS_ALL") return kws.every((k) => text.includes(k));
  return kws.some((k) => text.includes(k));
}

/* ------------------------------------------------------------------ */
/* AI reply generation                                                 */
/* ------------------------------------------------------------------ */

const MACHINE_HINT_LIMIT = 8;

async function generateAiReply(
  s: AutoReplySettings,
  contact: { name: string; company: string | null; city: string | null; machineInterest: string | null; status: string; notes: string | null },
  history: { direction: string; body: string; author: string }[],
  incomingBody: string
): Promise<{ ok: boolean; text: string; provider: string }> {
  const machines = await db.machine.findMany({ where: { active: true }, take: MACHINE_HINT_LIMIT, select: { name: true, category: true, basePrice: true } });
  const catalog = machines.length
    ? machines.map((m) => `- ${m.name} (${m.category})${m.basePrice ? ` - starts around INR ${m.basePrice.toLocaleString("en-IN")}` : ""}`).join("\n")
    : "- (catalog being updated)";

  const historyText = history
    .slice(-8)
    .map((m) => `${m.direction === "IN" ? "Customer" : "We"}: ${m.body.slice(0, 240)}`)
    .join("\n");

  const messages: AiMessage[] = [
    {
      role: "system",
      content: `${s.aiReplyPersona}\n\nCompany: ${s.companyName}\nCatalog snapshot:\n${catalog}\n\nCustomer: ${contact.name}${contact.company ? ` (${contact.company})` : ""}${contact.city ? `, ${contact.city}` : ""}${contact.machineInterest ? ` - interested in: ${contact.machineInterest}` : ""}\n\nRecent thread:\n${historyText || "(first message)"}`,
    },
    { role: "user", content: `Customer just said: "${incomingBody.slice(0, 600)}"\n\nWrite the reply text only (no quotes, no signature). Keep it under 60 words.` },
  ];

  // a customer is waiting on WhatsApp: bound the fallback chain
  const res = await aiChat(messages, INTERACTIVE_AI);
  if (!res.ok) return { ok: false, text: "", provider: res.tried.join(",") };
  // strip wrapping quotes / signature-ish artifacts
  const text = res.content.replace(/^["'\s]+|["'\s]+$/g, "").slice(0, 900);
  return { ok: Boolean(text), text, provider: res.provider };
}

/* ------------------------------------------------------------------ */
/* Sending the reply                                                   */
/* ------------------------------------------------------------------ */

interface OutboundPayload {
  channel: "WHATSAPP" | "EMAIL";
  conversationId: string;
  contactId: string | null;
  to: string;
  subject: string | null;
  body: string;
  mediaUrl?: string | null;
  viaAi: boolean;
  viaRule?: string | null;
  author: string;
}

async function sendOutbound(p: OutboundPayload, s: AutoReplySettings, delaySec: number): Promise<{ status: string; error: string | null }> {
  // Human-like delay - replies never leave in the same second as the inbound
  await new Promise((r) => setTimeout(r, delaySec * 1000));

  const origin = s.appBaseUrl?.trim() || process.env.APP_BASE_URL || "http://localhost:3000";
  const media = p.mediaUrl ? absUrl(p.mediaUrl, origin) : null;

  if (p.channel === "WHATSAPP") {
    if (!waConfigured(s as never)) {
      await db.chatMessage.create({
        data: {
          conversationId: p.conversationId,
          direction: "OUT",
          author: p.author,
          body: p.body,
          mediaUrl: p.mediaUrl,
          status: "SIMULATED",
          error: null,
          subject: null,
          viaAi: p.viaAi,
          viaRule: p.viaRule || null,
        },
      });
      return { status: "SIMULATED", error: null };
    }
    // answer on the number the lead wrote to (falls back to owner / shared)
    const conv = await db.conversation.findUnique({ where: { id: p.conversationId }, select: { waInstance: true, assignedToId: true } });
    const sender = await pickSender(s as unknown as EvolutionSettings, {
      instance: conv?.waInstance,
      memberId: conv?.assignedToId,
      contactId: p.contactId,
    });
    const res = media ? await sendWaMedia(sender, p.to, media, p.body) : await sendWaText(sender, p.to, p.body);
    await db.chatMessage.create({
      data: {
        conversationId: p.conversationId,
        direction: "OUT",
        author: p.author,
        body: p.body,
        mediaUrl: p.mediaUrl,
        status: res.ok ? "SENT" : "FAILED",
        error: res.ok ? null : res.error || "send failed",
        viaAi: p.viaAi,
        viaRule: p.viaRule || null,
      },
    });
    if (res.ok && p.contactId) {
      await db.whatsAppLog.create({
        data: {
          toPhone: p.to,
          message: `[Auto-Reply] ${p.body}`,
          mediaUrl: p.mediaUrl,
          status: "SENT",
          contactId: p.contactId,
          template: p.viaRule ? `RULE:${p.viaRule}` : "AI_REPLY",
        },
      });
    }
    return { status: res.ok ? "SENT" : "FAILED", error: res.ok ? null : res.error || "send failed" };
  }

  // EMAIL
  if (!smtpConfigured(s as never)) {
    await db.chatMessage.create({
      data: {
        conversationId: p.conversationId,
        direction: "OUT",
        author: p.author,
        body: p.body,
        subject: p.subject,
        status: "SIMULATED",
        viaAi: p.viaAi,
        viaRule: p.viaRule || null,
      },
    });
    return { status: "SIMULATED", error: null };
  }
  const res = await sendViaSmtp(s as never, {
    to: p.to,
    subject: p.subject || `Re: your enquiry - ${s.companyName}`,
    body: `${p.body}\n\n${s.emailSignature || ""}`,
  });
  await db.chatMessage.create({
    data: {
      conversationId: p.conversationId,
      direction: "OUT",
      author: p.author,
      body: p.body,
      subject: p.subject,
      status: res.ok ? "SENT" : "FAILED",
      error: res.ok ? null : res.error || "smtp failed",
      viaAi: p.viaAi,
      viaRule: p.viaRule || null,
    },
  });
  if (res.ok && p.contactId) {
    await db.emailLog.create({
      data: {
        toEmail: p.to,
        subject: p.subject || `Re: your enquiry - ${s.companyName}`,
        body: `[Auto-Reply] ${p.body}`,
        status: "SENT",
        contactId: p.contactId,
      },
    });
  }
  return { status: res.ok ? "SENT" : "FAILED", error: res.ok ? null : res.error || "smtp failed" };
}

/* ------------------------------------------------------------------ */
/* Main inbound handler                                                */
/* ------------------------------------------------------------------ */

export async function handleInboundMessage(params: InboundParams): Promise<InboundResult> {
  const s = await getAutoReplySettings();
  const identifier = params.channel === "EMAIL" ? params.identifier.toLowerCase().trim() : normalizePhone(params.identifier);
  if (!identifier) {
    return { conversationId: "", contactId: null, replied: false, mode: "NONE" };
  }

  // 1) dedup webhook retries
  if (params.externalId) {
    const dupe = await db.chatMessage.findFirst({ where: { externalId: params.externalId }, select: { id: true } });
    if (dupe) {
      const conv = await db.conversation.findFirst({
        where: { messages: { some: { id: dupe.id } } },
        select: { id: true, contactId: true },
      });
      return { conversationId: conv?.id || "", contactId: conv?.contactId || null, replied: false, mode: "NONE" };
    }
  }

  // 2) contact
  const { contact, newContact } = await findOrCreateContact(params.channel, identifier, params.fromName);

  // 3) conversation upsert
  let conversation = await db.conversation.findUnique({
    where: { channel_identifier: { channel: params.channel, identifier } },
  });
  const newConversation = !conversation;
  if (!conversation) {
    conversation = await db.conversation.create({
      data: {
        channel: params.channel,
        identifier,
        contactId: contact.id,
        subject: params.subject || null,
        lastMessagePreview: params.body.slice(0, 120),
      },
    });
    await db.notification.create({
      data: {
        type: "SYSTEM",
        title: `New ${params.channel === "WHATSAPP" ? "WhatsApp" : "Email"} conversation - ${contact.name}`,
        body: params.body.slice(0, 140),
      },
    });
  }

  // 4) record inbound message
  await db.chatMessage.create({
    data: {
      conversationId: conversation.id,
      direction: "IN",
      author: "contact",
      body: params.body.slice(0, 4000),
      mediaUrl: params.mediaUrl || null,
      mediaMime: params.mediaMime || null,
      mediaName: params.mediaName || null,
      subject: params.subject || null,
      status: "DELIVERED",
      externalId: params.externalId || null,
    },
  });
  // A lead writing to a member's own number lands in that member's inbox
  // (unless someone already owns the thread); replies go back on that number.
  const instanceOwner = !conversation.assignedToId ? await memberForInstance(params.instance) : null;
  await db.conversation.update({
    where: { id: conversation.id },
    data: {
      ...(params.instance ? { waInstance: params.instance } : {}),
      ...(instanceOwner ? { assignedToId: instanceOwner } : {}),
      status: "OPEN", // reopen RESOLVED / ARCHIVED threads on new inbound customer message
      unread: { increment: 1 },
      lastMessageAt: new Date(),
      lastMessagePreview: params.body.slice(0, 120) || (params.mediaName ? `[Media: ${params.mediaName}]` : "Media message"),
      contactId: contact.id,
      subject: conversation.subject || params.subject || null,
    },
  });

  // inbound => the lead is alive: bump score, mark contacted, log activity
  await db.contact.update({
    where: { id: contact.id },
    data: {
      score: Math.min(100, contact.score + 5),
      ...(contact.status === "NEW" ? { status: "CONTACTED" } : {}),
    },
  });
  await db.activity.create({
    data: {
      type: params.channel === "WHATSAPP" ? "WHATSAPP" : "EMAIL",
      content: `Incoming ${params.channel === "WHATSAPP" ? "WhatsApp" : "email"}${params.mediaName ? ` (media: ${params.mediaName})` : ""}: ${params.body.slice(0, 120) || "[media]"}`,
      contactId: contact.id,
    },
  });

  const fail = (mode: ReplyMode, extra?: Partial<InboundResult>): InboundResult => ({
    conversationId: conversation!.id,
    contactId: contact.id,
    replied: false,
    mode,
    ...extra,
  });

  // 4b) REPLY DETECTION - was this a reply to an earlier outreach?
  // Runs even for suppressed leads: a reply is valuable human intel.
  void handleReplyDetection(contact.id, contact.name);

  // 4c) REPLY INTENT - AI classifies the reply and the pipeline moves itself:
  //   "not interested" -> LOST + cool-down (follow-ups cancelled)
  //   "wrong number"   -> do-not-contact
  //   buying intent    -> QUALIFIED + auto pipeline Deal
  // A decline / wrong number never gets an auto-reply back.
  if (s.autoIntentEnabled) {
    try {
      const recent = await db.chatMessage.findMany({
        where: { conversationId: conversation.id },
        orderBy: { createdAt: "desc" },
        take: 8,
        select: { direction: true, body: true },
      });
      const classified = await classifyReplyIntent(contact.id, params.body, {
        name: contact.name,
        company: contact.company,
        machineInterest: contact.machineInterest,
        recentThread: recent
          .reverse()
          .map((m) => `${m.direction === "IN" ? "Customer" : "We"}: ${m.body.slice(0, 200)}`)
          .join("\n"),
      });
      if (classified) {
        await applyReplyIntent(contact.id, classified, { autoDealEnabled: Boolean(s.autoDealEnabled) });
        if (classified.intent === "NOT_INTERESTED" || classified.intent === "WRONG_NUMBER") {
          return fail("SUPPRESSED");
        }
      }
    } catch (e) {
      console.error("[auto-reply] intent engine failed:", e);
    }
  }

  // 5) suppression
  if (contact.doNotContact || contact.status === "LOST") return fail("SUPPRESSED");

  // master switch
  if (!s.autoReplyEnabled) return fail("DISABLED");

  // 6) keyword rules - explicit intent, always answered (never cooldown-blocked)
  const rules = await db.autoReplyRule.findMany({
    where: { enabled: true, OR: [{ channel: "ALL" }, { channel: params.channel }] },
    orderBy: { priority: "asc" },
  });
  const matched = rules.find((r) => ruleMatches(r, params.body));
  const now = new Date();
  const delaySec = randomInt(4, 12);

  // 7) loop guard - applies ONLY to the fallback paths (greeting/away/AI).
  //    A customer who explicitly asks for the catalog twice gets it twice.
  if (!matched) {
    const lastAuto = await db.chatMessage.findFirst({
      where: { conversationId: conversation.id, direction: "OUT", OR: [{ viaAi: true }, { viaRule: { not: null } }] },
      orderBy: { createdAt: "desc" },
    });
    const cooldownMs = Math.max(1, s.autoReplyCooldownMin || 30) * 60_000;
    if (lastAuto && Date.now() - new Date(lastAuto.createdAt).getTime() < cooldownMs) {
      return fail("COOLDOWN");
    }
  }

  // 8) business hours -> away message (IST-based, independent of server TZ)
  const nowHour = istHour();
  const outsideHours = s.businessHoursEnabled && (nowHour < s.businessHoursStart || nowHour >= s.businessHoursEnd);

  if (matched) {
    let reply = matched.replyText;
    let mode: ReplyMode = "RULE";
    if (matched.aiEnhance) {
      const ai = await generateAiReply(s, contact as never, [], params.body);
      if (ai.ok) {
        reply = ai.text;
        mode = "RULE_AI";
      }
    }
    const rendered = reply
      .replace(/\{\{\s*name\s*\}\}/gi, contact.name.split(" ")[0] || "there")
      .replace(/\{\{\s*company\s*\}\}/gi, contact.company || "your company");
    const payload: OutboundPayload = {
      channel: params.channel,
      conversationId: conversation.id,
      contactId: contact.id,
      to: identifier,
      subject: params.subject ? `Re: ${params.subject}` : null,
      body: rendered,
      mediaUrl: matched.mediaUrl,
      viaAi: mode === "RULE_AI",
      viaRule: matched.name,
      author: "ai:receptionist",
    };
    // fire-and-forget so the webhook answers Meta/Evolution instantly
    void sendOutbound(payload, s, delaySec).then(async (res) => {
      await db.conversation.update({
        where: { id: conversation!.id },
        data: {
          autoReplied: { increment: 1 },
          aiHandled: payload.viaAi,
          lastMessageAt: new Date(),
          lastMessagePreview: `You: ${rendered.slice(0, 110)}`,
        },
      });
      if (s.notifyOnAutoReply) {
        await db.notification.create({
          data: {
            type: "SYSTEM",
            title: `Auto-reply sent to ${contact.name} (${matched.name})`,
            body: `${params.channel}: "${rendered.slice(0, 120)}" - ${res.status}`,
          },
        });
      }
    });
    await db.autoReplyRule.update({ where: { id: matched.id }, data: { hitCount: { increment: 1 } } });
    return {
      conversationId: conversation.id,
      contactId: contact.id,
      replied: true,
      mode,
      reply: rendered,
      ruleName: matched.name,
      newContact,
      newConversation,
      scheduledAt: new Date(now.getTime() + delaySec * 1000).toISOString(),
    };
  }

  // 9) away message outside business hours
  if (outsideHours) {
    const rendered = s.autoReplyAwayBody
      .replace(/\{\{\s*name\s*\}\}/gi, contact.name.split(" ")[0] || "there")
      .replace(/\{\{\s*company\s*\}\}/gi, contact.company || "your company");
    void sendOutbound(
      {
        channel: params.channel,
        conversationId: conversation.id,
        contactId: contact.id,
        to: identifier,
        subject: params.subject ? `Re: ${params.subject}` : null,
        body: rendered,
        mediaUrl: null,
        viaAi: false,
        viaRule: "AWAY_MESSAGE",
        author: "system",
      },
      s,
      delaySec
    );
    return {
      conversationId: conversation.id,
      contactId: contact.id,
      replied: true,
      mode: "AWAY",
      reply: rendered,
      newContact,
      newConversation,
      scheduledAt: new Date(now.getTime() + delaySec * 1000).toISOString(),
    };
  }

  // 10) greeting on the very first inbound message of a thread
  const inboundCount = await db.chatMessage.count({ where: { conversationId: conversation.id, direction: "IN" } });
  if (inboundCount === 1 && s.autoReplyGreeting?.trim()) {
    const rendered = s.autoReplyGreeting
      .replace(/\{\{\s*name\s*\}\}/gi, contact.name.split(" ")[0] || "there")
      .replace(/\{\{\s*company\s*\}\}/gi, contact.company || "your company");
    void sendOutbound(
      {
        channel: params.channel,
        conversationId: conversation.id,
        contactId: contact.id,
        to: identifier,
        subject: params.subject ? `Re: ${params.subject}` : null,
        body: rendered,
        mediaUrl: null,
        viaAi: false,
        viaRule: "GREETING",
        author: "system",
      },
      s,
      delaySec
    );
    return {
      conversationId: conversation.id,
      contactId: contact.id,
      replied: true,
      mode: "GREETING",
      reply: rendered,
      newContact,
      newConversation,
      scheduledAt: new Date(now.getTime() + delaySec * 1000).toISOString(),
    };
  }

  // 11) AI fallback
  if (s.autoReplyAiEnabled) {
    const history = await db.chatMessage.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: "asc" },
      select: { direction: true, body: true, author: true },
      take: 20,
    });
    const ai = await generateAiReply(s, contact as never, history, params.body);
    if (ai.ok) {
      void sendOutbound(
        {
          channel: params.channel,
          conversationId: conversation.id,
          contactId: contact.id,
          to: identifier,
          subject: params.subject ? `Re: ${params.subject}` : null,
          body: ai.text,
          mediaUrl: null,
          viaAi: true,
          viaRule: null,
          author: "ai:receptionist",
        },
        s,
        delaySec
      ).then(async (res) => {
        await db.conversation.update({
          where: { id: conversation!.id },
          data: {
            autoReplied: { increment: 1 },
            aiHandled: true,
            lastMessageAt: new Date(),
            lastMessagePreview: `You (AI): ${ai.text.slice(0, 105)}`,
          },
        });
        if (s.notifyOnAutoReply) {
          await db.notification.create({
            data: {
              type: "SYSTEM",
              title: `AI replied to ${contact.name}`,
              body: `${params.channel} via ${ai.provider}: "${ai.text.slice(0, 120)}" - ${res.status}`,
            },
          });
        }
      });
      return {
        conversationId: conversation.id,
        contactId: contact.id,
        replied: true,
        mode: "AI",
        reply: ai.text,
        provider: ai.provider,
        newContact,
        newConversation,
        scheduledAt: new Date(now.getTime() + delaySec * 1000).toISOString(),
      };
    }
  }

  return fail("NONE", { newContact, newConversation });
}
