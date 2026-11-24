import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  // Hide the "Next.js (stale)" dev badge - it sat over the sidebar collapse
  // button in the bottom-left corner and intercepted clicks.
  devIndicators: false,
};

export default nextConfig;
