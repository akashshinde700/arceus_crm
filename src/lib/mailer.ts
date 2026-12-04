import nodemailer from "nodemailer";

/**
 * Real SMTP email sending for Arceus CRM.
 * Capability parity with xhit/go-simple-mail: STARTTLS / implicit TLS (SSL),
 * SMTP auth (LOGIN/PLAIN), CC/BCC, HTML + plain-text alternative body,
 * priority headers, connection/greeting timeouts.
 */

export interface SmtpSettings {
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
  companyName?: string | null;
  emailSignature?: string | null;
}

export interface MailAttachment {
  filename?: string;
  path?: string; // http(s) URL or file path - nodemailer downloads URLs automatically
}

export interface SendMailOptions {
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  body: string;
  fromName?: string;
  priority?: "high" | "normal" | "low";
  attachments?: MailAttachment[];
}

export interface SendMailResult {
  ok: boolean;
  error?: string;
  messageId?: string;
  response?: string;
}

export function smtpConfigured(s: Partial<SmtpSettings> | null | undefined): boolean {
  return Boolean(s && s.smtpHost?.trim() && s.smtpUser?.trim() && s.smtpPass);
}

/** Create a configured nodemailer transport (no network calls here). */
export function createTransport(s: SmtpSettings) {
  return nodemailer.createTransport({
    host: s.smtpHost.trim(),
    port: Number(s.smtpPort) || 587,
    // secure=true -> implicit TLS (usually port 465); false -> STARTTLS when offered (587)
    secure: Boolean(s.smtpSecure),
    auth: { user: s.smtpUser.trim(), pass: s.smtpPass },
    // Verify TLS certs by default; set SMTP_ALLOW_SELF_SIGNED=true only for trusted self-hosted relays
    tls: { rejectUnauthorized: process.env.SMTP_ALLOW_SELF_SIGNED !== "true" },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  });
}

/** Convert a plain-text body into a readable HTML alternative (like go-simple-mail's html body support). */
export function textToHtml(text: string): string {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const paragraphs = escaped
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px 0;">${p.replace(/\n/g, "<br/>")}</p>`)
    .join("");
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#1f2937;">${paragraphs}</div>`;
}

/** Send an email via the configured SMTP server. Never throws - returns a result object. */
export async function sendViaSmtp(s: SmtpSettings, opts: SendMailOptions): Promise<SendMailResult> {
  try {
    const transport = createTransport(s);
    const fromName = (opts.fromName || s.companyName || "Arceus CRM").replace(/["<>]/g, "").trim();
    const info = await transport.sendMail({
      from: `"${fromName}" <${s.smtpUser.trim()}>`,
      to: opts.to.trim(),
      cc: opts.cc?.trim() || undefined,
      bcc: opts.bcc?.trim() || undefined,
      subject: opts.subject,
      text: opts.body,
      html: textToHtml(opts.body),
      priority: opts.priority && opts.priority !== "normal" ? opts.priority : undefined,
      attachments: opts.attachments?.length ? opts.attachments : undefined,
    });
    return { ok: true, messageId: info.messageId, response: info.response };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "SMTP send failed" };
  }
}

/** Verify SMTP connection + auth without sending a message. */
export async function verifySmtp(s: SmtpSettings): Promise<SendMailResult> {
  try {
    const transport = createTransport(s);
    await transport.verify();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "SMTP verification failed" };
  }
}

/** Split an address list string like "a@b.com, c@d.com" into an array. */
export function splitAddresses(raw: string | undefined | null): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;\n]/)
    .map((a) => a.trim())
    .filter(Boolean);
}
