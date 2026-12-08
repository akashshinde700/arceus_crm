import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { enrollAutoOutreach } from "@/lib/automations";
import { dedupeIdentity, findExistingDuplicate } from "@/lib/dedupe";
import type { ScrapedLead } from "@/lib/lead-scraper";

/**
 * Import scraped leads into the CRM with team assignment.
 *
 * POST { leads: ScrapedLead[], assignedToId?: string, scrapedById?: string, jobId?: string }
 * -> creates contacts (source SCRAPER), assigns to a team member,
 *    auto-outreach is enrolled automatically (intro email + WhatsApp),
 *    the scrape job is marked with how many leads were imported.
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const leads: ScrapedLead[] = Array.isArray(body.leads) ? body.leads : [];
    if (leads.length === 0) {
      return NextResponse.json({ error: "No leads selected to import" }, { status: 400 });
    }
    if (leads.length > 100) {
      return NextResponse.json({ error: "Max 100 leads per import" }, { status: 400 });
    }

    const assignedToId: string | null = body.assignedToId?.trim() || null;
    const scrapedById: string | null = body.scrapedById?.trim() || null;

    // Validate the assignee exists (if provided)
    if (assignedToId) {
      const member = await db.teamMember.findUnique({ where: { id: assignedToId } });
      if (!member) return NextResponse.json({ error: "Assigned team member not found" }, { status: 400 });
    }

    const createdIds: string[] = [];
    let skipped = 0;
    for (const l of leads) {
      if (!l?.name?.trim()) continue;
      const dupe = await findExistingDuplicate(
        dedupeIdentity({
          name: l.name,
          email: l.email || null,
          phone: l.phone || l.whatsapp || null,
          company: l.company || null,
          city: l.city || null,
        })
      );
      if (dupe) {
        skipped++;
        continue;
      }
      const tags = [
        "scraper",
        l.businessType ? `bt:${l.businessType.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}` : "",
        l.leadType ? `type:${l.leadType.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30)}` : "",
        l.businessSize ? `size:${l.businessSize.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30)}` : "",
      ]
        .filter(Boolean)
        .join(",");

      const contact = await db.contact.create({
        data: {
          name: l.name.slice(0, 140),
          email: l.email || null,
          phone: l.phone || l.whatsapp || null,
          company: l.company || null,
          position: l.contactPerson || null,
          city: l.city || null,
          address:
            [l.address, l.area, l.district, l.state, l.country, l.pincode ? `PIN ${l.pincode}` : ""]
              .filter(Boolean)
              .join(", ") || null,
          website: l.website || null,
          machineInterest: null,
          notes: [
            l.reason || "Scraped lead",
            l.area ? `Area: ${l.area}` : "",
            l.district ? `District: ${l.district}` : "",
            l.state ? `State: ${l.state}` : "",
            l.pincode ? `Pincode: ${l.pincode}` : "",
            l.leadType ? `Lead type: ${l.leadType}` : "",
            l.sourceUrl ? `source: ${l.sourceUrl}` : "",
            scrapedById ? "scraped by team" : "",
          ]
            .filter(Boolean)
            .join(" | "),
          source: "SCRAPER",
          status: "NEW",
          score: Math.max(1, Math.min(100, Math.round(Number(l.score) || 60))),
          tags,
          assignedToId,
        },
      });

      await db.activity.create({
        data: {
          type: "CREATED",
          content: `Lead scraped from web${l.businessType ? ` (${l.businessType})` : ""}${l.area || l.pincode ? ` near ${[l.area, l.pincode].filter(Boolean).join(", ")}` : ""} - ${contact.name}`,
          contactId: contact.id,
          userId: scrapedById || assignedToId,
        },
      });
      createdIds.push(contact.id);
    }

    if (body.jobId) {
      await db.scrapeJob
        .update({
          where: { id: body.jobId },
          data: { importedCount: { increment: createdIds.length } },
        })
        .catch(() => {});
    }

    const outreach = await enrollAutoOutreach(createdIds, "Team Lead Scraper");

    if (scrapedById || assignedToId) {
      await db.notification.create({
        data: {
          type: "IMPORT",
          title: `${createdIds.length} scraped lead${createdIds.length === 1 ? "" : "s"} imported`,
          body: `${outreach.enrolled > 0 ? "Auto Outreach started. " : ""}${assignedToId ? "Assigned to team member." : ""}`,
        },
      }).catch(() => {});
    }

    return NextResponse.json(
      {
        created: createdIds.length,
        skipped,
        autoOutreach: outreach.enrolled,
        note:
          outreach.enrolled > 0
            ? `${createdIds.length} leads imported and Auto Outreach started automatically.`
            : `${createdIds.length} leads imported${skipped > 0 ? ` (${skipped} duplicate(s) skipped)` : ""}.`,
      },
      { status: 201 }
    );
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Import failed" }, { status: 500 });
  }
}
