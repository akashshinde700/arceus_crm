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
    // header button (an empty list adds a second one)
    await page.getByRole("button", { name: "New Follow-up" }).first().click();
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
    // hold the mocked response open until the test releases it, so the
    // busy state can never race the observer
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    await page.route("**/api/followups", async (route) => {
      if (route.request().method() === "POST") {
        postCount += 1;
        await gate;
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
    const dialog = page.getByRole("dialog");
    const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
    const pad = (n: number) => String(n).padStart(2, "0");
    const dueLocal = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}T09:00`;

    // In dev (Turbopack), lazy chunk compiles can remount the shell mid-test
    // and silently eat a click. Retry the whole open->fill->fire sequence as
    // one unit; dead attempts fire nothing, so postCount still ends at 1.
    await expect(async () => {
      if (!(await dialog.isVisible().catch(() => false))) {
        // header button (an empty list adds a second one)
        await page.getByRole("button", { name: "New Follow-up" }).first().click();
      }
      await dialog.locator("#fu-title").fill(DUP_TITLE);
      await dialog.locator("#fu-due").fill(dueLocal);
      await dialog.getByRole("button", { name: "Create follow-up" }).dispatchEvent("click");
      await expect(dialog.getByRole("button", { name: "Saving..." })).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 25_000, intervals: [500, 1000, 2000] });
    const busy = dialog.getByRole("button", { name: "Saving..." });
    await expect(busy).toBeVisible();
    // double-tap simulation: two more physical taps on the now-disabled button.
    // Disabled buttons swallow clicks at the browser level - no event may fire.
    await busy.evaluate((el) => {
      (el as HTMLElement).click();
      (el as HTMLElement).click();
    });
    // the double-tap must not have fired a second request
    expect(postCount, "only ONE POST may leave the browser").toBe(1);
    // let the server respond - the success path runs exactly once
    release();
    await expect(page.getByText("Follow-up created", { exact: true })).toBeVisible({ timeout: 10000 });
    expect(postCount, "still exactly one POST after the response").toBe(1);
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
    const newBtn = page.getByRole("button", { name: "New Follow-up" }).first();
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
    // /api/ai/test walks the provider chain (up to 60s when free tiers are busy)
    test.setTimeout(120_000);
    const emailRes = await request.post("/api/emails/test", { data: {} });
    expect([200, 400, 502]).toContain(emailRes.status());

    const aiRes = await request.post("/api/ai/test", { timeout: 75_000 });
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

test.describe("Follow-ups from leads", () => {
  type Lead = { id: string; name: string; phone?: string | null; status: string; score: number; doNotContact: boolean };
  type Fu = { id: string; title: string; contactId: string | null; assignedToId: string | null; type: string; priority: string };
  const isDead = (c: Lead) => c.doNotContact || c.status === "LOST";

  test("bulk API schedules one per lead, skips Not interested, and validates input", async ({ request }) => {
    const pool: Lead[] = await (await request.get("/api/contacts?limit=60&sort=temp")).json();
    const live = pool.filter((c) => !isDead(c)).slice(0, 2);
    test.skip(live.length < 2, "needs at least two active leads in the dev database");
    const dead: Lead | undefined = ((await (await request.get("/api/contacts?limit=1&temp=DEAD")).json()) as Lead[])[0];

    const stamp = `PW bulk ${Date.now()}`;
    const due = new Date(Date.now() + 2 * 86_400_000);
    const res = await request.post("/api/followups/bulk", {
      data: {
        contactIds: [...live.map((l) => l.id), ...(dead ? [dead.id] : []), "no-such-lead"],
        title: `${stamp} {name}`,
        type: "WHATSAPP",
        dueDate: due.toISOString(),
        priority: "HIGH",
      },
    });
    expect(res.status()).toBe(201);
    const body = await res.json();
    expect(body.created).toBe(2);
    expect(body.skipped.notInterested).toBe(dead ? 1 : 0);
    expect(body.skipped.notFound).toBe(1);

    for (const lead of live) {
      const list: Fu[] = await (await request.get(`/api/followups?contactId=${lead.id}`)).json();
      const mine = list.filter((f) => f.title.startsWith(stamp));
      expect(mine).toHaveLength(1);
      expect(mine[0].title).toBe(`${stamp} ${lead.name}`); // {name} filled per lead
      expect(mine[0].type).toBe("WHATSAPP");
      expect(mine[0].priority).toBe("HIGH");
      for (const f of mine) await request.delete(`/api/followups/${f.id}`); // tidy up test records
    }
    if (dead) {
      const list: Fu[] = await (await request.get(`/api/followups?contactId=${dead.id}`)).json();
      expect(list.filter((f) => f.title.startsWith(stamp))).toHaveLength(0);
    }

    const bad = async (data: Record<string, unknown>) => (await request.post("/api/followups/bulk", { data })).status();
    expect(await bad({ contactIds: [], title: "x", dueDate: due.toISOString() })).toBe(400);
    expect(await bad({ contactIds: [live[0].id], title: " ", dueDate: due.toISOString() })).toBe(400);
    expect(await bad({ contactIds: [live[0].id], title: "x", dueDate: "not a date" })).toBe(400);
    const tooMany = Array.from({ length: 501 }, (_, i) => `id-${i}`);
    expect(await bad({ contactIds: tooMany, title: "x", dueDate: due.toISOString() })).toBe(400);
  });

  test("Leads row menu -> Schedule follow-up -> shows up in Follow-ups", async ({ page, request }) => {
    const title = `PW quick ${Date.now()}`;
    // the created follow-up belongs to the lead's owner; in the default "mine"
    // scope (open mode -> first member) it may be hidden, so look at everyone's list
    await page.addInitScript(() => { try { window.localStorage.setItem("arceus.followups.scope", "everyone"); } catch {} });
    await page.goto("/");
    await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Leads", exact: true }).click();
    await expect(page.getByRole("navigation", { name: "Leads pages" })).toBeVisible();
    // Hot leads are listed first, so the first row is never a Not-interested lead
    await page.getByRole("button", { name: /^Lead actions for / }).first().click();
    await page.getByRole("menuitem", { name: "Schedule follow-up" }).click();

    const dialog = page.getByRole("dialog", { name: "Schedule follow-up" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Title")).toHaveValue(/^Call /);
    await dialog.getByRole("button", { name: "Meeting" }).click();
    await expect(dialog.getByLabel("Title")).toHaveValue(/^Meeting with /); // title follows the type until edited
    await dialog.getByLabel("Title").fill(title);
    await dialog.getByRole("button", { name: "Tomorrow 10 AM" }).click();
    await dialog.getByRole("button", { name: "Schedule", exact: true }).click();
    await expect(page.getByText("Follow-up scheduled", { exact: true })).toBeVisible();
    await expect(dialog).toBeHidden();

    await page.goto("/?view=followups");
    await page.getByRole("tab", { name: /Upcoming/ }).click();
    await expect(page.getByText(title, { exact: true }).first()).toBeVisible();

    const upcoming: Fu[] = await (await request.get("/api/followups?bucket=upcoming")).json();
    for (const f of upcoming.filter((x) => x.title === title)) await request.delete(`/api/followups/${f.id}`);
  });

  test("New Follow-up finds any lead by search, not only the newest", async ({ page, request }) => {
    const summary = await (await request.get("/api/contacts?summary=1")).json();
    test.skip(summary.total < 1, "needs a lead in the dev database");
    // the very last lead in the list - never among the first results
    const [far]: Lead[] = await (await request.get(`/api/contacts?sort=updated&offset=${summary.total - 1}&limit=1`)).json();
    const title = `PW picker ${Date.now()}`;

    await page.goto("/?view=followups");
    await page.getByRole("button", { name: "New Follow-up" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("#fu-title").fill(title);
    const searched = page.waitForResponse((r) => r.url().includes("/api/contacts?") && r.url().includes("search="));
    await dialog.getByLabel("Search leads").fill(far.name);
    await searched;
    await dialog.getByLabel("Select lead").click();
    await page.getByRole("option", { name: new RegExp(far.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().click();
    await dialog.getByRole("button", { name: "Create follow-up" }).click();
    await expect(page.getByText("Follow-up created", { exact: true })).toBeVisible();

    const list: Fu[] = await (await request.get(`/api/followups?contactId=${far.id}`)).json();
    const created = list.filter((f) => f.title === title);
    // the search may also match a lead with the same name/phone; the follow-up must be on a matching lead
    if (created.length === 0) {
      const all: (Fu & { contact?: { name: string } | null })[] = await (await request.get("/api/followups?bucket=upcoming")).json();
      const mine = all.filter((f) => f.title === title);
      expect(mine).toHaveLength(1);
      expect(mine[0].contact?.name).toBe(far.name);
      for (const f of mine) await request.delete(`/api/followups/${f.id}`);
    } else {
      expect(created).toHaveLength(1);
      for (const f of created) await request.delete(`/api/followups/${f.id}`);
    }
  });

  test("Follow-ups opens on a tab that has work in it", async ({ page }) => {
    // the counts come from the all-follow-ups request; wait for it
    const counted = page.waitForResponse((r) => /\/api\/followups\?tz=/.test(r.url()));
    await page.goto("/?view=followups");
    await expect(page.getByRole("heading", { level: 2, name: "Follow-ups" })).toBeVisible();
    await counted;
    const count = async (name: RegExp) => Number(((await page.getByRole("tab", { name }).textContent()) ?? "").replace(/\D/g, "") || 0);
    await expect(async () => {
      const [overdue, today, upcoming] = [await count(/^Overdue/), await count(/^Today/), await count(/^Upcoming/)];
      const selected = (await page.getByRole("tab", { selected: true }).textContent()) ?? "";
      if (overdue > 0) expect(selected).toMatch(/^Overdue/);
      else if (today > 0) expect(selected).toMatch(/^Today/);
      else if (upcoming > 0) expect(selected).toMatch(/^Upcoming/);
      // nothing pending at all -> the person's leads, to plan the next step
      else expect(selected).toMatch(/^(My leads|Leads)/);
    }).toPass({ timeout: 10_000 });
  });

  test("My leads tab: a lead with no follow-up -> schedule from the row -> it moves to 'All' with its next step", async ({ page, request }) => {
    // open dev mode signs in as the first team member; "Mine" = their leads
    const team = (await (await request.get("/api/team")).json()) as { id: string }[];
    test.skip(team.length < 1, "needs a team member in the dev database");
    const name = `PW my lead ${Date.now()}`;
    const lead = (await (
      await request.post("/api/contacts", {
        data: { name, phone: "+91 90000 54321", status: "NEW", score: 40, source: "MANUAL", assignedToId: team[0].id },
      })
    ).json()) as Lead;
    expect(lead.id).toBeTruthy();
    try {
      await page.addInitScript(() => {
        try {
          window.localStorage.setItem("arceus.followups.scope", "mine");
        } catch {}
      });
      await page.goto("/?view=followups");
      await expect(page.getByRole("heading", { level: 2, name: "Follow-ups" })).toBeVisible();
      await page.getByRole("tab", { name: /My leads|Leads/ }).click();

      // "Needs follow-up" is the default list; find the new lead in it
      const which = page.getByRole("group", { name: "Which leads to show" });
      await expect(which.getByRole("button", { name: /^Needs follow-up/ })).toHaveAttribute("aria-pressed", "true");
      await page.getByLabel("Find a lead").fill(name);
      const schedule = page.getByRole("button", { name: `Schedule follow-up for ${name}` });
      await expect(schedule).toBeVisible();
      const row = page.locator("div.rounded-xl.border").filter({ has: schedule });
      await expect(row.getByText("No follow-up planned")).toBeVisible();
      await expect(row.getByRole("link", { name: `Call ${name}` })).toHaveAttribute("href", "tel:+919000054321");
      await expect(row.getByRole("link", { name: `WhatsApp ${name}` })).toHaveAttribute("href", "https://wa.me/919000054321");

      // plan the next step right from the row
      await schedule.click();
      const dialog = page.getByRole("dialog", { name: "Schedule follow-up" });
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Tomorrow 10 AM" }).click();
      await dialog.getByRole("button", { name: "Schedule", exact: true }).click();
      await expect(page.getByText("Follow-up scheduled", { exact: true })).toBeVisible();
      await expect(dialog).toBeHidden();

      // planned -> it leaves "Needs follow-up" ...
      await expect(schedule).toHaveCount(0);
      // ... and "All" shows it with its next step
      await which.getByRole("button", { name: /^All/ }).click();
      await expect(schedule).toBeVisible();
      await expect(row.getByText(/Next: Call - Tomorrow/)).toBeVisible();
      await expect(row.getByText("No follow-up planned")).toHaveCount(0);

      // the follow-up is on this lead and belongs to its owner
      const fus: Fu[] = await (await request.get(`/api/followups?contactId=${lead.id}`)).json();
      expect(fus).toHaveLength(1);
      expect(fus[0].assignedToId).toBe(team[0].id);
      expect(fus[0].type).toBe("CALL");
    } finally {
      const fus: Fu[] = await (await request.get(`/api/followups?contactId=${lead.id}`)).json();
      for (const f of fus) await request.delete(`/api/followups/${f.id}`); // tidy up test records
      await request.delete(`/api/contacts/${lead.id}`);
    }
  });
});
