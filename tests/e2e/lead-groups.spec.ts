import { expect, test } from "playwright/test";

/**
 * Lead types (Fresh AI ... Long term planning), groups of 400 and the
 * campaign each group got. Runs against the local dev database; no test here
 * sends a real message (local Settings carry no Evolution / SMTP).
 */

type Summary = { total: number; byCategory: Record<string, number>; byOwner: Record<string, number> };
type Group = { no: number; leads: number; ready: number; room: number; campaignCount: number; campaigns: { id: string }[] };
type Groups = { scope: string; groupSize: number; totals: { leads: number; ready: number; groups: number }; next: number | null; groups: Group[] };

test.describe("Lead groups of 400", () => {
  test("every lead sits in one group; counts agree with the leads API", async ({ request }) => {
    // GET runs the upkeep first (types + groups for new leads)
    const res = await request.get("/api/lead-groups?scope=ALL&channel=WHATSAPP");
    expect(res.status()).toBe(200);
    const g: Groups = await res.json();
    expect(g.groupSize).toBe(400);

    const all: Summary = await (await request.get("/api/contacts?summary=1")).json();
    expect(g.totals.leads).toBe(all.total);
    for (const grp of g.groups) {
      expect(grp.leads).toBeLessThanOrEqual(400);
      expect(grp.ready).toBeLessThanOrEqual(grp.leads);
      expect(grp.room).toBe(400 - grp.leads);
    }
    if (g.groups.length) {
      const first = g.groups[0];
      const inGroup: Summary = await (await request.get(`/api/contacts?summary=1&group=${first.no}`)).json();
      expect(inGroup.total).toBe(first.leads);
    }

    const eligible: Summary = await (await request.get("/api/contacts?summary=1&eligible=WHATSAPP")).json();
    expect(g.totals.ready).toBe(eligible.total);

    // Campaigns page "Filter" mode narrows the ready counts the same way
    const st: Groups = await (await request.get("/api/lead-groups?scope=ALL&channel=WHATSAPP&status=NEW")).json();
    const stc: Summary = await (await request.get("/api/contacts?summary=1&eligible=WHATSAPP&status=NEW")).json();
    expect(st.totals.ready).toBe(stc.total);

    // one person's own groups hold exactly that person's leads
    const [ownerId, ownerCount] = Object.entries(all.byOwner).sort((a, b) => b[1] - a[1])[0] ?? [];
    if (ownerId) {
      const og: Groups = await (await request.get(`/api/lead-groups?scope=${ownerId}&channel=WHATSAPP`)).json();
      expect(og.totals.leads).toBe(ownerCount);
    }

    expect((await request.get("/api/lead-groups?scope=no-such-member")).status()).toBe(400);
  });

  test("lead-type summary counts every lead once and survives a type filter", async ({ request }) => {
    await request.get("/api/lead-groups?scope=ALL&channel=WHATSAPP"); // everyone typed
    const s: Summary = await (await request.get("/api/contacts?summary=1")).json();
    const sum = Object.values(s.byCategory).reduce((a, b) => a + b, 0);
    expect(sum).toBe(s.total);
    const f: Summary = await (await request.get("/api/contacts?summary=1&category=FOLLOW_UP")).json();
    expect(f.total).toBe(s.byCategory.FOLLOW_UP ?? 0);
    expect(f.byCategory).toEqual(s.byCategory); // chips keep their own counts
  });
});

test.describe("Lead types", () => {
  test("create, change, Lost blocks, back re-approaches, form status wins, bulk, filters", async ({ request }) => {
    const stamp = `PW type ${Date.now()}`;
    const created = await request.post("/api/contacts", {
      data: { name: stamp, phone: `7${String(Date.now()).slice(-9)}`, source: "MANUAL", category: "QUOTATION" },
    });
    expect(created.status()).toBe(201);
    const lead = await created.json();
    expect(lead.category).toBe("QUOTATION");
    const patch = (data: Record<string, unknown>) => request.patch(`/api/contacts/${lead.id}`, { data });

    try {
      // "Lost" = Not interested: messaging blocked
      let r = await (await patch({ category: "LOST" })).json();
      expect(r.status).toBe("LOST");
      expect(r.doNotContact).toBe(true);

      // another type on a Lost lead brings it back
      r = await (await patch({ category: "FOLLOW_UP" })).json();
      expect(r.status).toBe("CONTACTED");
      expect(r.doNotContact).toBe(false);
      expect(r.category).toBe("FOLLOW_UP");

      // the lead form sends status + type together: the status it shows wins
      r = await (await patch({ status: "LOST", category: "POTENTIAL" })).json();
      expect(r.status).toBe("LOST");
      expect(r.doNotContact).toBe(true);
      expect(r.category).toBe("POTENTIAL");

      expect((await patch({ category: "WARM" })).status()).toBe(400);

      // bulk set: the Lost lead is re-approached with the new type
      const bulk = await (await request.post("/api/contacts/bulk", { data: { ids: [lead.id], action: "category", value: "ORDER_PLACED" } })).json();
      expect(bulk.updated).toBe(1);
      const after = await (await request.get(`/api/contacts/${lead.id}`)).json();
      expect(after.category).toBe("ORDER_PLACED");
      expect(after.status).toBe("CONTACTED");
      expect(after.activities.map((a: { content: string }) => a.content).join("\n")).toContain("Lead type set to Order placed");

      const q = encodeURIComponent(stamp);
      const hit: { id: string }[] = await (await request.get(`/api/contacts?category=ORDER_PLACED&search=${q}`)).json();
      expect(hit.map((c) => c.id)).toContain(lead.id);
      const miss: { id: string }[] = await (await request.get(`/api/contacts?category=FRESH_AI,LONG_TERM&search=${q}`)).json();
      expect(miss.map((c) => c.id)).not.toContain(lead.id);

      // follow-ups filter by the type of their lead
      const fu = await (
        await request.post("/api/followups", {
          data: { title: `${stamp} fu`, dueDate: new Date(Date.now() + 86_400_000).toISOString(), contactId: lead.id },
        })
      ).json();
      const byType: { id: string }[] = await (await request.get("/api/followups?category=ORDER_PLACED")).json();
      expect(byType.map((f) => f.id)).toContain(fu.id);
      const other: { id: string }[] = await (await request.get("/api/followups?category=LONG_TERM")).json();
      expect(other.map((f) => f.id)).not.toContain(fu.id);
      await request.delete(`/api/followups/${fu.id}`);
    } finally {
      await request.delete(`/api/contacts/${lead.id}`); // tidy up the test lead
    }
  });
});

