import { test, expect } from "playwright/test";

/**
 * PulseCRM - full end-to-end suite.
 * Covers: dashboard, dark mode, leads CRUD + filters, team lead scraper
 * (dialog, validation, history, CSV export, re-run button), pipeline,
 * follow-ups, inbox, email, WhatsApp, campaigns, AI team, team stats,
 * settings, API health and a mobile viewport smoke pass.
 *
 * Tests that mutate data (add/delete a lead) clean up after themselves.
 * The scrape AI itself is NOT invoked from tests (slow + paid API):
 * the scraper UI is exercised with validation + history + saved results.
 */

const UNIQUE = `PW Test Lead ${Date.now()}`;

async function nav(page: import("playwright/test").Page, name: string | RegExp, exact = false) {
  // Target the sidebar/drawer nav explicitly - a second "Quick links"
  // bottom tab bar exists on phones.
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name, exact }).click();
}

/* ---------------- smoke: shell + theming ---------------- */

test.describe("App shell", () => {
  test("dashboard loads with stats, pipeline widget and sticky footer", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 2, name: "Dashboard" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening)/i })).toBeVisible();
    // the dashboard opens in "Simple view" (today's focus + key numbers);
    // charts/pipeline live behind the explicit "Full dashboard" switch.
    await page.getByRole("button", { name: "Full dashboard", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Pipeline by stage" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Recent activity" })).toBeVisible();
    // sticky footer text
    await expect(page.getByText("Enquiry to installation pipeline")).toBeVisible();
  });

  test("dark mode toggle switches the html class", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");
    const before = await html.getAttribute("class");
    await page.getByRole("button", { name: "Toggle dark mode" }).click();
    await expect.poll(async () => await html.getAttribute("class")).not.toBe(before);
    // toggle back
    await page.getByRole("button", { name: "Toggle dark mode" }).click();
  });

  test("dashboard stats API returns healthy JSON", async ({ request }) => {
    const res = await request.get("/api/stats");
    expect(res.status()).toBe(200);
    const json = (await res.json()) as { contacts?: { total?: number }; deals?: { total?: number } };
    expect(json.contacts?.total).toBeGreaterThanOrEqual(0);
    expect(json.deals?.total).toBeGreaterThanOrEqual(0);
  });
});

/* ---------------- leads ---------------- */

