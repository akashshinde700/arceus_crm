/**
 * Settings secret masking - extracted from the API route so it can be unit
 * tested and reused. Next.js route modules may only export HTTP verbs and a
 * small config allowlist, so route files cannot double as utility modules.
 */

export const SECRET_KEYS = [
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

export type SecretKey = (typeof SECRET_KEYS)[number];

/** Never return raw secrets to the browser; return "" + a boolean map of configured secrets. */
export function sanitizeSettings<T extends Record<string, unknown>>(
  row: T
): T & { configuredSecrets: Record<SecretKey, boolean> } {
  const configuredSecrets = {} as Record<SecretKey, boolean>;
  const copy = { ...row } as Record<string, unknown>;
  for (const key of SECRET_KEYS) {
    const val = String(copy[key] || "").trim();
    configuredSecrets[key] = val.length > 0;
    copy[key] = "";
  }
  return { ...(copy as T), configuredSecrets };
}

export interface MemberSettings {
  id: string;
  companyName: string;
  currency: string;
  waDefaultTemplate: string;
  autoOutreachEnabled: boolean;
  waDelayMinSec: number;
  waDelayMaxSec: number;
  emailDelayMinSec: number;
  emailDelayMaxSec: number;
  notInterestedCooldownDays: number;
  /** true when the Evolution instance is fully configured (url + instance + key) */
  evolutionConfigured: boolean;
}

const num = (v: unknown, fallback: number) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

/**
 * The member-safe shape of GET /api/settings for non-admin roles (CALLER/REP).
 * Only what the member-facing views actually read; never infra URLs, SMTP
 * identity, AI/autopilot internals or secret configuration flags.
 */
export function memberSafeSettings(row: Record<string, unknown>): MemberSettings {
  const evolutionConfigured =
    String(row.evolutionApiUrl || "").trim().length > 0 &&
    String(row.evolutionInstance || "").trim().length > 0 &&
    String(row.evolutionApiKey || "").trim().length > 0;
  return {
    id: String(row.id || "default"),
    companyName: String(row.companyName || ""),
    currency: String(row.currency || "INR"),
    waDefaultTemplate: String(row.waDefaultTemplate || ""),
    autoOutreachEnabled: Boolean(row.autoOutreachEnabled),
    waDelayMinSec: num(row.waDelayMinSec, 12),
    waDelayMaxSec: num(row.waDelayMaxSec, 120),
    emailDelayMinSec: num(row.emailDelayMinSec, 3),
    emailDelayMaxSec: num(row.emailDelayMaxSec, 10),
    notInterestedCooldownDays: num(row.notInterestedCooldownDays, 10),
    evolutionConfigured,
  };
}

/** Admin payload = existing sanitize behaviour + the evolutionConfigured flag. */
export function adminSettings<T extends Record<string, unknown>>(
  row: T
): ReturnType<typeof sanitizeSettings<T>> & { evolutionConfigured: boolean } {
  const out = sanitizeSettings(row);
  const evolutionConfigured =
    String((row as Record<string, unknown>).evolutionApiUrl || "").trim().length > 0 &&
    String((row as Record<string, unknown>).evolutionInstance || "").trim().length > 0 &&
    String((row as Record<string, unknown>).evolutionApiKey || "").trim().length > 0;
  return { ...out, evolutionConfigured };
}