test.describe("Group campaigns", () => {
  test("a group campaign records its group and shows in that group's history", async ({ request }) => {
    const before: Groups = await (await request.get("/api/lead-groups?scope=ALL&channel=EMAIL")).json();
    const target = before.groups.find((g) => g.ready > 0);
    test.skip(!target, "needs a lead with an email address in the dev database");

    const res = await request.post("/api/campaigns", {
      data: { channel: "EMAIL", subject: "PW group test", body: "Hi {{name}}", audience: { scope: "ALL", groupNo: target!.no } },
    });
    expect(res.status()).toBe(201);
    const c = await res.json();
    try {
      expect(c.groupNo).toBe(target!.no);
      expect(c.groupScope).toBe("ALL");
      expect(c.audienceLabel).toContain(`Group ${target!.no}`);
      expect(c.total).toBeLessThanOrEqual(target!.ready);

      const after: Groups = await (await request.get("/api/lead-groups?scope=ALL&channel=EMAIL")).json();
      const g = after.groups.find((x) => x.no === target!.no)!;
      expect(g.campaignCount).toBe(target!.campaignCount + 1);
      expect(g.campaigns[0].id).toBe(c.id);

      const list: { id: string; audienceLabel?: string }[] = await (await request.get("/api/campaigns?limit=30")).json();
      expect(list.find((x) => x.id === c.id)?.audienceLabel).toContain(`Group ${target!.no}`);
    } finally {
      await request.patch(`/api/campaigns/${c.id}`, { data: { action: "cancel" } });
      await request.delete(`/api/campaigns/${c.id}`);
    }
  });

  test("a group number that does not exist reaches nobody", async ({ request }) => {
    const res = await request.post("/api/campaigns", {
      data: { channel: "EMAIL", subject: "PW", body: "Hi", audience: { scope: "ALL", groupNo: 99999 } },
    });
    expect(res.status()).toBe(400);
  });

  test("Campaigns page: whose leads, lead types, groups, sender, By group tab", async ({ page }) => {
    await page.goto("/?view=campaigns");
    await expect(page.getByRole("heading", { level: 2, name: "Bulk Campaigns" })).toBeVisible();
    await expect(page.getByLabel("Whose leads")).toContainText("All leads");
    await expect(page.getByRole("group", { name: "Lead type" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Lead type" }).getByRole("button", { name: /Follow up/ })).toBeVisible();
    await expect(page.getByRole("radiogroup", { name: "Lead group" })).toBeVisible();

    await page.getByRole("button", { name: "Send campaign via WhatsApp" }).click();
    await expect(
      page.getByText(/Sends from (the company|your own) WhatsApp number|Link your WhatsApp number first|Your WhatsApp number is disconnected/).first()
    ).toBeVisible();

    await page.getByRole("tab", { name: "By group" }).click();
    await expect(page.getByRole("list", { name: "Lead groups" })).toBeVisible();
  });

  test("Leads page: lead-type chips replace Hot / Warm / Cold", async ({ page }) => {
    await page.goto("/?view=leads");
    const chips = page.getByRole("group", { name: "Filter by lead type" });
    await expect(chips).toBeVisible();
    for (const label of ["Fresh AI", "Google AI", "Plant to visit", "Potential", "Follow up", "Quotation", "Loan process", "Order placed", "Lost", "Long term planning"]) {
      await expect(chips.getByRole("button", { name: new RegExp(`^${label}`) })).toBeVisible();
    }
    await expect(chips.getByRole("button", { name: /^Warm/ })).toHaveCount(0);
  });
});
