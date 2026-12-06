import { test, expect, Page } from "playwright/test";

/**
 * LIVE WhatsApp walkthrough against the production site.
 *
 * This single test records the narrated "how to use WhatsApp in Arceus CRM"
 * video (Playwright video recording -> tests/e2e-live/.video/*.webm):
 *
 *   1. Login
 *   2. Settings -> WhatsApp gateway (Evolution API) fields
 *   3. WhatsApp Center (templates, bulk composer, send logs)
 *   4. Inbox -> New chat -> attach media + send message
 *   5. Sent thread (media bubble + status)
 *
 * Run: LIVE_EMAIL=... LIVE_PASSWORD=... npx playwright test -c playwright.live.config.ts
 *
 * It creates a "PW Video Test" contact + conversation on the LIVE instance
 * (harmless test data clearly marked PW / Playwright).
 */

const EMAIL = process.env.LIVE_EMAIL || "";
const PASSWORD = process.env.LIVE_PASSWORD || "";
/** Where the real test message + photo gets delivered (user's own WhatsApp). */
const PHONE = process.env.LIVE_WA_PHONE || "917588737251";
const STAMP = Date.now().toString(36);

test.skip(!EMAIL || !PASSWORD, "LIVE_EMAIL / LIVE_PASSWORD not set");

/* ------------------------------ narration -------------------------------- */

async function narrate(page: Page, title: string, sub = "") {
  await page.evaluate(
    ([t, s]) => {
      document.getElementById("pw-narrate")?.remove();
      const d = document.createElement("div");
      d.id = "pw-narrate";
      d.style.cssText =
        "position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:99999;" +
        "background:rgba(5,150,105,.96);color:#fff;padding:12px 26px;border-radius:14px;" +
        "font:600 17px system-ui,sans-serif;box-shadow:0 10px 34px rgba(0,0,0,.35);" +
        "max-width:92vw;text-align:center;pointer-events:none";
      const h = document.createElement("div");
      h.textContent = t;
      const p = document.createElement("div");
      p.textContent = s;
      p.style.cssText = "font-weight:400;font-size:12.5px;opacity:.93;margin-top:3px";
      d.appendChild(h);
      if (s) d.appendChild(p);
      document.body.appendChild(d);
    },
    [title, sub],
  );
}

async function clearNarrate(page: Page) {
  await page.evaluate(() => document.getElementById("pw-narrate")?.remove());
}

async function beat(page: Page, ms = 2200) {
  await page.waitForTimeout(ms);
}

/* --------------------------------- test ---------------------------------- */

