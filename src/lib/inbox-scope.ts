import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getActor } from "@/lib/admin";

/**
 * Who sees which inbox conversations.
 *
 *   Admin / Manager (and owner / dev mode)  -> every conversation
 *   Everyone else                           -> only their own:
 *       - chats that came in on the WhatsApp number THEY linked, or
 *       - chats assigned to them, or
 *       - chats with a lead assigned to them
 *
 * Returns a Prisma `where` fragment for Conversation, or null = no limit.
 */
export async function inboxScope(req: NextRequest): Promise<Record<string, unknown> | null> {
  const actor = await getActor(req);
  if (actor.isAdmin) return null;
  if (!actor.userId) return { id: "__none__" }; // signed-in user unknown -> nothing
  const me = await db.teamMember.findUnique({ where: { id: actor.userId }, select: { waInstance: true } });
  const or: Record<string, unknown>[] = [
    { assignedToId: actor.userId },
    { contact: { is: { assignedToId: actor.userId } } },
  ];
  if (me?.waInstance) or.push({ waInstance: me.waInstance });
  return { OR: or };
}

/** True when the caller may open / reply to this conversation. */
export async function canSeeConversation(req: NextRequest, id: string): Promise<boolean> {
  const scope = await inboxScope(req);
  if (!scope) return true;
  const hit = await db.conversation.findFirst({ where: { AND: [{ id }, scope] }, select: { id: true } });
  return Boolean(hit);
}
