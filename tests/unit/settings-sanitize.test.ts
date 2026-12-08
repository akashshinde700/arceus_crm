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
