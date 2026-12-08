/**
 * Lead "temperature" - one colour that tells a caller at a glance what a
 * lead is worth working on. Shared by the UI (badges, row colours) and the
 * API (`/api/contacts?temp=HOT`, summary counts) so both always agree.
 *
 *   DEAD      Not interested (status LOST) or do-not-contact -> red, never messaged
 *   CUSTOMER  already bought                                  -> green
 *   HOT       Qualified, or score >= 70                       -> orange
 *   WARM      Contacted (talking, not yet qualified)          -> amber
 *   COLD      New, not contacted yet                          -> blue
 */
export type LeadTemp = "HOT" | "WARM" | "COLD" | "CUSTOMER" | "DEAD";

export const LEAD_TEMPS: LeadTemp[] = ["HOT", "WARM", "COLD", "CUSTOMER", "DEAD"];

export const HOT_SCORE = 70;

export function leadTemp(c: { status: string; score?: number | null; doNotContact?: boolean | null }): LeadTemp {
  if (c.doNotContact || c.status === "LOST") return "DEAD";
  if (c.status === "CUSTOMER") return "CUSTOMER";
  if (c.status === "QUALIFIED" || (c.score ?? 0) >= HOT_SCORE) return "HOT";
  if (c.status === "CONTACTED") return "WARM";
  return "COLD";
}

/** Prisma `where` for one temperature - must match leadTemp() exactly. */
export function tempWhere(t: LeadTemp): Record<string, unknown> {
  const alive = { doNotContact: false };
  switch (t) {
    case "DEAD":
      return { OR: [{ doNotContact: true }, { status: "LOST" }] };
    case "CUSTOMER":
      return { ...alive, status: "CUSTOMER" };
    case "HOT":
      return {
        ...alive,
        OR: [
          { status: "QUALIFIED" },
          { status: { in: ["NEW", "CONTACTED"] }, score: { gte: HOT_SCORE } },
        ],
      };
    case "WARM":
      return { ...alive, status: "CONTACTED", score: { lt: HOT_SCORE } };
    case "COLD":
      return { ...alive, status: "NEW", score: { lt: HOT_SCORE } };
  }
}

/** True when nothing may be sent to this lead on WhatsApp / email. */
export function isMuted(c: { status: string; doNotContact?: boolean | null }): boolean {
  return Boolean(c.doNotContact) || c.status === "LOST";
}

/**
 * The final gate before a campaign is created: never message muted leads, and
 * require a channel-usable address. Shared with the campaigns route so the
 * suppression rule lives in exactly one place.
 */
export function filterEligibleRecipients<T extends { status: string; doNotContact?: boolean | null; email?: string | null; phone?: string | null }>(
  candidates: readonly T[],
  channel: "WHATSAPP" | "EMAIL"
): T[] {
  return candidates.filter((c) => {
    if (isMuted(c)) return false;
    if (channel === "EMAIL") return Boolean(c.email?.includes("@"));
    return Boolean(c.phone);
  });
}
