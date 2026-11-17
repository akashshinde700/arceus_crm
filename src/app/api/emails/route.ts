import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sendViaSmtp, smtpConfigured } from "@/lib/mailer";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const contactId = sp.get("contactId");
  const limit = Math.min(Number(sp.get("limit")) || 50, 200);
  const where: Record<string, unknown> = {};
  if (contactId) where.contactId = contactId;
  const emails = await db.emailLog.findMany({
    where,
    include: { contact: { select: { id: true, name: true, company: true } }, sentBy: true },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return NextResponse.json(emails);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body.toEmail?.trim() || !body.subject?.trim() || !body.body?.trim()) {
      return NextResponse.json({ error: "toEmail, subject and body are required" }, { status: 400 });
    }
    // Append signature if provided by settings
    let finalBody = body.body;
    const settings = await db.settings.findUnique({ where: { id: "default" } });
    if (settings?.emailSignature && !finalBody.includes(settings.emailSignature)) {
      finalBody = `${finalBody}\n\n---\n${settings.emailSignature}`;
    }

    let status = "SIMULATED";
    let error: string | null = null;

    if (smtpConfigured(settings)) {
      const result = await sendViaSmtp(
        {
          smtpHost: settings!.smtpHost,
          smtpPort: settings!.smtpPort,
          smtpSecure: settings!.smtpSecure,
          smtpUser: settings!.smtpUser,
          smtpPass: settings!.smtpPass,
          companyName: settings!.companyName,
        },
        {
          to: body.toEmail.trim(),
          cc: body.cc,
          bcc: body.bcc,
          subject: body.subject.trim(),
          body: finalBody,
          priority: body.priority === "high" || body.priority === "low" ? body.priority : "normal",
        }
      );
      if (result.ok) {
        status = "SENT";
      } else {
        status = "FAILED";
        error = result.error || "SMTP error";
      }
    }

    const email = await db.emailLog.create({
      data: {
        toEmail: body.toEmail.trim(),
        cc: body.cc?.trim() || null,
        bcc: body.bcc?.trim() || null,
        subject: body.subject.trim(),
        body: finalBody,
        status,
        error,
        contactId: body.contactId || null,
        dealId: body.dealId || null,
        sentById: body.sentById || null,
      },
      include: { contact: true, sentBy: true },
    });

    await db.activity.create({
      data: {
        type: "EMAIL",
        content:
          status === "SENT"
            ? `Email sent to ${email.toEmail}: "${email.subject}"`
            : status === "FAILED"
              ? `Email FAILED to ${email.toEmail}: "${email.subject}" - ${error}`
              : `Email queued (demo mode, no SMTP configured) to ${email.toEmail}: "${email.subject}"`,
        contactId: email.contactId,
        dealId: email.dealId,
        userId: email.sentById,
      },
    });

    // Non-2xx so the client shows a clear error toast, but the log row is still saved.
    if (status === "FAILED") {
      return NextResponse.json({ ...email, delivered: false, error }, { status: 502 });
    }
    return NextResponse.json({ ...email, delivered: status === "SENT" }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to send" }, { status: 500 });
  }
}
