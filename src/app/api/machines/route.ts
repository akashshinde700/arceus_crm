import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";

/** Machinery catalog API */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const category = sp.get("category");
  const includeInactive = sp.get("all") === "1";
  const machines = await db.machine.findMany({
    where: {
      ...(category ? { category } : {}),
      ...(includeInactive ? {} : { active: true }),
    },
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });
  return NextResponse.json(machines);
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    if (!body.name?.trim()) {
      return NextResponse.json({ error: "Machine name is required" }, { status: 400 });
    }
    const machine = await db.machine.create({
      data: {
        name: body.name.trim(),
        category: body.category || "PACKING",
        description: body.description?.trim() || null,
        basePrice: body.basePrice != null && body.basePrice !== "" ? Number(body.basePrice) : null,
        active: body.active ?? true,
      },
    });
    return NextResponse.json(machine, { status: 201 });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to create machine" }, { status: 500 });
  }
}
