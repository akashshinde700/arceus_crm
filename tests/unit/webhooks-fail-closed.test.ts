import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { NextRequest } from "next/server";

/**
 * Webhook endpoints must FAIL CLOSED when their secret is not configured -
 * an open inbound webhook lets anyone inject fake mail/leads and trigger real
 * outbound sends. These tests never touch the DB: the fail-closed branch
 * responds before any query runs.
 */
import { POST as emailPOST } from "@/app/api/webhooks/email/route";
import { POST as metaPOST, GET as metaGET } from "@/app/api/webhooks/meta/route";
import { POST as waPOST } from "@/app/api/webhooks/whatsapp/route";

const saved = { ...process.env };

beforeEach(() => {
  delete process.env.EMAIL_WEBHOOK_SECRET;
  delete process.env.META_APP_SECRET;
  delete process.env.WHATSAPP_WEBHOOK_SECRET;
});
afterEach(() => {
  process.env = { ...saved };
});

function post(url: string, headers: Record<string, string> = {}, body = "{}") {
  return new NextRequest(url, { method: "POST", headers, body });
}

describe("webhook: email fails closed", () => {
  it("returns 503 when EMAIL_WEBHOOK_SECRET is not configured", async () => {
    const res = await emailPOST(post("http://localhost/api/webhooks/email", {}, '{"from":"a@b.c","text":"hi"}'));
    assert.equal(res.status, 503);
  });

  it("returns 401 for a wrong token when configured", async () => {
    process.env.EMAIL_WEBHOOK_SECRET = "right-secret";
    const res = await emailPOST(post("http://localhost/api/webhooks/email", { "x-webhook-secret": "wrong" }, '{"from":"a@b.c","text":"hi"}'));
    assert.equal(res.status, 401);
  });

  it("accepts the correct token and rejects the empty body politely", async () => {
    process.env.EMAIL_WEBHOOK_SECRET = "right-secret";
    const res = await emailPOST(post("http://localhost/api/webhooks/email?token=right-secret", {}, "not json"));
    assert.equal(res.status, 400);
  });
});

describe("webhook: meta fails closed", () => {
  it("returns 503 when META_APP_SECRET is not configured", async () => {
    const res = await metaPOST(post("http://localhost/api/webhooks/meta", {}, '{"object":"page"}'));
    assert.equal(res.status, 503);
  });

  it("returns 401 for a missing/invalid signature when configured", async () => {
    process.env.META_APP_SECRET = "app-secret";
    const res = await metaPOST(post("http://localhost/api/webhooks/meta", { "x-hub-signature-256": "sha256=bad" }, '{"object":"page"}'));
    assert.equal(res.status, 401);
  });

  it("accepts a correctly signed empty payload without touching the DB", async () => {
    process.env.META_APP_SECRET = "app-secret";
    const body = '{"object":"not-a-page"}';
    const sig = "sha256=" + crypto.createHmac("sha256", "app-secret").update(body).digest("hex");
    const res = await metaPOST(post("http://localhost/api/webhooks/meta", { "x-hub-signature-256": sig }, body));
    assert.equal(res.status, 200);
    const data = (await res.json()) as { received?: boolean };
    assert.equal(data.received, true);
  });

  it("GET verification rejects the old hardcoded default token", async () => {
    const res = await metaGET(new NextRequest("http://localhost/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=arceus-crm&hub.challenge=x"));
    assert.equal(res.status, 403);
  });
});

describe("webhook: whatsapp fails closed", () => {
  it("returns 401 when neither env nor Settings key is configured", async () => {
    // mock-db returns null settings -> no Evolution API key either
    const res = await waPOST(post("http://localhost/api/webhooks/whatsapp", {}, "{}"));
    assert.equal(res.status, 401);
  });
});
