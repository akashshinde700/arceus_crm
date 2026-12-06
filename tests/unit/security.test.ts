import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import {
  isSafeExternalUrl,
  resolveSafeAttachmentPath,
  safeExtForMime,
} from "@/lib/security";
import {
  signSessionToken,
  timingSafeEqualStr,
  verifyMetaSignature,
} from "@/lib/auth";

describe("security: SSRF URL validation", () => {
  it("allows valid public http/https URLs", () => {
    assert.equal(isSafeExternalUrl("https://arceus.in/catalog.pdf"), true);
    assert.equal(isSafeExternalUrl("http://example.com/about"), true);
  });

  it("blocks localhost, loopback, metadata, private IPs, and non-http schemes", () => {
    assert.equal(isSafeExternalUrl("file:///etc/passwd"), false);
    assert.equal(isSafeExternalUrl("http://localhost:3000/api/settings"), false);
    assert.equal(isSafeExternalUrl("http://127.0.0.1:8080"), false);
    assert.equal(isSafeExternalUrl("http://169.254.169.254/latest/meta-data"), false);
    assert.equal(isSafeExternalUrl("http://10.0.0.1/admin"), false);
    assert.equal(isSafeExternalUrl("http://192.168.1.10/"), false);
    assert.equal(isSafeExternalUrl("http://172.16.5.4/"), false);
    assert.equal(isSafeExternalUrl("http://[::1]:3000/"), false);
    assert.equal(isSafeExternalUrl("http://internal.local/secret"), false);
  });

  it("allowLoopback permits same-server gateway URLs but not private/metadata ranges", () => {
    assert.equal(isSafeExternalUrl("http://127.0.0.1:8081", { allowLoopback: true }), true);
    assert.equal(isSafeExternalUrl("http://localhost:8081/instance/connect/foo", { allowLoopback: true }), true);
    assert.equal(isSafeExternalUrl("http://[::1]:8081/", { allowLoopback: true }), true);
    assert.equal(isSafeExternalUrl("http://127.8.9.10:8081/", { allowLoopback: true }), true);
    // private / metadata / link-local stay blocked even with allowLoopback
    assert.equal(isSafeExternalUrl("http://10.0.0.1/admin", { allowLoopback: true }), false);
    assert.equal(isSafeExternalUrl("http://192.168.1.10/", { allowLoopback: true }), false);
    assert.equal(isSafeExternalUrl("http://169.254.169.254/latest", { allowLoopback: true }), false);
    assert.equal(isSafeExternalUrl("http://internal.local/x", { allowLoopback: true }), false);
    assert.equal(isSafeExternalUrl("file:///etc/passwd", { allowLoopback: true }), false);
  });
});

describe("security: attachment path resolution & upload MIME allowlist", () => {
  it("resolves safe /uploads/ paths inside public/uploads", () => {
    // path.resolve keeps this test cross-platform (Windows vs Unix roots)
    const root = path.resolve("/app/public/uploads");
    assert.equal(
      resolveSafeAttachmentPath("/uploads/brochure.pdf", root),
      path.resolve(root, "brochure.pdf")
    );
  });

  it("blocks path traversal and arbitrary local filesystem paths", () => {
    const root = path.resolve("/app/public/uploads");
    assert.equal(resolveSafeAttachmentPath("/etc/passwd", root), null);
    assert.equal(resolveSafeAttachmentPath("/uploads/../../etc/passwd", root), null);
    assert.equal(resolveSafeAttachmentPath("file:///etc/shadow", root), null);
    assert.equal(resolveSafeAttachmentPath("http://127.0.0.1/secret", root), null);
  });

  it("allows safe document/media MIMEs and blocks SVG/HTML/JS", () => {
    assert.equal(safeExtForMime("image/png"), "png");
    assert.equal(safeExtForMime("application/pdf"), "pdf");
    assert.equal(safeExtForMime("image/svg+xml"), null);
    assert.equal(safeExtForMime("text/html"), null);
    assert.equal(safeExtForMime("application/javascript"), null);
  });
});

describe("auth: HMAC signing and Meta webhook verification", () => {
  it("verifies timing-safe comparisons and signed session tokens", () => {
    assert.equal(timingSafeEqualStr("abc", "abc"), true);
    assert.equal(timingSafeEqualStr("abc", "abd"), false);
    assert.equal(timingSafeEqualStr("abc", "abcd"), false);

    const tok = signSessionToken("super-secret");
    assert.ok(tok.includes("."));
  });

  it("validates Meta X-Hub-Signature-256 signatures", () => {
    const body = JSON.stringify({ object: "page" });
    const secret = "meta-secret";
    const sig = "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");
    assert.equal(verifyMetaSignature(body, sig, secret), true);
    assert.equal(verifyMetaSignature(body, "sha256=deadbeef", secret), false);
    assert.equal(verifyMetaSignature(body, null, secret), false);
  });
});
