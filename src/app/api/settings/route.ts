import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";

const SECRET_KEYS = [
  "smtpPass",
  "evolutionApiKey",
  "indiamartApiKey",
  "metaVerifyToken",
  "glmApiKey",
  "geminiApiKey",
  "nvidiaApiKey",
  "openrouterApiKey",
  "claudeApiKey",
] as const;

type SecretKey = (typeof SECRET_KEYS)[number];

/** Never return raw secrets to the browser; return "" + a boolean map of configured secrets. */
export function sanitizeSettings<T extends Record<string, unknown>>(row: T): T & { configuredSecrets: Record<SecretKey, boolean> } {
  const configuredSecrets = {} as Record<SecretKey, boolean>;
  const copy = { ...row } as Record<string, unknown>;
  for (const key of SECRET_KEYS) {
    const val = String(copy[key] || "").trim();
    configuredSecrets[key] = val.length > 0;
    copy[key] = "";
  }
  return { ...(copy as T), configuredSecrets };
}

export async function GET() {
  let settings = await db.settings.findUnique({ where: { id: "default" } });
  if (!settings) {
    settings = await db.settings.create({ data: { id: "default" } });
  }
  return NextResponse.json(sanitizeSettings(settings));
}

export async function PUT(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const data: Record<string, unknown> = {};
    for (const key of [
      "companyName", "currency", "emailSignature", "waDefaultTemplate",
      "evolutionApiUrl", "evolutionInstance",
      "smtpHost", "smtpUser",
      "autoOutreachEmailSubject", "autoOutreachEmailBody", "autoOutreachWaBody", "autoOutreachMediaUrl",
      "followUpNudgeWaBody", "followUpNudgeEmailSubject", "followUpNudgeEmailBody",
      "appBaseUrl",
      "glmModel", "claudeModel", "openrouterModel",
      "autoReplyGreeting", "autoReplyAwayBody", "aiReplyPersona",
    ]) {
      if (key in body) data[key] = body[key] ?? "";
    }

    // Secret fields: only overwrite if a new non-empty, non-masked value is supplied,
    // or if explicitly listed in `clearSecrets`.
    const clearSecrets = Array.isArray(body.clearSecrets) ? new Set<string>(body.clearSecrets) : new Set<string>();
    for (const key of SECRET_KEYS) {
      if (clearSecrets.has(key)) {
        data[key] = "";
      } else if (key in body && typeof body[key] === "string") {
        const val = body[key].trim();
        if (val && !val.startsWith("••••")) {
          data[key] = val;
        }
      }
    }

    // SMTP port / TLS toggle need type coercion (they are not strings)
    if ("smtpPort" in body) data.smtpPort = Math.max(1, Math.min(65535, Number(body.smtpPort) || 587));
    if ("smtpSecure" in body) data.smtpSecure = Boolean(body.smtpSecure);
    if ("autoOutreachEnabled" in body) data.autoOutreachEnabled = Boolean(body.autoOutreachEnabled);
    // Auto-reply engine
    for (const key of ["autoReplyEnabled", "autoReplyAiEnabled", "businessHoursEnabled", "notifyOnAutoReply"]) {
      if (key in body) data[key] = Boolean(body[key]);
    }
    // Full autopilot switches
    for (const key of ["autoEnrichEnabled", "autoTouchEnabled", "dailyDigestEnabled", "aiAgentsAutoRun", "sendWindowEnabled", "autoIntentEnabled", "autoDealEnabled", "autoReapproachEnabled"]) {
      if (key in body) data[key] = Boolean(body[key]);
    }
    // Master autopilot kill-switch (also exposed via /api/autopilot/control)
    if ("autopilotPaused" in body) data.autopilotPaused = Boolean(body.autopilotPaused);
    if ("autoEnrichPerTick" in body) data.autoEnrichPerTick = Math.max(1, Math.min(20, Number(body.autoEnrichPerTick) || 8));
    if ("autoTouchDays" in body) data.autoTouchDays = Math.max(1, Math.min(30, Number(body.autoTouchDays) || 4));
    if ("sendWindowStartHour" in body) data.sendWindowStartHour = Math.max(0, Math.min(23, Number(body.sendWindowStartHour) || 9));
    if ("sendWindowEndHour" in body) data.sendWindowEndHour = Math.max(0, Math.min(23, Number(body.sendWindowEndHour) || 21));
    for (const key of ["autoTouchWaBody", "autoTouchEmailSubject", "autoTouchEmailBody", "autoReapproachEmailSubject", "autoReapproachEmailBody"]) {
      if (key in body) data[key] = body[key] ?? "";
    }
    if ("businessHoursStart" in body) data.businessHoursStart = Math.max(0, Math.min(23, Number(body.businessHoursStart) || 9));
    if ("businessHoursEnd" in body) data.businessHoursEnd = Math.max(1, Math.min(24, Number(body.businessHoursEnd) || 19));
    if ("autoReplyCooldownMin" in body) data.autoReplyCooldownMin = Math.max(1, Math.min(720, Number(body.autoReplyCooldownMin) || 30));
    // Delay bounds (humanized sending) vs day-based windows: different clamps
    for (const key of ["waDelayMinSec", "waDelayMaxSec", "emailDelayMinSec", "emailDelayMaxSec"]) {
      if (key in body) data[key] = Math.max(1, Math.min(3600, Number(body.waDelayMinSec ?? body[key]) || 10));
    }
    if ("waDelayMinSec" in body) data.waDelayMinSec = Math.max(1, Math.min(3600, Number(body.waDelayMinSec) || 15));
    if ("waDelayMaxSec" in body) data.waDelayMaxSec = Math.max(1, Math.min(3600, Number(body.waDelayMaxSec) || 45));
    if ("emailDelayMinSec" in body) data.emailDelayMinSec = Math.max(1, Math.min(3600, Number(body.emailDelayMinSec) || 10));
    if ("emailDelayMaxSec" in body) data.emailDelayMaxSec = Math.max(1, Math.min(3600, Number(body.emailDelayMaxSec) || 30));
    for (const key of ["missedFollowUpDays", "notInterestedCooldownDays"]) {
      if (key in body) data[key] = Math.max(1, Math.min(90, Number(body[key]) || 10));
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
    return NextResponse.json(sanitizeSettings(settings));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to save" }, { status: 500 });
  }
}
