import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function GET() {
  let settings = await db.settings.findUnique({ where: { id: "default" } });
  if (!settings) {
    settings = await db.settings.create({ data: { id: "default" } });
  }
  return NextResponse.json(settings);
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const data: Record<string, unknown> = {};
    for (const key of ["companyName", "currency", "emailSignature", "waDefaultTemplate", "evolutionApiUrl", "evolutionApiKey", "evolutionInstance", "smtpHost", "smtpUser", "smtpPass"]) {
      if (key in body) data[key] = body[key] ?? "";
    }
    // SMTP port / TLS toggle need type coercion (they are not strings)
    if ("smtpPort" in body) data.smtpPort = Math.max(1, Math.min(65535, Number(body.smtpPort) || 587));
    if ("smtpSecure" in body) data.smtpSecure = Boolean(body.smtpSecure);
    const settings = await db.settings.upsert({
      where: { id: "default" },
      update: data,
      create: { id: "default", ...data },
    });
    return NextResponse.json(settings);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to save" }, { status: 500 });
  }
}
