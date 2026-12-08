import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

/**
 * Baseline security headers for every response (app, uploads, PWA files).
 * CSP is production-only - dev needs eval/websocket for HMR and strict CSP here
 * would break the preview. 'unsafe-inline' for scripts/styles is required by
 * Next.js inline bootstrapping; inline event handlers/styles still work, but
 * injected <script src> from other origins is blocked.
 */
const baseSecurityHeaders: { key: string; value: string }[] = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const prodCsp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https: wss:",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const nextConfig: NextConfig = {
  output: "standalone",
  // File tracing copies every folder the server code builds a path into:
  // db/backups (nightly backup target) shipped the local machine's DB
  // snapshots, and route traces pulled in src/lib sources. Neither is runtime
  // code - the server creates db/backups itself and runs the compiled
  // .next/server. (lib/maintenance.ts also marks those paths turbopackIgnore;
  // this is the route-level backstop.)
  outputFileTracingExcludes: {
    "*": ["./db/**/*", "./src/**/*"],
  },
  reactStrictMode: false,
  // Hide the "Next.js (stale)" dev badge - it sat over the sidebar collapse
  // button in the bottom-left corner and intercepted clicks.
  devIndicators: false,
  experimental: {
    // The proxy (middleware) buffers request bodies and cuts them at 10MB by
    // default - a 10MB+ video upload then reached /api/upload truncated and
    // failed with 500. /api/upload allows 30MB; 35mb leaves room for the
    // multipart framing.
    proxyClientMaxBodySize: "35mb",
  },
  async headers() {
    const headers = [...baseSecurityHeaders];
    if (isProd) {
      headers.push({ key: "Content-Security-Policy", value: prodCsp });
      headers.push({ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" });
    }
    return [{ source: "/:path*", headers }];
  },
};

export default nextConfig;
