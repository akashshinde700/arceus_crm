import { test, expect } from "playwright/test";

/**
 * End-to-end CRM business workflows.
 * 1. Follow-up lifecycle: create -> listed -> complete -> completed bucket -> cleanup
 * 2. Deal lifecycle: create -> visible on Kanban -> Mark Won -> cleanup
 * 3. Contact 360 view: open a lead drawer, verify call/email actions + timeline
 * 4. Command palette (Ctrl+K) search across leads
 * 5. Duplicate-submission guard: double-tap on save fires exactly ONE request
 * 6. Offline save shows an honest error (never a fake success state)
 *
 * All created records are cleaned up at the end.
 */

const FU_TITLE = `PW follow-up ${Date.now()}`;
const DEAL_TITLE = `PW deal ${Date.now()}`;

test.describe("Follow-up lifecycle", () => {
  test("create a follow-up, complete it, then delete it", async ({ page }) => {
    await page.goto("/?view=followups");
    await expect(page.getByRole("heading", { level: 2, name: "Follow-ups" })).toBeVisible();

    // -- create (scheduled for tomorrow so it lands in Upcoming)
    await page.getByRole("button", { name: "New Follow-up" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.locator("#fu-title").fill(FU_TITLE);
    await dialog.locator("#fu-description").fill("Playwright e2e workflow test");
    const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
    const pad = (n: number) => String(n).padStart(2, "0");
    const local = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}T10:30`;
    await dialog.locator("#fu-due").fill(local);
    await dialog.getByRole("button", { name: "Create follow-up" }).click();
    await expect(page.getByText("Follow-up created", { exact: true })).toBeVisible();
    await expect(dialog).toBeHidden();

    // -- it appears in the upcoming bucket
    await page.getByRole("tab", { name: /Upcoming/ }).click();
    await expect(page.getByText(FU_TITLE, { exact: true }).first()).toBeVisible();

    // -- complete it via the round toggle (the row then leaves the Upcoming bucket)
    await page
      .getByRole("button", { name: `Mark ${FU_TITLE} as completed` })
      .first()
      .click();

    // -- it moved to the Completed bucket and can be reopened from there
    await page.getByRole("tab", { name: /Completed/ }).click();
    const myCard = page.locator("div.rounded-xl.border").filter({ hasText: FU_TITLE }).first();
    await expect(myCard).toBeVisible();
    await expect(page.getByRole("button", { name: `Mark ${FU_TITLE} as pending` }).first()).toBeVisible();

    // -- cleanup: delete via the row's own actions menu
    await myCard.getByRole("button", { name: "Follow-up actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Delete follow-up?" });
    await confirm.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByText(FU_TITLE)).toHaveCount(0);
  });

  test("duplicate-submission guard: double-tap Create fires exactly one request", async ({ page }) => {
    await page.goto("/?view=followups");
    await expect(page.getByRole("heading", { level: 2, name: "Follow-ups" })).toBeVisible();

    let postCount = 0;
    await page.route("**/api/followups", async (route) => {
      if (route.request().method() === "POST") {
        postCount += 1;
        // slow the server down so the button stays in its busy state
        await new Promise((r) => setTimeout(r, 1200));
        const body = route.request().postDataJSON() as { title: string };
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({
            id: `pw-${Date.now()}`,
            title: body.title,
            type: "CALL",
            status: "PENDING",
            priority: "MEDIUM",
            dueDate: new Date(Date.now() + 86400000).toISOString(),
          }),
        });
        return;
      }
      await route.continue();
    });

    const DUP_TITLE = `PW dup-guard ${Date.now()}`;
    await page.getByRole("button", { name: "New Follow-up" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("#fu-title").fill(DUP_TITLE);
    const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
    const pad = (n: number) => String(n).padStart(2, "0");
    await dialog.locator("#fu-due").fill(`${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}T09:00`);

    const saveBtn = dialog.getByRole("button", { name: "Create follow-up" });
    // first tap enters the busy state (label flips to "Saving...")
    await saveBtn.click();
    const busy = dialog.getByRole("button", { name: "Saving..." });
    await expect(busy).toBeVisible();
    // double-tap simulation: two more physical taps on the now-disabled button.
    // Disabled buttons swallow clicks at the browser level - no event may fire.
    await busy.evaluate((el) => {
      (el as HTMLElement).click();
      (el as HTMLElement).click();
    });
    await expect(page.getByText("Follow-up created", { exact: true })).toBeVisible({ timeout: 10000 });

    expect(postCount, "only ONE POST may leave the browser").toBe(1);
    await page.unroute("**/api/followups");

    // cleanup via API (the record exists only in the browser-mocked world:
    // route.fulfill never reached the server, so nothing to delete)
  });
});

test.describe("Deal lifecycle", () => {
  test("create a deal, see it on the Kanban, mark it Won, then delete it", async ({ page }) => {
    await page.goto("/?view=pipeline");
    await expect(page.getByRole("heading", { level: 1, name: "Pipeline" })).toBeVisible();

    // -- create
    await page.getByRole("button", { name: "New Deal" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.locator("#deal-title").fill(DEAL_TITLE);
    await dialog.locator("#deal-value").fill("250000");
    await dialog.getByRole("button", { name: "Create deal" }).click();
    await expect(page.getByText("Deal created", { exact: true })).toBeVisible();
    await expect(dialog).toBeHidden();

    // -- visible in the New Enquiry column
    const card = page.locator(".kanban-card", { hasText: DEAL_TITLE }).first();
    await expect(card).toBeVisible();

    // -- move to Won via the card menu (exact:true - the draggable Kanban card
    // itself also exposes role=button and its name contains the trigger label)
    await page.getByRole("button", { name: `Actions for deal ${DEAL_TITLE}`, exact: true }).click();
    await page.getByRole("menuitem", { name: "Mark Won" }).click();
    await expect(page.getByText("Deal moved to Won", { exact: true })).toBeVisible();
    // the card re-renders with the WON ring; it still exists
    await expect(page.locator(".kanban-card", { hasText: DEAL_TITLE }).first()).toBeVisible();

    // -- cleanup: delete via menu
    await page.getByRole("button", { name: `Actions for deal ${DEAL_TITLE}`, exact: true }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Delete deal?" });
    await confirm.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.locator(".kanban-card", { hasText: DEAL_TITLE })).toHaveCount(0);
  });
});

test.describe("Contact 360 view", () => {
  test("lead drawer opens with call/email actions and timeline sections", async ({ page }) => {
    await page.goto("/?view=leads");
    await page.waitForLoadState("networkidle").catch(() => {});

    // open the first lead row (desktop table row or mobile card - either is fine)
    const firstRow = page.locator('table tbody tr, [data-lead-card]').first();
    await firstRow.click();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();

    // one-tap actions exist
    await expect(drawer.getByRole("button", { name: /Email/i })).toBeVisible();
    await expect(drawer.getByRole("button", { name: /WhatsApp/i })).toBeVisible();
    await expect(drawer.getByRole("button", { name: /Log call/i })).toBeVisible();

    // 360 sections (heading role: lead notes may also contain the word "Details")
    await expect(drawer.getByRole("heading", { name: "Details" })).toBeVisible();
    await expect(drawer.getByText(/Follow-ups/)).toBeVisible();

    // close via Escape
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
  });
});

test.describe("Command palette", () => {
  test("Ctrl+K opens, searches leads, and jumps to a view", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog");
    await expect(palette).toBeVisible();
    // jump to a view from the Go to group
    await palette.getByPlaceholder("Search leads, companies, deals or jump to a view...").fill("pipeline");
    await palette.getByRole("option", { name: "Pipeline" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Pipeline" })).toBeVisible();
  });
});

test.describe("Honest offline saves", () => {
  test("saving while offline shows an error, never a fake success", async ({ page }) => {
    await page.goto("/?view=followups");
    // IMPORTANT: wait for the lazy view chunk to finish loading BEFORE going
    // offline, otherwise the dynamic import itself fails with ChunkLoadError.
    const newBtn = page.getByRole("button", { name: "New Follow-up" });
    await expect(newBtn).toBeVisible();

    await page.context().setOffline(true);
    // synchronize: wait until the app itself notices the connection is gone
    await expect(page.getByText("Offline - changes will not save until you reconnect")).toBeVisible();
    await newBtn.click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("#fu-title").fill("PW offline test");
    const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
    const pad = (n: number) => String(n).padStart(2, "0");
    await dialog.locator("#fu-due").fill(`${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}T09:00`);
    await dialog.getByRole("button", { name: "Create follow-up" }).click();

    // failure toast, NOT "Follow-up created"
    await expect(page.getByText("Failed to save follow-up", { exact: true })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText("Follow-up created", { exact: true })).toHaveCount(0);
    await page.context().setOffline(false);
  });
});

test.describe("Security & test endpoints", () => {
  test("GET /api/settings masks secrets and reports configuredSecrets", async ({ request }) => {
    const res = await request.get("/api/settings");
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body.smtpPass).toBe("");
    expect(body.evolutionApiKey).toBe("");
    expect(body.glmApiKey).toBe("");
    expect(body.configuredSecrets).toBeTruthy();
    expect(typeof body.configuredSecrets.smtpPass).toBe("boolean");
  });

  test("POST /api/emails blocks local filesystem attachment traversal", async ({ request }) => {
    const res = await request.post("/api/emails", {
      data: {
        toEmail: "buyer@example.com",
        subject: "Test",
        body: "Hello",
        attachments: [{ url: "/etc/passwd", filename: "passwd" }],
      },
    });
    expect(res.status()).toBe(400);
  });

  test("POST /api/auto-replies/test evaluates rules cleanly", async ({ request }) => {
    const res = await request.post("/api/auto-replies/test", {
      data: { body: "What is the price?", channel: "WHATSAPP" },
    });
    expect(res.ok()).toBeTruthy();
    const data = await res.json();
    expect(typeof data.matched).toBe("boolean");
  });

  test("POST /api/emails/test and /api/ai/test exist and validate inputs", async ({ request }) => {
    const emailRes = await request.post("/api/emails/test", { data: {} });
    expect([200, 400, 502]).toContain(emailRes.status());

    const aiRes = await request.post("/api/ai/test");
    expect([200, 502]).toContain(aiRes.status());
    const aiBody = await aiRes.json();
    expect(typeof aiBody.ok).toBe("boolean");
  });
});


test.describe("Leads pagination & lead types", () => {
  const RANK: Record<string, number> = { HOT: 0, WARM: 1, COLD: 2, CUSTOMER: 3, DEAD: 4 };
  type Row = { id: string; status: string; score: number; doNotContact: boolean };
  const temp = (c: Row) =>
    c.doNotContact || c.status === "LOST"
      ? "DEAD"
      : c.status === "CUSTOMER"
        ? "CUSTOMER"
        : c.status === "QUALIFIED" || c.score >= 70
          ? "HOT"
          : c.status === "CONTACTED"
            ? "WARM"
            : "COLD";

  test("sort=temp pages are disjoint, ordered Hot -> Not interested, and add up to the total", async ({ request }) => {
    const summary = await (await request.get("/api/contacts?summary=1")).json();
    const sumTemps = Object.values(summary.byTemp as Record<string, number>).reduce((a, b) => a + b, 0);
    expect(sumTemps).toBe(summary.total); // every lead is in exactly one type
    const sumOwners = Object.values(summary.byOwner as Record<string, number>).reduce((x, y) => x + y, 0);
    expect(sumOwners).toBe(summary.total); // every lead counted once per person (incl. unassigned)

    const size = 3;
    const seen: Row[] = [];
    for (let offset = 0; offset < summary.total; offset += size) {
      const rows: Row[] = await (await request.get(`/api/contacts?sort=temp&offset=${offset}&limit=${size}`)).json();
      expect(rows.length).toBe(Math.min(size, summary.total - offset));
      seen.push(...rows);
    }
    expect(new Set(seen.map((r) => r.id)).size).toBe(summary.total); // no duplicates, nothing missing
    for (let i = 1; i < seen.length; i++) {
      expect(RANK[temp(seen[i])]).toBeGreaterThanOrEqual(RANK[temp(seen[i - 1])]);
    }
  });

  test("leads view shows the pager and lead-type chips", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Leads", exact: true }).click();
    await expect(page.getByRole("navigation", { name: "Leads pages" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Filter by lead type" })).toBeVisible();
    await expect(page.getByLabel("Sort leads")).toBeVisible();
    await expect(page.getByRole("group", { name: "Leads per person" })).toBeVisible();
    await expect(page.getByLabel("Filter by owner")).toContainText(/\(\d[\d,]*\)/);
  });
});

test.describe("Inbox: WhatsApp any number", () => {
  test("API opens a chat for a number that is not a lead, reuses it, and rejects bad numbers", async ({ request }) => {
    const local = `9${String(Date.now()).slice(-9)}`; // unique 10-digit Indian mobile
    const first = await request.post("/api/conversations", { data: { phone: local, channel: "WHATSAPP" } });
    expect(first.status()).toBe(201);
    const conv = await first.json();
    expect(conv.identifier).toBe(`91${local}`); // same format inbound replies use
    expect(conv.contact).toBeNull();

    const again = await request.post("/api/conversations", { data: { phone: `+91 ${local}`, channel: "WHATSAPP" } });
    expect(again.status()).toBe(200);
    expect((await again.json()).id).toBe(conv.id);

    const bad = await request.post("/api/conversations", { data: { phone: "12345", channel: "WHATSAPP" } });
    expect(bad.status()).toBe(400);

    // tidy up: archive the test thread
    await request.patch(`/api/conversations/${conv.id}`, { data: { status: "ARCHIVED" } });
  });

  test("New chat dialog has an 'Any number' tab that opens the thread", async ({ page, request }) => {
    const local = `8${String(Date.now()).slice(-9)}`;
    await page.goto("/?view=inbox");
    await page.getByRole("button", { name: "New chat" }).click();
    await page.getByRole("tab", { name: "Any number" }).click();
    await page.getByLabel("WhatsApp number").fill(local);
    await page.getByRole("button", { name: "Start chat" }).click();
    await expect(page.getByText(`91${local}`).first()).toBeVisible();

    const list = await (await request.get(`/api/conversations?q=91${local}`)).json();
    for (const c of list.conversations) await request.patch(`/api/conversations/${c.id}`, { data: { status: "ARCHIVED" } });
  });
});
