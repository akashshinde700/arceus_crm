import { defineConfig } from "playwright/test";

/**
 * Playwright E2E config for PulseCRM (Arceus India).
 * Runs against the dev server on port 3000.
 * - `reuseExistingServer` keeps the already-running `bun run dev` instance.
 * - Single worker: the suite shares one dev database, so tests run serially.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: "./tests/e2e/.artifacts",
  timeout: 60_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  retries: 1,
  reporter: [["list"], ["html", { open: "never", outputFolder: "./tests/e2e/.report" }]],
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    viewport: { width: 1440, height: 900 },
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    // Every test starts signed-out of the guide: the shell opens the
    // first-visit "How to use" dialog whenever the flag is missing, and its
    // overlay aria-hides the whole app (nav buttons become unfindable). A
    // storage state gives each fresh context the flag from the start.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: "http://localhost:3000",
          localStorage: [{ name: "arceus.guide.seen", value: "1" }],
        },
      ],
    },
  },
  webServer: {
    command: "bun run dev",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 120_000,
    // E2E runs in single-workspace demo mode: the local .env may carry a
    // CRM_API_SECRET (set by deploy.py for production), which would gate
    // every page behind /login and break the open-mode test suite. An
    // empty-but-defined value overrides the .env one (@next/env never
    // overwrites existing process.env keys) -> middleware stays open.
    env: {
      CRM_API_SECRET: "",
      WHATSAPP_WEBHOOK_SECRET: "",
      EMAIL_WEBHOOK_SECRET: "",
    },
  },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium" },
    },
  ],
});
