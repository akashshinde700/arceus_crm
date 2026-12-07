import { db } from "@/lib/db";
import { cachedWaState, type EvolutionSettings } from "@/lib/evolution";

/**
 * Per-member WhatsApp numbers.
 *
 * The Settings instance (e.g. "arceus") is the SHARED company number. Each
 * team member may also link their own number, stored as TeamMember.waInstance
 * on the same Evolution gateway (same URL + global API key).
 *
 * Routing rule for every outgoing WhatsApp:
 *   1. the number the lead last wrote to (Conversation.waInstance)
 *   2. the sending member's own number (manual sends / inbox replies)
 *   3. the lead owner's number (automations, campaigns)
 *   4. the shared number
 * A candidate is only used while its link state is "open", so an unlinked
 * phone silently falls back instead of failing the send.
 */

export function withInstance<T extends EvolutionSettings>(base: T, instance: string): T {
  return { ...base, evolutionInstance: instance };
}

export function memberInstanceName(base: EvolutionSettings, member: { id: string; name: string }): string {
  const slug =
    member.name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 20) || "member";
  return `${base.evolutionInstance}-${slug}-${member.id.slice(-4)}`;
}

/** Webhook URL every instance posts inbound messages to (null until base URL + secret exist). */
export async function crmWebhookUrl(): Promise<string | null> {
  const settings = await db.settings.findUnique({ where: { id: "default" } });
  const base = (settings?.appBaseUrl?.trim() || process.env.APP_BASE_URL || "").replace(/\/$/, "");
  const secret = process.env.WHATSAPP_WEBHOOK_SECRET || settings?.evolutionApiKey || "";
  if (!base || !secret) return null;
  return `${base}/api/webhooks/whatsapp?token=${encodeURIComponent(secret)}`;
}

export async function pickSender<T extends EvolutionSettings>(
  base: T,
  opts: { instance?: string | null; memberId?: string | null; contactId?: string | null }
): Promise<T> {
  const candidates: string[] = [];
  if (opts.instance) candidates.push(opts.instance);
  if (opts.memberId) {
    const m = await db.teamMember.findUnique({ where: { id: opts.memberId }, select: { waInstance: true } });
    if (m?.waInstance) candidates.push(m.waInstance);
  }
  if (opts.contactId) {
    const c = await db.contact.findUnique({
      where: { id: opts.contactId },
      select: { assignedTo: { select: { waInstance: true } } },
    });
    if (c?.assignedTo?.waInstance) candidates.push(c.assignedTo.waInstance);
  }
  for (const inst of candidates) {
    if (inst === base.evolutionInstance) return base;
    if ((await cachedWaState(withInstance(base, inst))) === "open") return withInstance(base, inst);
  }
  return base;
}

/** Team member who owns an instance (routes inbound chats to their inbox). */
export async function memberForInstance(instance: string | null | undefined): Promise<string | null> {
  if (!instance) return null;
  const m = await db.teamMember.findUnique({ where: { waInstance: instance }, select: { id: true } });
  return m?.id ?? null;
}
