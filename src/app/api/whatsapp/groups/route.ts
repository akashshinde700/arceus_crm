import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getEvolutionSettings, waFetchGroups, cachedWaState } from "@/lib/evolution";
import { withInstance } from "@/lib/wa-instances";
import { sessionUserId } from "@/lib/auth";
import { getActor } from "@/lib/admin";

/**
 * WhatsApp GROUPS of the signed-in member's number (or the shared company
 * number when the member has not linked their own).
 *
 * GET /api/whatsapp/groups
 *   ?q=machine      -> only groups whose name or JID contains "machine"
 *   ?sort=name|largest|smallest   (default: name, A->Z)
 *
 * Read-only listing: group membership itself stays in WhatsApp; the CRM only
 * picks a target to message. Each row: { jid, name, participants }.
 */
export async function GET(req: NextRequest) {
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ ok: false, instance: null, groups: [], error: "Sign in again to list WhatsApp groups." }, { status: 403 });
  }
  const base = await getEvolutionSettings();
  if (!base) {
    return NextResponse.json({ ok: false, instance: null, groups: [], error: "Evolution API is not configured - set the URL, key and instance in Settings > WhatsApp." }, { status: 200 });
  }

  // Same routing rule as outgoing sends: the member's own number when it is
  // linked and open, otherwise the shared company number.
  let instance = base.evolutionInstance;
  const memberId = sessionUserId(req);
  if (memberId) {
    const m = await db.teamMember.findUnique({ where: { id: memberId }, select: { waInstance: true } });
    if (m?.waInstance && (await cachedWaState(withInstance(base, m.waInstance))) === "open") {
      instance = m.waInstance;
    }
  }
  const s = withInstance(base, instance);

  const res = await waFetchGroups(s);

  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim().toLowerCase();
  const sort = sp.get("sort") || "name";

  let groups = res.groups;
  if (q) {
    groups = groups.filter((g) => g.name.toLowerCase().includes(q) || g.jid.toLowerCase().includes(q));
  }
  if (sort === "largest") {
    groups = [...groups].sort((a, b) => b.participants - a.participants || a.name.localeCompare(b.name));
  } else if (sort === "smallest") {
    groups = [...groups].sort((a, b) => a.participants - b.participants || a.name.localeCompare(b.name));
  } else {
    groups = [...groups].sort((a, b) => a.name.localeCompare(b.name));
  }

  return NextResponse.json({
    ok: res.ok,
    instance,
    total: res.ok ? groups.length : undefined,
    groups,
    error: res.error,
  });
}
