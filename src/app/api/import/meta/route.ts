import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { parseCsv, mapMetaRow } from "@/lib/csv";
import { enrollAutoOutreach } from "@/lib/automations";

/**
 * Meta (Facebook/Instagram) Lead Ads import from CSV export.
 * Paste the CSV downloaded from Ads Manager (Leads -> Export).
 * Handles the usual columns: Name, Email, Phone Number, Company Name, City,
 * plus any custom question columns (kept in notes).
 * POST { csv: "...", campaignName?: string }
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const csv: string = body.csv || "";
    if (!csv.trim()) {
      return NextResponse.json({ error: "Paste the Meta Leads CSV content" }, { status: 400 });
    }
    const rows = parseCsv(csv);
    if (rows.length === 0) {
      return NextResponse.json({ error: "No data rows found in CSV" }, { status: 400 });
    }
    if (rows.length > 500) {
      return NextResponse.json({ error: "Max 500 leads per import - split the file" }, { status: 400 });
    }

    const existing = await db.contact.findMany({ select: { phone: true, email: true } });
    const seenPhones = new Set(existing.map((c) => c.phone?.replace(/\D/g, "")).filter(Boolean) as string[]);
    const seenEmails = new Set(existing.map((c) => c.email?.toLowerCase()).filter(Boolean) as string[]);

    const KNOWN = new Set([
      "created time", "ad set name", "campaign name", "form name", "platform", "id", "lead id",
      "is organic", "ad name", "objective", "zoho description", "end of attachment data",
    ]);
    let skipped = 0;
    const created: string[] = [];

    for (const row of rows) {
      // Meta CSV headers vary by form - mapMetaRow matches common synonyms
      const mapped = mapMetaRow(row as Record<string, unknown>);
      if (!mapped) {
        skipped++;
        continue;
      }
      const phoneKey = mapped.phone?.replace(/\D/g, "");
      if (phoneKey && seenPhones.has(phoneKey)) {
        skipped++;
        continue;
      }
      if (mapped.email && seenEmails.has(mapped.email.toLowerCase())) {
        skipped++;
        continue;
      }
      if (phoneKey) seenPhones.add(phoneKey);
      if (mapped.email) seenEmails.add(mapped.email.toLowerCase());

      // Custom questions -> notes
      const extras: string[] = [];
      const formName = Object.entries(row)
        .filter(([k]) => k.toLowerCase().includes("form name"))
        .map(([, v]) => v)[0];
      const campaign = body.campaignName || Object.entries(row)
        .filter(([k]) => k.toLowerCase().includes("campaign name"))
        .map(([, v]) => v)[0];
      for (const [k, v] of Object.entries(row)) {
        const key = k.toLowerCase();
        if (v && !KNOWN.has(key) && !key.includes("name") && !key.includes("email") && !key.includes("phone") && !key.includes("city") && !key.includes("company")) {
          extras.push(`${k}: ${v}`);
        }
      }
      const adsetName = Object.entries(row)
        .filter(([k]) => k.toLowerCase().includes("ad set name"))
        .map(([, v]) => v)[0];

      const contact = await db.contact.create({
        data: {
          name: mapped.name.slice(0, 120),
          email: mapped.email || null,
          phone: mapped.phone || null,
          company: mapped.company || null,
          city: mapped.city || null,
          notes: [extras.join(" | ") || null, campaign ? `Campaign: ${campaign}` : null].filter(Boolean).join(" - ") || null,
          source: "CAMPAIGN",
          status: "NEW",
          score: 75,
          tags: `meta-ads${adsetName ? "" : ""}`,
        },
      });
      await db.activity.create({
        data: {
          type: "CREATED",
          content: `Lead imported from Meta Ads${formName ? ` (form: ${formName})` : ""} - ${contact.name}`,
          contactId: contact.id,
        },
      });
      created.push(contact.id);
    }

    const outreach = await enrollAutoOutreach(created, "Meta Ads");

    return NextResponse.json(
      {
        created: created.length,
        skipped,
        autoOutreach: outreach.enrolled,
        note:
          outreach.enrolled > 0
            ? `${created.length} Meta leads imported and Auto Outreach started - intro email + WhatsApp are going out automatically with random delays.`
            : `${created.length} Meta leads imported.`,
      },
      { status: 201 }
    );
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Meta import failed" }, { status: 500 });
  }
}
