import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin";
import { getEvolutionSettings, waConnectionState } from "@/lib/evolution";
import { withInstance } from "@/lib/wa-instances";

/** GET -> every active member's own WhatsApp link state (admin overview). */
export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const base = await getEvolutionSettings();
  const members = await db.teamMember.findMany({
    where: { active: true },
    select: { id: true, name: true, role: true, waInstance: true },
    orderBy: { name: "asc" },
  });
  const rows = await Promise.all(
    members.map(async (m) => {
      if (!base || !m.waInstance) return { ...m, state: "not_linked" };
      const st = await waConnectionState(withInstance(base, m.waInstance));
      return { ...m, state: st.state || "unknown" };
    })
  );
  return NextResponse.json(rows);
}
