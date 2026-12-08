import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";

/**
 * PUT /api/settings - admin-only, clamps numeric fields per-key (regression:
 * wa/email delay fields used to cross-read waDelayMinSec for every key) and
 * never returns raw secrets.
 */
import { PUT } from "@/app/api/settings/route";

const SECRET = "unit-test-secret";
const g = globalThis as unknown as {
  __mockModel?: Record<string, Record<string, unknown>>;
};

const savedEnv = process.env.CRM_API_SECRET;
const savedModel = g.__mockModel;

beforeEach(() => {
  process.env.CRM_API_SECRET = SECRET;
});
afterEach(() => {
  if (savedEnv === undefined) delete process.env.CRM_API_SECRET;
  else process.env.CRM_API_SECRET = savedEnv;
  g.__mockModel = savedModel;
});

function put(body: unknown, headers: Record<string, string> = { "x-api-key": SECRET }) {
  const req = new NextRequest("http://localhost/api/settings", {
    method: "PUT",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return PUT(req);
}

describe("PUT /api/settings", () => {
  it("requires admin", async () => {
    const res = await put({}, {});
    assert.equal(res.status, 403);
  });

  it("clamps each delay field independently", async () => {
    let seen: Record<string, unknown> | null = null;
    g.__mockModel = {
      settings: {
        upsert: async (args: { update: Record<string, unknown> }) => {
          seen = args.update;
          return { id: "default", ...args.update };
        },
      },
    };
    const res = await put({ waDelayMinSec: 99999, emailDelayMinSec: 5, emailDelayMaxSec: 99999 });
    assert.equal(res.status, 200);
    assert.equal(seen!.waDelayMinSec, 3600); // high clamp
    assert.equal(seen!.emailDelayMinSec, 5); // untouched
    assert.equal(seen!.emailDelayMaxSec, 3600); // high clamp, independent of the wa key
    assert.equal(seen!.waDelayMaxSec, undefined); // untouched keys stay untouched
  });

  it("raises max to min when the pair comes in inverted", async () => {
    let seen: Record<string, unknown> | null = null;
    g.__mockModel = {
      settings: {
        upsert: async (args: { update: Record<string, unknown> }) => {
          seen = args.update;
          return { id: "default", ...args.update };
        },
      },
    };
    await put({ waDelayMinSec: 100, waDelayMaxSec: 20 });
    assert.equal(seen!.waDelayMaxSec, seen!.waDelayMinSec);
  });

  it("never returns raw secrets, even ones it just accepted", async () => {
    g.__mockModel = {
      settings: {
        upsert: async (args: { update: Record<string, unknown> }) => ({ id: "default", ...args.update, smtpPass: "brand-new-secret" }),
      },
    };
    const res = await put({ smtpPass: "brand-new-secret" });
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown> & { configuredSecrets: Record<string, boolean> };
    assert.equal(body.smtpPass, "");
    assert.equal(body.configuredSecrets.smtpPass, true);
  });

  it("does not overwrite secrets with masked placeholders", async () => {
    let seen: Record<string, unknown> | null = null;
    g.__mockModel = {
      settings: {
        upsert: async (args: { update: Record<string, unknown> }) => {
          seen = args.update;
          return { id: "default", ...args.update };
        },
      },
    };
    await put({ smtpPass: "••••••••" });
    assert.equal(seen!.smtpPass, undefined);
  });
});

describe("GET /api/settings", () => {
  it("gives admins the full sanitized payload", async () => {
    const { GET } = await import("@/app/api/settings/route");
    g.__mockModel = {
      settings: {
        findUnique: async () => ({ id: "default", companyName: "Arceus", smtpHost: "mail.internal", smtpPass: "super-secret", evolutionApiUrl: "http://x", evolutionInstance: "i", evolutionApiKey: "evo-secret" }),
        create: async () => ({ id: "default" }),
      },
    };
    const res = await GET(new NextRequest("http://localhost/api/settings", { headers: { "x-api-key": SECRET } }));
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.smtpHost, "mail.internal");
    assert.equal(body.smtpPass, "");
    assert.equal(body.evolutionConfigured, true);
  });

  it("gives non-admin members only the member-safe subset", async () => {
    const { GET } = await import("@/app/api/settings/route");
    const { signUserToken } = await import("@/lib/auth");
    g.__mockModel = {
      settings: {
        findUnique: async () => ({ id: "default", companyName: "Arceus", smtpHost: "mail.internal", smtpPass: "super-secret", evolutionApiUrl: "http://10.0.0.5:8080", evolutionInstance: "sales", evolutionApiKey: "evo-secret", glmModel: "glm-4-flash", autoReplyGreeting: "hello", aiReplyPersona: "persona" }),
        create: async () => ({ id: "default" }),
      },
    };
    (globalThis as unknown as { __mockMember: { role: string; active: boolean } }).__mockMember = { role: "REP", active: true };
    const cookie = signUserToken(SECRET, "member-1");
    const res = await GET(new NextRequest("http://localhost/api/settings", { headers: { cookie: `arceus_session=${cookie}` } }));
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.companyName, "Arceus");
    assert.equal(body.evolutionConfigured, true);
    assert.equal(body.smtpHost, undefined);
    assert.equal(body.smtpPass, undefined);
    assert.equal(body.evolutionApiUrl, undefined);
    assert.equal(body.glmModel, undefined);
    assert.equal(body.aiReplyPersona, undefined);
    assert.equal(body.configuredSecrets, undefined);
    delete (globalThis as unknown as { __mockMember?: unknown }).__mockMember;
  });
});
