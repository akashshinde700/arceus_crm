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
