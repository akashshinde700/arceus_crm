import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { generateLeads, type GeneratedLead } from "@/lib/lead-generator";
import { enrollAutoOutreach } from "@/lib/automations";

export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  return NextResponse.json({
    info: "POST { city?, industry?, count?, import?: boolean, leads?: GeneratedLead[] }",
    business: "Arceus India - packaging & processing machinery. AI hunts machinery buyers.",
  });
}

/**
 * AI Lead Generator.
 * Mode A (find):  POST { city?, industry?, count? } -> { leads, queries, provider, usedSearch }
 * Mode B (import): POST { import: true, leads: GeneratedLead[] } -> creates selected leads,
 *                  triggers Auto Outreach (intro email + WhatsApp), returns created ids.
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();

    if (body.import) {
      const leads: GeneratedLead[] = Array.isArray(body.leads) ? body.leads : [];
      if (leads.length === 0) return NextResponse.json({ error: "No leads selected to import" }, { status: 400 });
      if (leads.length > 100) return NextResponse.json({ error: "Max 100 leads per import" }, { status: 400 });

      const createdIds: string[] = [];
      for (const l of leads) {
        if (!l?.name?.trim()) continue;
        const contact = await db.contact.create({
          data: {
            name: l.name.slice(0, 120),
            email: l.email || null,
            phone: l.phone || null,
            company: l.company || null,
            city: l.city || null,
            machineInterest: l.interest || l.industry || null,
            notes: `${l.reason || "AI generated lead"}${l.sourceUrl ? ` | source: ${l.sourceUrl}` : ""}`,
            source: "IMPORT",
            status: "NEW",
            score: Math.max(1, Math.min(100, Math.round(Number(l.score) || 60))),
            tags: "ai-generated",
          },
        });
        await db.activity.create({
          data: {
            type: "CREATED",
            content: `AI lead imported${l.sourceUrl ? ` (source: ${l.sourceUrl})` : " (AI directory prospect)"} - ${contact.name}`,
            contactId: contact.id,
          },
        });
        createdIds.push(contact.id);
      }
      const outreach = await enrollAutoOutreach(createdIds, "AI Lead Finder");
      return NextResponse.json(
        {
          created: createdIds.length,
          autoOutreach: outreach.enrolled,
          note:
            outreach.enrolled > 0
              ? `${createdIds.length} AI leads imported and Auto Outreach started automatically.`
              : `${createdIds.length} AI leads imported.`,
        },
        { status: 201 }
      );
    }

    // Mode A: find leads
    const result = await generateLeads({
      city: body.city,
      industry: body.industry,
      count: body.count,
      queriesHint: body.hint,
    });
    if (result.leads.length === 0) {
      return NextResponse.json(
        {
          ...result,
          error:
            "AI providers could not generate leads right now. Add at least one AI API key (GLM/Gemini/NVIDIA/Claude) in Settings and try again.",
        },
        { status: 502 }
      );
    }
    return NextResponse.json(result);
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Lead generation failed" }, { status: 500 });
  }
}
