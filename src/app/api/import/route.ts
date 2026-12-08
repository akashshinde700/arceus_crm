import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActor, forbidden } from "@/lib/admin";
import { enrollAutoOutreach } from "@/lib/automations";
import { dedupeIdentity, findExistingDuplicate } from "@/lib/dedupe";

/**
 * Bulk lead import - paste rows from a Google Maps scraper CSV (or any source).
 * POST { source: "GOOGLE_MAPS" | "IMPORT" | ..., assignedToId?, rows: [{ name, email?, phone?, company?, address?, city?, website?, rating?, notes? }] }
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (rows.length === 0) return NextResponse.json({ error: "No rows to import" }, { status: 400 });
    if (rows.length > 500) return NextResponse.json({ error: "Max 500 rows per import" }, { status: 400 });

    // Non-admins cannot import leads into someone else's name.
    const actor = await getActor(req);
    const assignTo: string | null = actor.isAdmin ? body.assignedToId || null : actor.userId;

    const created: string[] = [];
    const skipped: string[] = [];

    for (const row of rows) {
      const name = (row.name || row.company || "").trim();
      if (!name) {
        skipped.push("(empty name)");
        continue;
      }
      const dupe = await findExistingDuplicate(
        dedupeIdentity({
          name,
          email: row.email || null,
          phone: row.phone ? String(row.phone) : null,
          company: row.company || null,
          city: row.city || null,
        })
      );
      if (dupe) {
        skipped.push(name);
        continue;
      }
      const contact = await db.contact.create({
        data: {
          name,
          email: row.email || null,
          phone: row.phone ? String(row.phone) : null,
          company: row.company || null,
          position: row.position || null,
          address: row.address || null,
          city: row.city || null,
          website: row.website || null,
          rating: Math.max(1, Math.min(5, Number(row.rating) || 3)),
          score: Math.max(0, Math.min(100, Number(row.score) || 50)),
          notes: row.notes || null,
          machineInterest: row.machineInterest || null,
          source: body.source || "IMPORT",
          status: "NEW",
          tags: body.tags || "",
          assignedToId: assignTo,
        },
      });
      await db.activity.create({
        data: {
          type: "CREATED",
          content: `Lead imported from ${body.source === "GOOGLE_MAPS" ? "Google Maps scrape" : "CSV import"} - ${contact.name}`,
          contactId: contact.id,
        },
      });
      created.push(contact.id);
    }

    // Auto Outreach: new leads get intro email + WhatsApp automatically (with human delays)
    const sourceLabel = body.source === "GOOGLE_MAPS" ? "Google Maps" : "CSV";
    const outreach = await enrollAutoOutreach(created, sourceLabel);

    return NextResponse.json(
      {
        created: created.length,
        skipped: skipped.length,
        autoOutreach: outreach.enrolled,
        note: outreach.enrolled > 0 ? "Import done and Auto Outreach started - intro email + WhatsApp going out automatically." : undefined,
      },
      { status: 201 }
    );
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Import failed" }, { status: 500 });
  }
}
