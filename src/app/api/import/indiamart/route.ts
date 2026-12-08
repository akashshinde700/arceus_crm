import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { parseCsv, pickColumn, mapIndiaMartRow } from "@/lib/csv";
import { enrollAutoOutreach } from "@/lib/automations";

/**
 * IndiaMART Lead Manager import.
 *
 * Mode 1 - API:  POST { apiKey?, fromDate?, toDate? }
 *   Fetches live leads from IndiaMART Lead Manager REST API
 *   (https://api.indiamart.com/wss/leadmanager/api/v1/lead/list, X-API-KEY header).
 *   apiKey falls back to the saved Settings value.
 *
 * Mode 2 - CSV:  POST { csv: "..." }
 *   Paste the Lead Manager CSV export (Lead Book -> Export).
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const settings = await db.settings.findUnique({ where: { id: "default" } });
    const apiKey: string = (body.apiKey || settings?.indiamartApiKey || "").trim();

    let rawRows: Record<string, unknown>[] = [];
    let viaApi = false;

    if (body.csv && typeof body.csv === "string" && body.csv.trim()) {
      const parsed = parseCsv(body.csv);
      rawRows = parsed;
    } else if (apiKey) {
      // IndiaMART API expects times like "01-Jan-2025 00:00:00"
      const fmt = (d: Date) =>
        `${String(d.getDate()).padStart(2, "0")}-${d.toLocaleString("en-IN", { month: "short" })}-${d.getFullYear()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
      const toDate = body.toDate ? new Date(body.toDate) : new Date();
      const fromDate = body.fromDate ? new Date(body.fromDate) : new Date(toDate.getTime() - 7 * 86_400_000);
      const url = `https://api.indiamart.com/wss/leadmanager/api/v1/lead/list?start_time=${encodeURIComponent(`"${fmt(fromDate)}"`)}&end_time=${encodeURIComponent(`"${fmt(toDate)}"`)}`;
      const res = await fetch(url, {
        headers: { "X-API-KEY": apiKey },
        signal: AbortSignal.timeout(15000),
      });
      const text = await res.text();
      if (!res.ok) {
        return NextResponse.json({ error: `IndiaMART API error (HTTP ${res.status}): ${text.slice(0, 200)}` }, { status: 502 });
      }
      try {
        rawRows = JSON.parse(text);
        if (!Array.isArray(rawRows)) rawRows = [];
        viaApi = true;
      } catch {
        // IndiaMART sometimes returns JSON-lines
        rawRows = text
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
          .flatMap((l) => {
            try {
              const v = JSON.parse(l);
              return Array.isArray(v) ? v : [v];
            } catch {
              return [];
            }
          });
        viaApi = rawRows.length > 0;
        if (!viaApi) {
          return NextResponse.json({ error: "Could not parse IndiaMART response - check your API key" }, { status: 502 });
        }
      }
    } else {
      return NextResponse.json({ error: "Paste CSV rows or add your IndiaMART API key in Settings" }, { status: 400 });
    }

    // Map + dedupe (by phone or email against existing contacts)
    const existing = await db.contact.findMany({ select: { phone: true, email: true } });
    const seenPhones = new Set(existing.map((c) => c.phone?.replace(/\D/g, "")).filter(Boolean) as string[]);
    const seenEmails = new Set(existing.map((c) => c.email?.toLowerCase()).filter(Boolean) as string[]);

    const toCreate: NonNullable<ReturnType<typeof mapIndiaMartRow>>[] = [];
    let skipped = 0;
    for (const raw of rawRows) {
      // CSV rows use pretty headers; API rows use UPPERCASE keys - mapIndiaMartRow handles both
      const mapped =
        mapIndiaMartRow(raw) ||
        mapIndiaMartRow({
          SENDER_NAME: pickColumn(raw as never, ["Sender Name", "name"]),
          SENDER_MOBILE: pickColumn(raw as never, ["Sender Mobile", "mobile", "phone"]),
          SENDER_EMAIL: pickColumn(raw as never, ["Sender Email", "email"]),
          SENDER_COMPANY: pickColumn(raw as never, ["Sender Company", "company"]),
          SENDER_CITY: pickColumn(raw as never, ["Sender City", "city"]),
          PRODUCT_NAME: pickColumn(raw as never, ["Product Name", "product"]),
          MESSAGE: pickColumn(raw as never, ["Message", "query message"]),
        });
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
      toCreate.push(mapped);
    }

    if (toCreate.length === 0) {
      return NextResponse.json({ created: 0, skipped, viaApi, autoOutreach: 0, note: "No new leads found (all duplicates or empty)" });
    }
    if (toCreate.length > 500) toCreate.length = 500;

    const created: string[] = [];
    for (const row of toCreate) {
      const contact = await db.contact.create({
        data: {
          name: row.name.slice(0, 120),
          email: row.email || null,
          phone: row.phone || null,
          company: row.company || null,
          city: row.city || null,
          machineInterest: row.machineInterest || null,
          notes: row.notes || null,
          source: "INDIA_MART",
          status: "NEW",
          score: 70,
          tags: "indiamart",
        },
      });
      await db.activity.create({
        data: {
          type: "CREATED",
          content: `Lead imported from IndiaMART${viaApi ? " (API)" : " (CSV)"} - ${contact.name}${contact.company ? ` (${contact.company})` : ""}`,
          contactId: contact.id,
        },
      });
      created.push(contact.id);
    }

    // Auto Outreach: intro email + WhatsApp fires automatically with human delays
    const outreach = await enrollAutoOutreach(created, "IndiaMART");

    return NextResponse.json(
      {
        created: created.length,
        skipped,
        viaApi,
        autoOutreach: outreach.enrolled,
        note:
          outreach.enrolled > 0
            ? `${created.length} leads imported and Auto Outreach started - intro email + WhatsApp are going out automatically with random delays.`
            : `${created.length} leads imported.`,
      },
      { status: 201 }
    );
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "IndiaMART import failed" }, { status: 500 });
  }
}
