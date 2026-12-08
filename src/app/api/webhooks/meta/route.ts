import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { enrollAutoOutreach } from "@/lib/automations";
import { verifyMetaSignature } from "@/lib/auth";

/**
 * Meta (Facebook) Lead Ads real-time webhook.
 * 1) Subscribe the webhook in Meta App Dashboard -> Webhooks -> Leadgen
 *    with Verify Token = Settings.metaVerifyToken (default: arceus-crm).
 * 2) Meta GET verification: echoes hub.challenge when the token matches.
 * 3) POST leadgen payloads are parsed and imported like the CSV flow.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const mode = sp.get("hub.mode");
  const token = sp.get("hub.verify_token");
  const challenge = sp.get("hub.challenge");
  const settings = await db.settings.findUnique({ where: { id: "default" } });
  // No default verify token: if the CRM admin has not set metaVerifyToken in
  // Settings, verification fails closed instead of accepting a well-known token.
  const expected = (settings?.metaVerifyToken || "").trim();
  if (mode === "subscribe" && token && expected && token === expected) {
    return new NextResponse(challenge || "ok", { status: 200 });
  }
  return NextResponse.json({ error: "Verification failed - token mismatch" }, { status: 403 });
}

interface MetaFieldData {
  name: string;
  values: string[];
}

interface MetaLeadgenPayload {
  object?: string;
  entry?: {
    id?: string;
    time?: number;
    changes?: {
      field?: string;
      value?: {
        leadgen_id?: string;
        form_name?: string;
        campaign_name?: string;
        ad_name?: string;
        created_time?: number;
        field_data?: MetaFieldData[];
      };
    }[];
  }[];
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    // Fail closed: without META_APP_SECRET anyone could POST fake leadgen
    // events, create contacts, and trigger outbound auto-outreach.
    if (!(process.env.META_APP_SECRET || "").trim()) {
      console.error("[webhooks/meta] rejected POST: META_APP_SECRET is not configured");
      return NextResponse.json({ error: "Webhook not configured (set META_APP_SECRET)" }, { status: 503 });
    }
    const sig = req.headers.get("x-hub-signature-256");
    if (!verifyMetaSignature(rawBody, sig, process.env.META_APP_SECRET)) {
      return NextResponse.json({ error: "Invalid X-Hub-Signature-256" }, { status: 401 });
    }
    const payload = JSON.parse(rawBody) as MetaLeadgenPayload;
    if (payload.object !== "page") {
      return NextResponse.json({ received: true, imported: 0 });
    }

    const leads: Record<string, string>[] = [];
    for (const entry of payload.entry || []) {
      for (const change of entry.changes || []) {
        const v = change.value;
        if (change.field !== "leadgen" || !v?.field_data) continue;
        const flat: Record<string, string> = {};
        for (const f of v.field_data) {
          flat[f.name] = (f.values || []).join(", ");
        }
        flat["form name"] = v.form_name || "";
        flat["campaign name"] = v.campaign_name || "";
        leads.push(flat);
      }
    }

    if (leads.length === 0) return NextResponse.json({ received: true, imported: 0 });

    const existing = await db.contact.findMany({ select: { phone: true, email: true } });
    const seenPhones = new Set(existing.map((c) => c.phone?.replace(/\D/g, "")).filter(Boolean) as string[]);
    const seenEmails = new Set(existing.map((c) => c.email?.toLowerCase()).filter(Boolean) as string[]);

    const created: string[] = [];
    let skipped = 0;
    for (const lead of leads) {
      const name = lead["name"] || lead["full name"] || lead["full_name"] || "";
      const email = lead["email"] || "";
      const phone = lead["phone number"] || lead["phone"] || "";
      const company = lead["company name"] || lead["company"] || "";
      const city = lead["city"] || "";
      if (!name && !email && !phone) {
        skipped++;
        continue;
      }
      const phoneKey = phone.replace(/\D/g, "");
      if (phoneKey && seenPhones.has(phoneKey)) {
        skipped++;
        continue;
      }
      if (email && seenEmails.has(email.toLowerCase())) {
        skipped++;
        continue;
      }
      if (phoneKey) seenPhones.add(phoneKey);
      if (email) seenEmails.add(email.toLowerCase());

      const contact = await db.contact.create({
        data: {
          name: (name || email.split("@")[0] || phone).slice(0, 120),
          email: email || null,
          phone: phone || null,
          company: company || null,
          city: city || null,
          notes: `Meta webhook lead${lead["campaign name"] ? ` - campaign: ${lead["campaign name"]}` : ""}`,
          source: "CAMPAIGN",
          status: "NEW",
          score: 75,
          tags: "meta-ads,realtime",
        },
      });
      await db.activity.create({
        data: {
          type: "CREATED",
          content: `Real-time Meta lead received - ${contact.name}`,
          contactId: contact.id,
        },
      });
      created.push(contact.id);
    }

    const outreach = await enrollAutoOutreach(created, "Meta Ads (webhook)");

    return NextResponse.json({ received: true, imported: created.length, skipped, autoOutreach: outreach.enrolled });
  } catch (e) {
    console.error("[webhooks/meta]", e);
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
