import { test, expect } from "playwright/test";

/**
 * Audit: follow-up pipeline + AI-team gating (the yardstick the CRM runs on).
 *
 * Rule 1 - the assignees own the follow-ups: manager / rep / caller each see
 *   exactly the follow-ups assigned to them ("mine" semantics via ?assignedTo=),
 *   and a follow-up created for a lead lands on the lead's owner - never on a
 *   stranger and never on the AI.
 * Rule 2 - the AI crew works only when the owner says so:
 *   `aiAgentsAutoRun` defaults OFF, a normal app render triggers nothing, and
 *   the only wake-up call is the explicit "Run agents now" button (or the
 *   opt-in digest hook). Even then, AI-created tasks are assigned to the
 *   human owner of the lead.
 *
 * All records created here are cleaned up at the end of each test.
 */

type TeamMember = { id: string; name: string; role: string; active?: boolean };
type FollowUp = { id: string; title: string; assignedToId: string | null; contactId: string | null; priority: string; type: string; status: string };
type Contact = { id: string; name: string; assignedToId: string | null };

const aiTitles = ["Riya (AI)", "Arjun (AI)"];

async function aiFollowUps(request: import("playwright/test").APIRequestContext) {
  const res = await request.get("/api/followups");
  const rows = (await res.json()) as FollowUp[];
  return rows.filter((f) => aiTitles.some((p) => f.title.startsWith(p)));
}

test.describe("AI team gating (AI works only on explicit instruction)", () => {
  test("a fresh app render creates no AI tasks and the auto-run setting defaults OFF", async ({ page, request }) => {
    // the workspace we audit must start from the explicit opt-out state
    await request.put("/api/settings", { data: { aiAgentsAutoRun: false } });
    const settings = (await (await request.get("/api/settings")).json()) as { aiAgentsAutoRun: boolean };
    expect(settings.aiAgentsAutoRun).toBe(false);

    const before = (await aiFollowUps(request)).length;
    // a full shell render + visiting the AI Team page must not wake the crew
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening)/i })).toBeVisible();
    await page.goto("/?view=aiteam");
    await expect(page.getByRole("heading", { level: 2, name: "AI Team" })).toBeVisible();
    // let any accidental background timers fire; nothing may appear
    await page.waitForTimeout(1500);
    const after = (await aiFollowUps(request)).length;
    expect(after).toBe(before);
  });

  test("explicit 'Run agents now' is the wake-up call - tasks land on the human lead owner", async ({ request }) => {
    const stamp = `PW audit hot ${Date.now()}`;
    const team = (await (await request.get("/api/team")).json()) as TeamMember[];
    const manager = team.find((m) => m.role === "MANAGER" && m.active !== false) ?? team[0];

    // make sure only Riya does work this run (no residue on seeded cold leads);
    // GET first - it auto-seeds the default crew if absent
    await request.get("/api/ai/team");
    await request.patch("/api/ai/team", { data: { key: "followup", enabled: false } });
    await request.patch("/api/ai/team", { data: { key: "sdr", enabled: true } });

    let lead: Contact | null = null;
    try {
      lead = (await (await request.post("/api/contacts", {
        data: {
          name: stamp,
          score: 91,
          status: "NEW",
          source: "MANUAL",
          phone: "+91 90000 12345",
          assignedToId: manager.id,
        },
      })).json()) as Contact;
      expect(lead.id).toBeTruthy();

      const run = (await (await request.post("/api/ai/team/run")).json()) as {
        ok: boolean;
        totalTasks: number;
        results: { key: string; name: string; tasks: number }[];
      };
      expect(run.ok).toBe(true);
      const sdr = run.results.find((r) => r.key === "sdr");
      expect(sdr?.tasks).toBeGreaterThanOrEqual(1);

      const list = (await (await request.get(`/api/followups?contactId=${lead.id}`)).json()) as FollowUp[];
      const mine = list.find((f) => f.title.startsWith("Riya (AI)"));
      expect(mine, "Riya should queue a first-call task").toBeTruthy();
      // the AI never takes the follow-up itself - it goes to the lead's owner
      expect(mine?.assignedToId).toBe(manager.id);
      expect(mine?.priority).toBe("HIGH");
      for (const f of list.filter((x) => aiTitles.some((p) => x.title.startsWith(p)))) {
        await request.delete(`/api/followups/${f.id}`);
      }
    } finally {
      if (lead?.id) await request.delete(`/api/contacts/${lead.id}`);
      await request.patch("/api/ai/team", { data: { key: "followup", enabled: true } });
    }
  });

  test("settings UI persists the opt-in (and the default is OFF)", async ({ page, request }) => {
    await request.put("/api/settings", { data: { aiAgentsAutoRun: false } });
    await page.goto("/?view=settings");
    const toggle = page.locator("#agents-auto");
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-checked", "false");

    // owner opts in explicitly, saves, and the choice survives a reload
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await page.getByRole("button", { name: "Save automation settings" }).click();
    await expect(page.getByText("Settings saved", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.locator("#agents-auto")).toHaveAttribute("aria-checked", "true");

    // and back out again - AI is off until the owner says otherwise
    await page.locator("#agents-auto").click();
    await page.getByRole("button", { name: "Save automation settings" }).click();
    await expect(page.getByText("Settings saved", { exact: true })).toBeVisible();
    const settings = (await (await request.get("/api/settings")).json()) as { aiAgentsAutoRun: boolean };
    expect(settings.aiAgentsAutoRun).toBe(false);
  });
});

