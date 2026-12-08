import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sendViaSmtp, smtpConfigured } from "@/lib/mailer";
import { resolveSafeAttachmentPath } from "@/lib/security";
import path from "path";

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

/** Resolve an attachment entry strictly to `/uploads/...` or a validated public http(s) URL. */
function toNodemailerAttachment(a: { url: string; filename?: string }): { filename: string; path: string } | null {
  const safePath = resolveSafeAttachmentPath(a.url);
  if (!safePath) return null;
  const fallbackName = a.url.startsWith("/uploads/")
    ? path.basename(safePath)
    : a.url.split("/").pop()?.split("?")[0] || "attachment";
  return { filename: a.filename || fallbackName, path: safePath };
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

    const attachments: { url: string; filename?: string }[] = Array.isArray(body.attachments)
      ? body.attachments.filter((a: unknown) => a && typeof (a as { url?: unknown }).url === "string").slice(0, 8)
      : [];
    const mapped = attachments.map(toNodemailerAttachment);
    if (mapped.some((m) => m === null)) {
      return NextResponse.json(
        { error: "Invalid attachment path — only uploaded /uploads/* files or public http(s) URLs are allowed" },
        { status: 400 }
      );
    }
    const nodemailerAttachments = mapped.filter((m): m is { filename: string; path: string } => m !== null);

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
          attachments: nodemailerAttachments,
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
        attachments: attachments.length ? JSON.stringify(attachments) : null,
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
            ? `Email sent to ${email.toEmail}: "${email.subject}"${attachments.length ? ` (${attachments.length} attachment${attachments.length > 1 ? "s" : ""})` : ""}`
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
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to send" }, { status: 500 });
  }
}
