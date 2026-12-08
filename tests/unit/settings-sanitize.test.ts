import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sanitizeSettings, SECRET_KEYS } from "@/lib/settings-sanitize";

describe("settings-sanitize: secret masking", () => {
  it("blanks every secret and reports which are configured", () => {
    const row: Record<string, unknown> = { id: "default", companyName: "Arceus" };
    for (const key of SECRET_KEYS) row[key] = `super-secret-${key}`;
    const out = sanitizeSettings(row);
    for (const key of SECRET_KEYS) {
      assert.equal(out[key], "", `${key} must not leave the server`);
      assert.equal(out.configuredSecrets[key], true);
    }
    assert.equal(out.companyName, "Arceus");
  });

  it("reports unconfigured secrets as false and passes through non-secrets", () => {
    const out = sanitizeSettings({ id: "default", smtpPass: "", evolutionApiKey: "   ", smtpHost: "mail.arceus.in" });
    assert.equal(out.configuredSecrets.smtpPass, false);
    assert.equal(out.configuredSecrets.evolutionApiKey, false);
    assert.equal(out.smtpHost, "mail.arceus.in");
  });
});

describe("settings-sanitize: member-safe subset", () => {
  it("returns only the member view-model, never infra/secrets/autopilot internals", async () => {
    const { memberSafeSettings } = await import("@/lib/settings-sanitize");
    const out = memberSafeSettings({
      id: "default",
      companyName: "Arceus",
      currency: "INR",
      waDefaultTemplate: "Hi {{name}}",
      autoOutreachEnabled: true,
      waDelayMinSec: 12,
      waDelayMaxSec: 120,
      emailDelayMinSec: 3,
      emailDelayMaxSec: 10,
      notInterestedCooldownDays: 10,
      evolutionApiUrl: "http://10.0.0.5:8080",
      evolutionInstance: "sales",
      evolutionApiKey: "evo-secret",
      smtpHost: "mail.internal",
      smtpPass: "smtp-secret",
      claudeApiKey: "claude-secret",
      metaVerifyToken: "meta-secret",
      aiReplyPersona: "persona",
      autoReplyGreeting: "greeting",
      glmModel: "glm-4-flash",
      configuredSecrets: { claudeApiKey: true },
    } as Record<string, unknown>);
    assert.deepEqual(Object.keys(out).sort(), [
      "autoOutreachEnabled",
      "companyName",
      "currency",
      "emailDelayMaxSec",
      "emailDelayMinSec",
      "evolutionConfigured",
      "id",
      "notInterestedCooldownDays",
      "waDefaultTemplate",
      "waDelayMaxSec",
      "waDelayMinSec",
    ]);
    assert.equal(out.evolutionConfigured, true);
    // nothing leaked
    const raw = JSON.stringify(out);
    for (const leak of ["10.0.0.5", "smtp-secret", "claude-secret", "meta-secret", "mail.internal", "evo-secret", "glm-4-flash", "persona"]) {
      assert.equal(raw.includes(leak), false, `member payload leaked ${leak}`);
    }
  });

  it("reports evolutionConfigured=false when any evolution piece is missing", async () => {
    const { memberSafeSettings } = await import("@/lib/settings-sanitize");
    for (const missing of ["evolutionApiUrl", "evolutionInstance", "evolutionApiKey"] as const) {
      const row: Record<string, unknown> = {
        id: "default",
        evolutionApiUrl: "http://x",
        evolutionInstance: "sales",
        evolutionApiKey: "k",
      };
      delete row[missing];
      assert.equal(memberSafeSettings(row).evolutionConfigured, false, `missing ${missing}`);
    }
  });

  it("admin payload keeps the full sanitized shape and adds evolutionConfigured", async () => {
    const { adminSettings } = await import("@/lib/settings-sanitize");
    const out = adminSettings({ id: "default", smtpHost: "m", smtpPass: "s", companyName: "C", evolutionApiUrl: "u", evolutionInstance: "i", evolutionApiKey: "k" });
    assert.equal(out.smtpPass, "");
    assert.equal(out.configuredSecrets.smtpPass, true);
    assert.equal(out.smtpHost, "m"); // admins keep infra config
    assert.equal(out.evolutionConfigured, true);
  });
});
