import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sendViaSmtp, smtpConfigured } from "@/lib/mailer";
import { resolveSafeAttachmentPath } from "@/lib/security";
import { getActor } from "@/lib/admin";
import { clientIp, consumeHourlyQuota } from "@/lib/rate-limit";
import path from "path";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MAX_RECIPIENTS = 10;
const MEMBER_SEND_QUOTA_PER_HOUR = 60;
const MEMBER_VIEW = { select: { id: true, name: true, color: true, role: true } };

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const contactId = sp.get("contactId");
  const limit = Math.min(Number(sp.get("limit")) || 50, 200);
  const where: Record<string, unknown> = {};
  if (contactId) where.contactId = contactId;
  const emails = await db.emailLog.findMany({
    where,
    include: { contact: { select: { id: true, name: true, company: true } }, sentBy: MEMBER_VIEW },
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
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to send email." }, { status: 403 });
  }
  // members get an hourly send quota (owner/manager unaffected) - the shared
  // SMTP must not become an open relay for a misused member account
  if (!actor.isAdmin) {
    const quota = consumeHourlyQuota(`email:${actor.userId ?? clientIp(req)}`, MEMBER_SEND_QUOTA_PER_HOUR);
    if (!quota.allowed) {
      return NextResponse.json(
        { error: `Hourly send limit reached. Try again in ${Math.ceil(quota.retryAfterSec / 60)} minute(s).` },
        { status: 429, headers: { "Retry-After": String(quota.retryAfterSec) } }
      );
    }
  }
  try {
    const body = await req.json();
    const toEmail = String(body.toEmail || "").trim().toLowerCase();
    if (!toEmail || !EMAIL_RE.test(toEmail) || !body.subject?.trim() || !body.body?.trim()) {
      return NextResponse.json({ error: "A valid toEmail, subject and body are required" }, { status: 400 });
    }
    if (body.subject.length > 300 || body.body.length > 50_000) {
      return NextResponse.json({ error: "Subject or body too long" }, { status: 400 });
    }
    const recipients = (v: unknown) =>
      String(v || "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, MAX_RECIPIENTS);
    const cc = recipients(body.cc);
    const bcc = recipients(body.bcc);
    if ([...cc, ...bcc].some((a) => !EMAIL_RE.test(a))) {
      return NextResponse.json({ error: "Invalid cc/bcc address" }, { status: 400 });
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
          to: toEmail,
          cc: cc.join(", ") || undefined,
          bcc: bcc.join(", ") || undefined,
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

    // log row + timeline activity atomically (they must never drift apart)
    const email = await db.$transaction(async (tx) => {
      const created = await tx.emailLog.create({
        data: {
          toEmail,
          cc: cc.join(", ") || null,
          bcc: bcc.join(", ") || null,
          subject: body.subject.trim(),
          body: finalBody,
          attachments: attachments.length ? JSON.stringify(attachments) : null,
          status,
          error,
          contactId: body.contactId || null,
          dealId: body.dealId || null,
          // the sender is whoever is signed in, never a client-supplied id
          sentById: actor.userId ?? null,
        },
        include: { contact: { select: { id: true, name: true, company: true } }, sentBy: MEMBER_VIEW },
      });
      await tx.activity.create({
        data: {
          type: "EMAIL",
          content:
            status === "SENT"
              ? `Email sent to ${created.toEmail}: "${created.subject}"${attachments.length ? ` (${attachments.length} attachment${attachments.length > 1 ? "s" : ""})` : ""}`
              : status === "FAILED"
                ? `Email FAILED to ${created.toEmail}: "${created.subject}" - ${error}`
                : `Email queued (demo mode, no SMTP configured) to ${created.toEmail}: "${created.subject}"`,
          contactId: created.contactId,
          dealId: created.dealId,
          userId: created.sentById,
        },
      });
      return created;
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
