import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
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
};

export default nextConfig;