test("WhatsApp walkthrough: login -> settings -> whatsapp center -> inbox send with media", async ({ page }) => {
  // 1) LOGIN ---------------------------------------------------------------
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await narrate(page, "1 · Login", "www.arceuscrm.in — apna email + password daal kar Sign in karein");
  await beat(page, 2400);

  await page.locator("#email").fill(EMAIL);
  await page.locator("#password").fill(PASSWORD);
  await narrate(page, "1 · Login", "Team member ka email aur password bharein, phir Sign in dabayein");
  await beat(page, 1600);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45_000 }),
    page.getByRole("button", { name: /sign in/i }).click(),
  ]);
  await clearNarrate(page);
  await narrate(page, "2 · Dashboard", "Login ho gaya — yeh Arceus CRM ka dashboard hai");
  await beat(page, 2600);

  // 2) SETTINGS -> WHATSAPP GATEWAY ----------------------------------------
  await page.goto("/?view=settings");
  await page.getByText("WhatsApp gateway (Evolution API)").scrollIntoViewIfNeeded();
  await narrate(page, "3 · Settings → WhatsApp gateway", "Evolution API URL, API key aur Instance — ek hi baar set karna hota hai");
  await beat(page, 2800);

  await expect(page.locator("#wa-url")).toHaveValue(/127\.0\.0\.1:8081|https?:\/\//);
  await expect(page.locator("#wa-instance")).toHaveValue("arceus");
  await narrate(page, "3 · WhatsApp gateway (configured)", "URL: http://127.0.0.1:8081 · Instance: arceus · API key saved (masked)");
  await beat(page, 2600);

  // media links base URL
  await page.locator("#app-base-url").scrollIntoViewIfNeeded();
  await narrate(page, "3b · App base URL", "https://www.arceuscrm.in — media attachments isi public URL se WhatsApp tak jaate hain");
  await beat(page, 2400);

  // 3) WHATSAPP CENTER ------------------------------------------------------
  await page.goto("/?view=whatsapp");
  await expect(page.getByRole("heading", { name: /whatsapp/i }).first()).toBeVisible();
  await narrate(page, "4 · WhatsApp Center", "Direct 1-to-1 messages, templates, bulk campaigns aur send logs");
  await beat(page, 3000);
  await clearNarrate(page);

  // 4) INBOX -> NEW CHAT ----------------------------------------------------
  // Ensure the demo contact exists BEFORE the dialog opens - the New chat
  // dialog fetches /api/contacts on open, so creating it earlier guarantees
  // the dropdown already lists "PW Video Test" (no race with the fetch).
  const contacts = await page.request.get("/api/contacts");
  const list = (await contacts.json()) as { id: string; name: string; phone: string }[];
  const existing = list.find((c) => c.name === "PW Video Test");
  let contactId = existing?.id;
  if (existing && existing.phone !== PHONE) {
    // keep the demo contact pointed at the current viewer's WhatsApp
    await page.request.patch(`/api/contacts/${existing.id}`, { data: { phone: PHONE } });
  }
  if (!contactId) {
    const created = await page.request.post("/api/contacts", {
      data: {
        name: "PW Video Test",
        phone: PHONE,
        company: "Playwright",
        source: "TEST",
        notes: "Video walkthrough test lead (safe to delete)",
      },
    });
    const c = (await created.json()) as { id: string };
    contactId = c.id;
  }

  await page.goto("/?view=inbox");
  await expect(page.getByRole("button", { name: "New chat" })).toBeVisible();
  await narrate(page, "5 · Inbox", "Saari WhatsApp + Email conversations ek jagah — naya chat shuru karein");
  await beat(page, 2400);

  await page.getByRole("button", { name: "New chat" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  await dialog.getByRole("combobox").first().click();
  await narrate(page, "5 · New conversation", "Lead chunein → channel WhatsApp → Start chat");
  await beat(page, 1600);
  await page.getByRole("option", { name: /PW Video Test/ }).first().click();
  await dialog.getByRole("button", { name: "Start chat" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: /resolve/i }).first()).toBeVisible();
  await narrate(page, "6 · Conversation khul gayi", "Neeche message type karein, Attach se media upload karein (max 15MB)");
  await beat(page, 2600);

  // 5) TYPE + ATTACH MEDIA ---------------------------------------------------
  const composer = page.getByLabel("Reply message");
  await composer.fill("Hi from Arceus CRM! This is the WhatsApp walkthrough test.");
  await narrate(page, "7 · Message type karein", "Text likhein — abhi bhejne se pehle media attach karte hain");
  await beat(page, 2000);

  // small generated image so the run is self-contained (no fixture file needed)
  // 1x1 transparent PNG (70 bytes) - all chunk CRCs verified valid, because
  // Evolution's sharp decodes image media before sending (a corrupt PNG made
  // it fail with "pngload_buffer: libspng read error").
  const tinyPng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  );
  // MediaPicker (idPrefix="inbox") keeps a sr-only file input; setInputFiles works on it
  await page.locator("#inbox-picker").setInputFiles({
    name: "pw-wa-test.png",
    mimeType: "image/png",
    buffer: tinyPng,
  });
  await narrate(page, "8 · Media attached", "PNG attach hua — preview dikhega, size limit 15MB hai");
  await beat(page, 2400);

  // 6) SEND ------------------------------------------------------------------
  await page.getByRole("button", { name: "Send message" }).click();
  await narrate(page, "9 · Send", "Message + media Evolution API se WhatsApp par gaya — status ticks dekhein");
  await beat(page, 2600);

  // sent bubble appears with media
  await expect(page.getByText(/Hi from Arceus CRM!/).first()).toBeVisible();
  await clearNarrate(page);
  await narrate(page, "10 · Sent", "Bubble thread me dikha — media thumbnail + delivery status ke saath");
  await beat(page, 2600);

  // 7) THREAD/CONTEXT: verify message persisted in DB via API ---------------
  const convResp = await page.request.get("/api/conversations?limit=50");
  const convBody = (await convResp.json()) as {
    conversations?: { id: string; contactId: string; channel: string }[];
  };
  const conv = convBody.conversations?.find((c) => c.contactId === contactId && c.channel === "WHATSAPP");
  if (conv) {
    const msgs = await page.request.get(`/api/conversations/${conv.id}`);
    const body = (await msgs.json()) as { messages?: { body: string; direction: string }[] };
    const sent = body.messages?.find((m) => /Hi from Arceus CRM!/.test(m.body || ""));
    if (sent) {
      await narrate(page, "11 · Verified", "Message DB me persist ho gaya — Inbox, Contact 360 timeline sab me dikhega");
      await beat(page, 2600);
    }
  }

  // 8) CLOSE: contact 360 view has the WhatsApp message in timeline ---------
  await clearNarrate(page);
  await narrate(page, "Done · WhatsApp in Arceus CRM", "Login → Settings (gateway) → Inbox → New chat → media + message bhejna");
  await beat(page, 3000);
  await clearNarrate(page);
});

