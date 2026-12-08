import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { sendWaText, waConfigured } from "@/lib/evolution";
import { sendViaSmtp, smtpConfigured } from "@/lib/mailer";

/**
 * Forward one or many leads to team member(s).
 * - Re-assigns the lead(s)
 * - Creates an in-app Notification
 * - Optionally pings the team member on WhatsApp/Email with lead details
 * POST { contactIds: string[], memberIds: string[], note?: string, notify?: "NONE"|"WHATSAPP"|"EMAIL"|"BOTH", userId?: string }
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const contactIds: string[] = Array.isArray(body.contactIds) ? body.contactIds : [];
    const memberIds: string[] = Array.isArray(body.memberIds) ? body.memberIds : body.memberId ? [body.memberId] : [];
    const note: string = (body.note || "").trim();
    const notify: string = body.notify || "BOTH";

    if (contactIds.length === 0) return NextResponse.json({ error: "Select at least one lead" }, { status: 400 });
    if (memberIds.length === 0) return NextResponse.json({ error: "Select at least one team member" }, { status: 400 });
    if (contactIds.length > 500) return NextResponse.json({ error: "Max 500 leads per forward" }, { status: 400 });

    const members = await db.teamMember.findMany({ where: { id: { in: memberIds }, active: true } });
    if (members.length === 0) return NextResponse.json({ error: "No active team member found" }, { status: 400 });

    const settings = await db.settings.findUnique({ where: { id: "default" } });
    const contacts = await db.contact.findMany({ where: { id: { in: contactIds } } });

    let waOk = 0;
    let emailOk = 0;

    for (const member of members) {
      await db.contact.updateMany({ where: { id: { in: contactIds } }, data: { assignedToId: member.id } });

      for (const c of contacts) {
        await db.activity.create({
          data: {
            type: "NOTE",
            content: `Lead forwarded to ${member.name}${note ? ` - "${note}"` : ""}`,
            contactId: c.id,
            userId: body.userId || null,
          },
        });
      }

      const names = contacts.slice(0, 3).map((c) => c.name).join(", ") + (contacts.length > 3 ? ` +${contacts.length - 3} more` : "");
      await db.notification.create({
        data: {
          type: "LEAD_FORWARDED",
          title: `${contacts.length} lead${contacts.length > 1 ? "s" : ""} forwarded to ${member.name}`,
          body: note ? `${names} - "${note}"` : names,
        },
      });

      // WhatsApp ping to the team member
      if ((notify === "WHATSAPP" || notify === "BOTH") && member.phone && waConfigured(settings)) {
        const lines = contacts.slice(0, 5).map((c) =>
          `- ${c.name}${c.company ? ` (${c.company})` : ""}${c.phone ? ` - ${c.phone}` : ""}${c.email ? ` - ${c.email}` : ""}`
        );
        const text = `New lead${contacts.length > 1 ? "s" : ""} assigned to you:\n${lines.join("\n")}${
          contacts.length > 5 ? `\n+${contacts.length - 5} more` : ""
        }${note ? `\n\nNote: ${note}` : ""}`;
        const res = await sendWaText(settings as never, member.phone, text);
        if (res.ok) waOk++;
      }

      // Email ping to the team member
      if ((notify === "EMAIL" || notify === "BOTH") && member.email && smtpConfigured(settings)) {
        const lines = contacts.slice(0, 8).map((c) =>
          `- ${c.name}${c.company ? ` (${c.company})` : ""}${c.phone ? ` | Ph: ${c.phone}` : ""}${c.email ? ` | ${c.email}` : ""}${
            c.machineInterest ? ` | Interest: ${c.machineInterest}` : ""
          }`
        );
        const res = await sendViaSmtp(settings as never, {
          to: member.email,
          subject: `${contacts.length} new lead${contacts.length > 1 ? "s" : ""} assigned to you`,
          body: `Hi ${member.name.split(" ")[0]},\n\nThe following lead${
            contacts.length > 1 ? "s have" : " has"
          } been assigned to you:\n\n${lines.join("\n")}${contacts.length > 8 ? `\n+${contacts.length - 8} more` : ""}${
            note ? `\n\nNote from owner: ${note}` : ""
          }\n\n${settings?.emailSignature || ""}`,
        });
        if (res.ok) emailOk++;
      }
    }

    return NextResponse.json({
      ok: true,
      assigned: contacts.length,
      members: members.length,
      whatsappPings: waOk,
      emailPings: emailOk,
    });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Forward failed" }, { status: 500 });
  }
}
