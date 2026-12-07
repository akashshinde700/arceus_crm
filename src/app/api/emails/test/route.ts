import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { sendViaSmtp, smtpConfigured } from "@/lib/mailer";

/**
 * Send a tiny test email through the SMTP server saved in Settings.
 *
 * POST { to?: string } - recipient; defaults to the SMTP user address.
 *
 * 200 = SMTP accepted the message, 400 = missing/invalid config or recipient,
 * 502 = the SMTP server rejected the send (auth, relay, TLS errors).
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const payload = (await req.json().catch(() => null)) as { to?: string } | null;
  const settings = await db.settings.findUnique({ where: { id: "default" } });

  if (!settings || !smtpConfigured(settings)) {
    return NextResponse.json(
      { ok: false, error: "SMTP is not configured - save host, user and password in Email settings first." },
      { status: 400 }
    );
  }

  const to = (payload?.to || "").trim() || (settings.smtpUser || "").trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
    return NextResponse.json({ ok: false, error: "Invalid recipient address." }, { status: 400 });
  }

  const res = await sendViaSmtp(
    {
      smtpHost: settings.smtpHost || "",
      smtpPort: settings.smtpPort,
      smtpSecure: settings.smtpSecure,
      smtpUser: settings.smtpUser || "",
      smtpPass: settings.smtpPass || "",
      companyName: settings.companyName,
      emailSignature: settings.emailSignature,
    },
    {
      to,
      subject: "Arceus CRM - SMTP test",
      body: "This is a test email sent from Arceus CRM. If you can read this, SMTP is working correctly.",
      fromName: "Arceus CRM",
      priority: "normal",
    }
  );

  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error || "SMTP send failed" }, { status: 502 });
  }
  return NextResponse.json({ ok: true, response: res.response, messageId: res.messageId });
}
