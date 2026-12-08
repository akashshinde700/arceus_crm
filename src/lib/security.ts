import path from "node:path";
import net from "node:net";

/**
 * Security utilities: SSRF URL validation, safe upload resolution,
 * and strict MIME/extension allowlists.
 */

/** Max upload size (30MB). Shared by /api/upload (write) and /uploads/... (read). */
export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
  "169.254.169.254",
]);

/** Returns true if an IPv4 address belongs to loopback, private, link-local, or reserved space. */
function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a >= 224) return true; // multicast / reserved
  return false;
}

/** Returns true if an IPv6 address is loopback, unspecified, link-local, or unique-local. */
function isPrivateIpv6(ip: string): boolean {
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (lower === "::" || lower === "::1") return true;
  if (lower.startsWith("::ffff:")) {
    return isPrivateIpv4(lower.slice(7));
  }
  if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) return true;
  return false;
}

/**
 * Validate that a URL is a safe public http(s) URL (anti-SSRF).
 * Rejects file://, localhost, .local/.internal domains, and private/metadata IPs.
 *
 * `allowLoopback` permits 127.0.0.0/8, ::1 and `localhost` - use it ONLY for
 * gateway URLs that live on the same server as the CRM (e.g. a locally
 * installed Evolution API instance). It never lifts the block on private
 * ranges, link-local or metadata IPs.
 */
export interface SafeUrlOptions {
  allowLoopback?: boolean;
}

export function isSafeExternalUrl(rawUrl: string, opts?: SafeUrlOptions): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return false;
  if (BLOCKED_HOSTNAMES.has(host)) {
    if (opts?.allowLoopback && (host === "localhost" || host === "localhost.localdomain")) return true;
    return false;
  }
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) return false;

  if (opts?.allowLoopback && isLoopbackHost(host)) return true;

  const ipType = net.isIP(host);
  if (ipType === 4) return !isPrivateIpv4(host);
  if (ipType === 6) return !isPrivateIpv6(host);

  return host.includes(".");
}

/** True for loopback-only hosts: 127.0.0.0/8, ::1 (not private ranges). */
export function isLoopbackHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h === "localhost.localdomain") return true;
  if (net.isIP(h) === 4) {
    return h.split(".")[0] === "127";
  }
  if (net.isIP(h) === 6) {
    return h === "::1";
  }
  return false;
}

/** True when the URL points at a loopback host (same-server service). */
export function isLoopbackUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    return isLoopbackHost(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Resolve a local upload URL (`/uploads/<file>`) strictly inside `public/uploads`,
 * or validate an external http(s) URL. Returns null for anything unsafe (e.g., `/etc/passwd`, `../`).
 */
export function resolveSafeAttachmentPath(
  url: string,
  uploadsRoot = path.resolve(process.cwd(), "public", "uploads")
): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (trimmed.startsWith("/uploads/")) {
    const rel = trimmed.slice("/uploads/".length);
    if (!rel || rel.includes("\0")) return null;
    const resolved = path.resolve(uploadsRoot, rel);
    if (!resolved.startsWith(uploadsRoot + path.sep)) return null;
    return resolved;
  }
  if (isSafeExternalUrl(trimmed)) return trimmed;
  return null;
}

/** Strict allowlist of safe upload MIME types mapped to safe extensions (excludes SVG/HTML/JS). */
export const SAFE_UPLOAD_MIME_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/zip": "zip",
  "text/csv": "csv",
  "text/plain": "txt",
};

export function safeExtForMime(mime: string | null | undefined): string | null {
  if (!mime) return null;
  const normalized = mime.split(";")[0].trim().toLowerCase();
  return SAFE_UPLOAD_MIME_EXT[normalized] ?? null;
}

/**
 * Obscura-style stealth headers: a complete, self-consistent Chrome 124
 * header set (sec-ch-ua, sec-fetch-* etc.) so plain `fetch()` looks like a
 * real browser navigation instead of a bare bot request. Anti-bot layers
 * (Cloudflare & friends) reject incomplete header sets long before they
 * check the User-Agent string itself.
 * A fresh object is returned each call so callers can safely extend it.
 */
export function stealthBrowserHeaders(referer?: string): Record<string, string> {
  const h: Record<string, string> = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
    "sec-ch-ua": '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"Windows"',
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": referer ? "same-origin" : "none",
    "Sec-Fetch-User": "?1",
    "Upgrade-Insecure-Requests": "1",
  };
  if (referer) h.Referer = referer;
  return h;
}
