import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { resolveClaudeModel } from "@/lib/ai-router";
import { db } from "@/lib/db";
import { startHunterRun } from "@/lib/ai-hunter";

/**
 * AI Hunter (Sellbird-style autonomous agent) - list & create hunting configs.
 *
 * GET  -> { configs: [...with last 5 runs], runs: [recent 30 across all],
 *           providers: { glm, claude, gemini, nvidia, sdk, glmModel, claudeModel } }
 * POST -> create a config. If enabled, nextRunAt = now (scheduler starts the
 *         first hunt within 60s - the agent truly hunts on its own).
 */
export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const [configs, runs, settings] = await Promise.all([
      db.hunterConfig.findMany({ orderBy: { createdAt: "desc" } }),
      db.hunterRun.findMany({
        orderBy: { startedAt: "desc" },
        take: 30,
        include: { config: { select: { name: true } } },
      }),
      db.settings.findUnique({ where: { id: "default" } }),
    ]);

    const configIds = configs.map((c) => c.id);
    const recentRuns = await db.hunterRun.findMany({
      where: { configId: { in: configIds } },
      orderBy: { startedAt: "desc" },
    });
    const lastFive = new Map<string, typeof recentRuns>();
    for (const r of recentRuns) {
      const list = lastFive.get(r.configId) || [];
      if (list.length < 5) list.push(r);
      lastFive.set(r.configId, list);
    }

    return NextResponse.json({
      configs: configs.map((c) => ({ ...c, runs: lastFive.get(c.id) || [] })),
      runs: runs.map((r) => ({ ...r, configName: r.config?.name || "Deleted hunter" })),
      providers: {
        glm: Boolean(settings?.glmApiKey),
        claude: Boolean(settings?.claudeApiKey),
        openrouter: Boolean(settings?.openrouterApiKey),
        openrouterModel: settings?.openrouterModel || "nemotron-3.5-lightning:free",
        gemini: Boolean(settings?.geminiApiKey),
        nvidia: Boolean(settings?.nvidiaApiKey),
        sdk: true,
        glmModel: settings?.glmModel || "glm-4-flash",
        claudeModel: resolveClaudeModel(settings?.claudeModel),
      },
    });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to load hunter" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const name = String(body.name || "").trim();
    if (!name) return NextResponse.json({ error: "Hunter name is required" }, { status: 400 });

    const businessTypes: string[] = Array.isArray(body.businessTypes)
      ? body.businessTypes.map((t: unknown) => String(t).trim()).filter(Boolean).slice(0, 6)
      : String(body.businessTypes || "")
          .split(",")
          .map((t: string) => t.trim())
          .filter(Boolean)
          .slice(0, 6);

    if (businessTypes.length === 0) {
      return NextResponse.json({ error: "Pick at least one business type to hunt" }, { status: 400 });
    }

    if (body.assignedMemberId) {
      const member = await db.teamMember.findUnique({ where: { id: body.assignedMemberId } });
      if (!member) return NextResponse.json({ error: "Assigned team member not found" }, { status: 400 });
    }

    const enabled = Boolean(body.enabled);
    const cities: string[] = Array.isArray(body.cities)
      ? body.cities.map((c: unknown) => String(c).trim()).filter(Boolean).slice(0, 12)
      : String(body.cities || "")
          .split(",")
          .map((c: string) => c.trim())
          .filter(Boolean)
          .slice(0, 12);
    const filters = {
      leadType: String(body.leadType || "").trim(),
      businessSize: String(body.businessSize || "").trim(),
      hasPhone: Boolean(body.hasPhone),
      hasEmail: Boolean(body.hasEmail),
      hasWebsite: Boolean(body.hasWebsite),
      hint: String(body.hint || "").trim().slice(0, 200),
      cities, // auto-rotate list - the hunter walks one city per run
    };

    const config = await db.hunterConfig.create({
      data: {
        name: name.slice(0, 80),
        enabled,
        businessTypes: businessTypes.join(","),
        country: String(body.country || "India").trim() || "India",
        state: String(body.state || "").trim() || null,
        city: String(body.city || "").trim() || null,
        area: String(body.area || "").trim() || null,
        pincode: String(body.pincode || "").replace(/\D/g, "").slice(0, 6) || null,
        filters: JSON.stringify(filters),
        intervalMinutes: Math.max(30, Math.min(10080, Number(body.intervalMinutes) || 360)),
        maxLeadsPerRun: Math.max(1, Math.min(25, Number(body.maxLeadsPerRun) || 10)),
        minScore: Math.max(0, Math.min(100, Number(body.minScore) || 60)),
        autoImport: body.autoImport === undefined ? true : Boolean(body.autoImport),
        autoEnroll: body.autoEnroll === undefined ? true : Boolean(body.autoEnroll),
        autoRotate: Boolean(body.autoRotate) && cities.length > 0,
        assignedMemberId: String(body.assignedMemberId || "").trim() || null,
        // enabled hunters start their first hunt within 60s (scheduler tick)
        nextRunAt: enabled ? new Date() : null,
      },
    });

    // If the user wants it live right now, don't make them wait for the tick.
    if (enabled && body.startNow !== false) {
      void startHunterRun(config.id, "MANUAL").catch(() => {});
    }

    return NextResponse.json({ config }, { status: 201 });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to create hunter" }, { status: 500 });
  }
}
