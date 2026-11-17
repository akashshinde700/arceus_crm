import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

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
    const email = await db.emailLog.create({
      data: {
        toEmail: body.toEmail.trim(),
        subject: body.subject.trim(),
        body: finalBody,
        status: "SENT",
        contactId: body.contactId || null,
        dealId: body.dealId || null,
        sentById: body.sentById || null,
      },
      include: { contact: true, sentBy: true },
    });
    await db.activity.create({
      data: { type: "EMAIL", content: `Email sent to ${email.toEmail}: "${email.subject}"`, contactId: email.contactId, dealId: email.dealId, userId: email.sentById },
    });
    return NextResponse.json(email, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to send" }, { status: 500 });
  }
}
