import { db } from "@/lib/db";
import { cachedWaState, getEvolutionSettings } from "@/lib/evolution";
import { withInstance } from "@/lib/wa-instances";

/**
 * Which WhatsApp number a person's bulk campaign goes out from.
 *
 *  - Everyone sends from THEIR OWN linked number (WhatsApp > My WhatsApp), so
 *    replies land on their phone and the load is spread over many numbers.
 *  - A caller without a linked number cannot start a WhatsApp campaign.
 *  - An admin without one sends from the company number.
 *  - One number sends one campaign at a time: a second campaign on the same
 *    number waits and starts by itself when the first ends (see
 *    campaign-queue -> waitingTurn), so the anti-ban pace is never doubled.
 */

export type SenderCheck =
  | { ok: true; instance: string | null; label: string }
  | { ok: false; error: string; status: number };

/** Link state of a number; null when the gateway cannot be asked (then we try anyway). */
export async function numberState(instance: string): Promise<string | null> {
  const base = await getEvolutionSettings();
  if (!base) return null;
  return cachedWaState(withInstance(base, instance));
}

export function disconnectedMessage(state: string): string {
  return `Your WhatsApp number is not connected (${state}). Open WhatsApp > My WhatsApp, scan the QR code, then try again.`;
}

export async function campaignSender(actor: { isAdmin: boolean; userId: string | null }): Promise<SenderCheck> {
  const me = actor.userId
    ? await db.teamMember.findUnique({ where: { id: actor.userId }, select: { name: true, waInstance: true } })
    : null;
  if (me?.waInstance) {
    const state = await numberState(me.waInstance);
    if (state && state !== "open") return { ok: false, status: 409, error: disconnectedMessage(state) };
    return { ok: true, instance: me.waInstance, label: `${me.name}'s WhatsApp` };
  }
  if (!actor.isAdmin) {
    return {
      ok: false,
      status: 409,
      error: "Link your own WhatsApp number first (WhatsApp > My WhatsApp) - your campaigns go out from your number.",
    };
  }
  return { ok: true, instance: null, label: "Company WhatsApp" };
}

/** The oldest other running person-started WhatsApp campaign on the same number, if any. */
export function campaignAhead(c: { id: string; waInstance: string | null; createdAt?: Date }) {
  return db.campaign.findFirst({
    where: {
      id: { not: c.id },
      channel: "WHATSAPP",
      status: "RUNNING",
      system: false,
      waInstance: c.waInstance,
      ...(c.createdAt ? { createdAt: { lt: c.createdAt } } : {}),
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, sent: true, failed: true, skipped: true, total: true },
  });
}
