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
    for (const key of [
      "companyName", "currency", "emailSignature", "waDefaultTemplate",
      "evolutionApiUrl", "evolutionApiKey", "evolutionInstance",
      "smtpHost", "smtpUser", "smtpPass",
      "autoOutreachEmailSubject", "autoOutreachEmailBody", "autoOutreachWaBody", "autoOutreachMediaUrl",
      "followUpNudgeWaBody", "followUpNudgeEmailSubject", "followUpNudgeEmailBody",
      "indiamartApiKey", "metaVerifyToken", "appBaseUrl",
      "glmApiKey", "glmModel", "geminiApiKey", "nvidiaApiKey", "claudeApiKey", "claudeModel",
      "autoReplyGreeting", "autoReplyAwayBody", "aiReplyPersona",
    ]) {
      if (key in body) data[key] = body[key] ?? "";
    }
    // SMTP port / TLS toggle need type coercion (they are not strings)
    if ("smtpPort" in body) data.smtpPort = Math.max(1, Math.min(65535, Number(body.smtpPort) || 587));
    if ("smtpSecure" in body) data.smtpSecure = Boolean(body.smtpSecure);
    if ("autoOutreachEnabled" in body) data.autoOutreachEnabled = Boolean(body.autoOutreachEnabled);
    // Auto-reply engine
    for (const key of ["autoReplyEnabled", "autoReplyAiEnabled", "businessHoursEnabled", "notifyOnAutoReply"]) {
      if (key in body) data[key] = Boolean(body[key]);
    }
    if ("businessHoursStart" in body) data.businessHoursStart = Math.max(0, Math.min(23, Number(body.businessHoursStart) || 9));
    if ("businessHoursEnd" in body) data.businessHoursEnd = Math.max(1, Math.min(24, Number(body.businessHoursEnd) || 19));
    if ("autoReplyCooldownMin" in body) data.autoReplyCooldownMin = Math.max(1, Math.min(720, Number(body.autoReplyCooldownMin) || 30));
    // Delay bounds (humanized sending)
    for (const key of ["waDelayMinSec", "waDelayMaxSec", "emailDelayMinSec", "emailDelayMaxSec", "missedFollowUpDays", "notInterestedCooldownDays"]) {
      if (key in body) data[key] = Math.max(1, Math.min(3600, Number(body[key]) || 10));
    }
    // Keep min <= max for the humanized delays
    if ("waDelayMinSec" in data && "waDelayMaxSec" in data && Number(data.waDelayMinSec) > Number(data.waDelayMaxSec)) {
      data.waDelayMaxSec = data.waDelayMinSec;
    }
    if ("emailDelayMinSec" in data && "emailDelayMaxSec" in data && Number(data.emailDelayMinSec) > Number(data.emailDelayMaxSec)) {
      data.emailDelayMaxSec = data.emailDelayMinSec;
    }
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
