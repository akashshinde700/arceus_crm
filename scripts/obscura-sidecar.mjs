#!/usr/bin/env node
/**
 * Optional Obscura sidecar for the CRM's scraping stack.
 *
 * The CRM already supports an Obscura sidecar: set
 *   OBSCURA_FETCH_URL=http://127.0.0.1:7788/
 * in the CRM's .env and client-website scraping will fall back to this
 * service whenever a site blocks direct fetching or needs JS rendering.
 *
 * This script is a tiny HTTP wrapper around the Obscura headless browser
 * (https://github.com/h4ckf0r0day/obscura - Rust anti-detect browser).
 *
 * Setup on the server:
 *   1. Install Obscura (pick one):
 *        - download a release binary from https://obscura.sh / GitHub releases
 *        - cargo install obscura  (builds from source)
 *   2. Run this sidecar next to the CRM:
 *        node scripts/obscura-sidecar.mjs          # listens on 127.0.0.1:7788
 *        PORT=9000 OBSCURA_BIN=/usr/local/bin/obscura node scripts/obscura-sidecar.mjs
 *   3. Add OBSCURA_FETCH_URL=http://127.0.0.1:7788/ to the CRM .env and restart.
 *
 * API:  POST /  { "url": "https://example.com" }  ->  { "text": "..." }
 */

import { createServer } from "node:http";
import { spawn } from "node:child_process";

const PORT = Number(process.env.PORT || 7788);
const OBSCURA_BIN = process.env.OBSCURA_BIN || "obscura";
const FETCH_TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT_MS || 20000);
/** Extra args appended to the obscura invocation (e.g. "--stealth --proxy http://..."). */
const EXTRA_ARGS = (process.env.OBSCURA_ARGS || "--stealth").split(/\s+/).filter(Boolean);

/** Only allow http(s) URLs - same policy the CRM applies. */
function isSafeUrl(u) {
  try {
    const parsed = new URL(String(u));
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && /^[\w.-]+\.[a-z]{2,}$/i.test(parsed.hostname);
  } catch {
    return false;
  }
}

function obscuraFetch(url) {
  return new Promise((resolve) => {
    const args = ["fetch", url, "--dump", "text", "--quiet", ...EXTRA_ARGS];
    let stdout = "";
    let stderr = "";
    let done = false;
    const finish = (ok, text) => {
      if (done) return;
      done = true;
      resolve({ ok, text });
    };
    try {
      const child = spawn(OBSCURA_BIN, args, { stdio: ["ignore", "pipe", "pipe"] });
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        finish(false, "");
      }, FETCH_TIMEOUT_MS);
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.on("data", (d) => (stderr += d));
      child.on("error", () => {
        clearTimeout(timer);
        finish(false, `spawn failed: ${stderr.slice(0, 200)}`);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        finish(code === 0 && stdout.trim().length > 0, stdout.trim());
      });
    } catch (e) {
      finish(false, String(e));
    }
  });
}

const server = createServer((req, res) => {
  if (req.method !== "POST" || !req.url.startsWith("/")) {
    res.writeHead(405, { "content-type": "application/json" });
    return res.end(JSON.stringify({ error: "POST { url } only" }));
  }
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("error", () => {});
  req.on("end", async () => {
    try {
      const { url } = JSON.parse(body || "{}");
      if (!isSafeUrl(url)) {
        res.writeHead(400, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: "invalid url" }));
      }
      const { ok, text } = await obscuraFetch(url);
      if (ok) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ text: text.slice(0, 20000) }));
      } else {
        res.writeHead(502, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "obscura fetch failed", detail: text.slice(0, 200) }));
      }
    } catch (e) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: String(e) }));
    }
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[obscura-sidecar] listening on http://127.0.0.1:${PORT} (bin: ${OBSCURA_BIN} ${EXTRA_ARGS.join(" ")})`);
});
