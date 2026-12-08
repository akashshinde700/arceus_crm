import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";

/**
 * PATCH  -> update a hunter config (toggling enabled ON books nextRunAt = now
 *           so the hunt restarts immediately).
 * DELETE -> remove the config (runs cascade-delete).
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const { id } = await params;
    const existing = await db.hunterConfig.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Hunter not found" }, { status: 404 });

    const body = await req.json();
    const data: Record<string, unknown> = {};

    if ("name" in body) {
      const name = String(body.name || "").trim();
      if (!name) return NextResponse.json({ error: "Hunter name is required" }, { status: 400 });
      data.name = name.slice(0, 80);
    }

    if ("businessTypes" in body) {
      const types: string[] = Array.isArray(body.businessTypes)
        ? body.businessTypes.map((t: unknown) => String(t).trim()).filter(Boolean).slice(0, 6)
        : String(body.businessTypes || "")
            .split(",")
            .map((t: string) => t.trim())
            .filter(Boolean)
            .slice(0, 6);
      if (types.length === 0) return NextResponse.json({ error: "Pick at least one business type" }, { status: 400 });
      data.businessTypes = types.join(",");
    }

    for (const key of ["state", "city", "area"] as const) {
      if (key in body) data[key] = String(body[key] || "").trim() || null;
    }
    if ("pincode" in body) data.pincode = String(body.pincode || "").replace(/\D/g, "").slice(0, 6) || null;
    if ("country" in body) data.country = String(body.country || "India").trim() || "India";

    // Deep filters (partial update - merge with existing)
    if (
      ["leadType", "businessSize", "hasPhone", "hasEmail", "hasWebsite", "hint", "cities"].some((k) => k in body)
    ) {
      let current: Record<string, unknown> = {};
      try {
        current = JSON.parse(existing.filters || "{}") as Record<string, unknown>;
      } catch {
        current = {};
      }
      if ("leadType" in body) current.leadType = String(body.leadType || "").trim();
      if ("businessSize" in body) current.businessSize = String(body.businessSize || "").trim();
      if ("hasPhone" in body) current.hasPhone = Boolean(body.hasPhone);
      if ("hasEmail" in body) current.hasEmail = Boolean(body.hasEmail);
      if ("hasWebsite" in body) current.hasWebsite = Boolean(body.hasWebsite);
      if ("hint" in body) current.hint = String(body.hint || "").trim().slice(0, 200);
      if ("cities" in body) {
        const cities: string[] = Array.isArray(body.cities)
          ? body.cities.map((c: unknown) => String(c).trim()).filter(Boolean).slice(0, 12)
          : String(body.cities || "")
              .split(",")
              .map((c: string) => c.trim())
              .filter(Boolean)
              .slice(0, 12);
        current.cities = cities;
        // rotation needs a list; switching it on without cities silently stays off
        if ("autoRotate" in body) data.autoRotate = Boolean(body.autoRotate) && cities.length > 0;
      }
      data.filters = JSON.stringify(current);
    }

    if ("autoRotate" in body && !("cities" in body)) {
      let current: Record<string, unknown> = {};
      try {
        current = JSON.parse(existing.filters || "{}") as Record<string, unknown>;
      } catch {
        current = {};
      }
      const hasCities = Array.isArray(current.cities) && current.cities.length > 0;
      data.autoRotate = Boolean(body.autoRotate) && hasCities;
    }

    if ("intervalMinutes" in body) data.intervalMinutes = Math.max(30, Math.min(10080, Number(body.intervalMinutes) || 360));
    if ("maxLeadsPerRun" in body) data.maxLeadsPerRun = Math.max(1, Math.min(25, Number(body.maxLeadsPerRun) || 10));
    if ("minScore" in body) data.minScore = Math.max(0, Math.min(100, Number(body.minScore) || 60));
    if ("autoImport" in body) data.autoImport = Boolean(body.autoImport);
    if ("autoEnroll" in body) data.autoEnroll = Boolean(body.autoEnroll);
    if ("assignedMemberId" in body) {
      const memberId = String(body.assignedMemberId || "").trim() || null;
      if (memberId) {
        const member = await db.teamMember.findUnique({ where: { id: memberId } });
        if (!member) return NextResponse.json({ error: "Assigned team member not found" }, { status: 400 });
      }
      data.assignedMemberId = memberId;
    }

    if ("enabled" in body) {
      const enabled = Boolean(body.enabled);
      data.enabled = enabled;
      // Turning a hunter ON (or re-enabling) => hunt again immediately and
      // clear any auto-pause bookkeeping (failure streak starts fresh).
      if (enabled && !existing.enabled) {
        data.nextRunAt = new Date();
        data.autoPaused = false;
        data.consecutiveFailures = 0;
      }
      if (!enabled) data.nextRunAt = null;
    }

    const config = await db.hunterConfig.update({ where: { id }, data });
    return NextResponse.json({ config });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to update hunter" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const { id } = await params;
    await db.hunterConfig.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to delete hunter" }, { status: 500 });
  }
}