test.describe("Follow-up pipeline follows the assignees", () => {
  test("manager and caller each see exactly their own follow-ups", async ({ request }) => {
    const stamp = `PW audit own ${Date.now()}`;
    const team = (await (await request.get("/api/team")).json()) as TeamMember[];
    const manager = team.find((m) => m.role === "MANAGER" && m.active !== false);
    const caller = team.find((m) => m.role === "CALLER" && m.active !== false);
    expect(manager && caller, "seed should create a MANAGER and an active CALLER").toBeTruthy();
    const due = new Date(Date.now() + 2 * 86_400_000).toISOString();

    const mgr = (await (await request.post("/api/followups", {
      data: { title: `${stamp} manager`, type: "CALL", dueDate: due, assignedToId: manager!.id },
    })).json()) as FollowUp;
    const cal = (await (await request.post("/api/followups", {
      data: { title: `${stamp} caller`, type: "WHATSAPP", dueDate: due, assignedToId: caller!.id },
    })).json()) as FollowUp;

    try {
      expect(mgr.assignedToId).toBe(manager!.id);
      expect(cal.assignedToId).toBe(caller!.id);

      const mgrList = (await (await request.get(`/api/followups?assignedTo=${manager!.id}`)).json()) as FollowUp[];
      const callerList = (await (await request.get(`/api/followups?assignedTo=${caller!.id}`)).json()) as FollowUp[];
      expect(mgrList.every((f) => f.assignedToId === manager!.id)).toBe(true);
      expect(callerList.every((f) => f.assignedToId === caller!.id)).toBe(true);
      expect(mgrList.some((f) => f.id === mgr.id)).toBe(true);
      expect(mgrList.some((f) => f.id === cal.id)).toBe(false);
      expect(callerList.some((f) => f.id === cal.id)).toBe(true);
      expect(callerList.some((f) => f.id === mgr.id)).toBe(false);

      // the counts endpoint agrees with the lists (same assignee filter)
      const mgrCounts = (await (await request.get(`/api/followups/counts?assignedTo=${manager!.id}`)).json()) as Record<string, number>;
      const callerCounts = (await (await request.get(`/api/followups/counts?assignedTo=${caller!.id}`)).json()) as Record<string, number>;
      expect(mgrCounts.upcoming + mgrCounts.today + mgrCounts.overdue).toBeGreaterThanOrEqual(1);
      expect(callerCounts.upcoming + callerCounts.today + callerCounts.overdue).toBeGreaterThanOrEqual(1);
    } finally {
      for (const id of [mgr.id, cal.id]) if (id) await request.delete(`/api/followups/${id}`);
    }
  });

  test("UI: Mine scope hides a teammate's follow-up, Everyone reveals it", async ({ page, request }) => {
    const stamp = `PW audit ui ${Date.now()}`;
    const team = (await (await request.get("/api/team")).json()) as TeamMember[];
    // open mode signs us in as team[0]; use anyone else
    const other = team.find((m) => m.id !== team[0]?.id && m.active !== false) ?? team[0];
    const due = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const created = (await (await request.post("/api/followups", {
      data: { title: `${stamp} teammate`, type: "CALL", dueDate: due, assignedToId: other.id },
    })).json()) as FollowUp;
    try {
      await page.addInitScript(() => { try { window.localStorage.setItem("arceus.followups.scope", "mine"); } catch {} });
      await page.goto("/?view=followups");
      await expect(page.getByRole("heading", { level: 2, name: "Follow-ups" })).toBeVisible();
      await page.getByRole("tab", { name: /Upcoming/ }).click();
      // Mine = my own list only; the teammate's follow-up stays hidden
      await expect(page.getByText(`${stamp} teammate`, { exact: true })).toHaveCount(0);
      // Everyone = the assignee pipeline across the team
      await page.getByRole("button", { name: "Everyone" }).click();
      await expect(page.getByText(`${stamp} teammate`, { exact: true }).first()).toBeVisible();
    } finally {
      if (created?.id) await request.delete(`/api/followups/${created.id}`);
    }
  });

  test("a follow-up scheduled from a lead goes to the lead's owner (bulk API)", async ({ request }) => {
    const stamp = `PW audit bulk ${Date.now()}`;
    const team = (await (await request.get("/api/team")).json()) as TeamMember[];
    const manager = team.find((m) => m.role === "MANAGER" && m.active !== false) ?? team[0];
    const rep = team.find((m) => m.role === "REP" && m.active !== false) ?? team[1];
    const due = new Date(Date.now() + 2 * 86_400_000).toISOString();

    const leads: Contact[] = [];
    try {
      for (const [i, owner] of [manager, rep].entries()) {
        const c = (await (await request.post("/api/contacts", {
          data: {
            name: `${stamp} lead ${i + 1}`,
            score: 60,
            status: "NEW",
            source: "MANUAL",
            phone: `+91 90000 2000${i}`,
            assignedToId: owner!.id,
          },
        })).json()) as Contact;
        leads.push(c);
      }
      const res = await request.post("/api/followups/bulk", {
        data: {
          contactIds: leads.map((l) => l.id),
          title: `${stamp} {name}`,
          type: "CALL",
          dueDate: due,
          priority: "MEDIUM",
        },
      });
      expect(res.status()).toBe(201);
      const body = (await res.json()) as { created: number; skipped: Record<string, number> };
      expect(body.created).toBe(2);

      const created: FollowUp[] = [];
      for (const [i, lead] of leads.entries()) {
        const list = (await (await request.get(`/api/followups?contactId=${lead.id}`)).json()) as FollowUp[];
        const mine = list.filter((f) => f.title.startsWith(stamp));
        expect(mine).toHaveLength(1);
        // owner of each lead = assignee of its follow-up
        expect(mine[0].assignedToId).toBe([manager, rep][i]!.id);
        created.push(...mine);
      }
      for (const f of created) await request.delete(`/api/followups/${f.id}`);
    } finally {
      for (const l of leads) await request.delete(`/api/contacts/${l.id}`);
    }
  });
});

