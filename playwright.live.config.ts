import { defineConfig } from "playwright/test";

/**
 * Playwright LIVE config - runs the WhatsApp walkthrough against the
 * production site (https://www.arceuscrm.in) and records a narrated video.
 *
 * Usage:
 *   LIVE_EMAIL=... LIVE_PASSWORD=... npx playwright test -c playwright.live.config.ts
 *
 * Never runs against the dev webServer - always the real deployed site.
 */
const BASE_URL = process.env.LIVE_BASE_URL || "https://www.arceuscrm.in";

export default defineConfig({
  testDir: "./tests/e2e-live",
  outputDir: "./tests/e2e-live/.artifacts",
  timeout: 240_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "off",
    screenshot: "off",
    viewport: { width: 1440, height: 900 },
    actionTimeout: 20_000,
    navigationTimeout: 45_000,
    video: {
      mode: "on",
      size: { width: 1440, height: 900 },
    },
    launchOptions: { slowMo: 250 },
  },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium" },
    },
  ],
});