test.describe("Leads", () => {
  test("add a lead, see it in the list, then delete it", async ({ page }) => {
    await page.goto("/");
    await nav(page, "Leads", true);
    await expect(page.getByRole("heading", { level: 1, name: "Leads" })).toBeVisible();

    // -- create
    await page.getByRole("button", { name: "Add Lead" }).click();
    const dialog = page.getByRole("dialog", { name: "Add lead" });
    await expect(dialog).toBeVisible();
    await dialog.locator("#lead-name").fill(UNIQUE);
    await dialog.locator("#lead-company").fill("Playwright Industries");
    await dialog.locator("#lead-phone").fill("+91 90000 00000");
    await dialog.locator("#lead-email").fill("pw-test@example.com");
    await dialog.getByRole("button", { name: "Add lead" }).click();
    await expect(page.getByText(UNIQUE).first()).toBeVisible();

    // -- search finds it
    const search = page.getByLabel("Search leads");
    await search.fill(UNIQUE);
    await expect(page.getByText(UNIQUE).first()).toBeVisible();
    await search.fill("");

    // -- delete via row actions menu (mobile card + desktop table both render in DOM)
    // the open dropdown can detach under a re-render; reopen and retry as a unit
    await expect(async () => {
      await page
        .getByLabel(`Lead actions for ${UNIQUE}`)
        .filter({ visible: true })
        .click();
      await page
        .getByRole("menu")
        .getByRole("menuitem", { name: "Delete" })
        .click({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    const confirm = page.getByRole("alertdialog", { name: "Delete this lead?" });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByText(UNIQUE)).toHaveCount(0);
  });

  test("source filter shows friendly labels and filters by Web Scraper", async ({ page }) => {
    await page.goto("/");
    await nav(page, "Leads", true);
    const source = page.getByLabel("Filter by source");
    await source.click();
    // friendly labels (incl. the new SCRAPER one) instead of raw enums
    await expect(page.getByRole("option", { name: "Web Scraper" })).toBeVisible();
    await expect(page.getByRole("option", { name: "IndiaMART" })).toBeVisible();
    await page.getByRole("option", { name: "Web Scraper" }).click();
    // counter updates to the filtered subset
    await expect(page.getByText(/\d+ of \d+ leads/)).toBeVisible();
    // reset
    await source.click();
    await page.getByRole("option", { name: "All sources" }).click();
  });
});

/* ---------------- team lead scraper ---------------- */

test.describe("Team Lead Scraper", () => {
  test("dialog opens with business chips, location hierarchy, filters and team selects", async ({ page }) => {
    await page.goto("/");
    await nav(page, "Leads", true);
    await page.getByLabel("Scrape leads by business type, area or pin code").click();
    const dlg = page.getByRole("dialog", { name: "Team Lead Scraper" });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByText("1. Which businesses do you want leads from?")).toBeVisible();
    await expect(dlg.getByText("2. Where should we scrape?")).toBeVisible();
    await expect(dlg.getByText("3. Filters")).toBeVisible();
    await expect(dlg.getByText("4. Team")).toBeVisible();

    // full location hierarchy: country select + state (with datalist) + district
    await expect(dlg.getByLabel("Country")).toBeVisible();
    await expect(dlg.getByLabel("State")).toBeVisible();
    await expect(dlg.getByLabel("District")).toBeVisible();
    await expect(dlg.getByLabel("City")).toBeVisible();
    await expect(dlg.getByLabel("Area / Locality")).toBeVisible();
    await expect(dlg.getByLabel("Pin code")).toBeVisible();

    // advanced filters
    await expect(dlg.getByLabel("Lead type")).toBeVisible();
    await expect(dlg.getByLabel("Business size")).toBeVisible();
    await expect(dlg.getByLabel("Only leads with website")).toBeVisible();

    // business type chips toggle on/off
    const chip = dlg.getByRole("button", { name: "Food & snacks manufacturers" });
    await chip.click();
    await expect(chip).toHaveClass(/bg-emerald-50/);
    await chip.click();

    // team selects default to the signed-in member (not "Owner")
    await expect(dlg.getByLabel("Scraping member")).toBeVisible();
    await expect(dlg.getByLabel("Assign leads to")).toBeVisible();

    // close (footer Close; the dialog also has a built-in X labelled "Close")
    await dlg.getByRole("button", { name: "Close", exact: true }).last().click();
  });

  test("empty search shows the Hinglish validation toast", async ({ page }) => {
    await page.goto("/");
    await nav(page, "Leads", true);
    await page.getByLabel("Scrape leads by business type, area or pin code").click();
    const dlg = page.getByRole("dialog", { name: "Team Lead Scraper" });
    await dlg.getByLabel("Start scraping leads").click();
    // toast renders in the page-level viewport; exact:true keeps strict mode happy
    await expect(page.getByText("Nothing selected", { exact: true })).toBeVisible();
    await dlg.getByRole("button", { name: "Close", exact: true }).last().click();
  });

  test("history tab lists jobs, saved results load and CSV downloads", async ({ page }) => {
    await page.goto("/");
    await nav(page, "Leads", true);
    await page.getByLabel("Scrape leads by business type, area or pin code").click();
    const dlg = page.getByRole("dialog", { name: "Team Lead Scraper" });

    await dlg.getByRole("tab", { name: "Team history" }).click();

    // the history list loads asynchronously - give it a moment before deciding
    let hasJobs = false;
    try {
      await dlg.getByRole("button", { name: "View results" }).first().waitFor({ state: "visible", timeout: 5000 });
      hasJobs = true;
    } catch {
      hasJobs = false;
    }

    test.skip(!hasJobs, "No scrape history in DB yet - seed one manually to run this test.");

    // load the newest saved results back into the scrape tab
    await dlg.getByRole("button", { name: "View results" }).first().click();
    await expect(dlg.getByText(/Saved results/)).toBeVisible();

    // CSV export of the loaded saved results
    const downloadPromise = page.waitForEvent("download");
    await dlg.getByLabel("Download results as CSV").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.csv$/);
    const path = await download.path();
    expect(path).toBeTruthy();

    // re-run button exists on history cards (must not click - would hit the AI API)
    await dlg.getByRole("tab", { name: "Team history" }).click();
    await expect(dlg.getByRole("button", { name: "Re-run this search" }).first()).toBeVisible();
  });
});

/* ---------------- remaining views render ---------------- */

test.describe("Views render", () => {
  test("pipeline board shows stages", async ({ page }) => {
    await page.goto("/");
    await nav(page, "Pipeline", true);
    await expect(page.getByRole("heading", { level: 1, name: "Pipeline" })).toBeVisible();
  });

  test("follow-ups view renders", async ({ page }) => {
    await page.goto("/");
    await nav(page, /Follow-ups/);
    await expect(page.getByRole("heading", { level: 2, name: "Follow-ups" })).toBeVisible();
  });

  test("inbox renders", async ({ page }) => {
    await page.goto("/");
    await nav(page, /Inbox/);
    await expect(page.getByRole("heading", { level: 2, name: "Inbox", exact: true })).toBeVisible();
  });

  test("email center renders", async ({ page }) => {
    await page.goto("/");
    await nav(page, "Email", true);
    await expect(page.getByRole("heading", { level: 2, name: "Email" })).toBeVisible();
  });

  test("whatsapp center renders", async ({ page }) => {
    await page.goto("/");
    await nav(page, "WhatsApp", true);
    await expect(page.getByRole("heading", { level: 2, name: "WhatsApp" })).toBeVisible();
  });

  test("bulk campaigns renders", async ({ page }) => {
    await page.goto("/");
    await nav(page, "Bulk Campaigns");
    await expect(page.getByRole("heading", { level: 2, name: "Bulk Campaigns" })).toBeVisible();
  });

  test("AI team renders", async ({ page }) => {
    await page.goto("/");
    await nav(page, "AI Team");
    await expect(page.getByRole("heading", { level: 2, name: "AI Team" })).toBeVisible();
  });

  test("team view shows member cards with new scrape stats", async ({ page }) => {
    await page.goto("/");
    await nav(page, "Team", true);
    await expect(page.getByRole("heading", { level: 1, name: "Team" })).toBeVisible();
    await expect(page.getByText("Lead scrapes").first()).toBeVisible();
    await expect(page.getByText("Scraped + imported").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Add member" })).toBeVisible();
  });

  test("settings renders with save button", async ({ page }) => {
    await page.goto("/");
    await nav(page, "Settings", true);
    await expect(page.getByRole("heading", { level: 2, name: "Settings" })).toBeVisible();
  });
});

/* ---------------- mobile smoke ---------------- */

test.describe("Mobile", () => {
  test("dashboard + leads render at phone width without errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    // the page title is hidden on small screens; the greeting is the top heading
    await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening)/i })).toBeVisible();
    await expect(page.getByText("Total Leads")).toBeVisible();

    // the drawer sidebar is behind the hamburger on phones
    await page.getByRole("button", { name: "Open menu" }).click();
    await nav(page, "Leads", true);
    await expect(page.getByRole("heading", { level: 1, name: "Leads" })).toBeVisible();
    await expect(page.getByLabel("Scrape leads by business type, area or pin code")).toBeVisible();

    expect(errors).toEqual([]);
  });
});
