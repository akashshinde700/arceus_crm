import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActor } from "@/lib/admin";
import { clientIp, consumeHourlyQuota } from "@/lib/rate-limit";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { safeExtForMime, MAX_UPLOAD_BYTES } from "@/lib/security";

/**
 * Media upload endpoint - powers media on WhatsApp, Email and Bulk campaigns.
 * POST multipart/form-data { file }
 * Stores the file in public/uploads and registers it in the MediaAsset library.
 */

export const runtime = "nodejs";

const MAX_BYTES = MAX_UPLOAD_BYTES; // keep in sync with MediaPicker + next.config proxyClientMaxBodySize + /uploads/...

function sanitizeBaseName(name: string): string {
  const stem = name.replace(/\.[^.]+$/, "");
  return stem
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(-60) || "file";
}

export async function POST(req: NextRequest) {
  // uploads consume shared disk - signed-in users only, with an hourly cap for members
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to upload files." }, { status: 403 });
  }
  if (!actor.isAdmin) {
    const quota = consumeHourlyQuota(`upload:${actor.userId ?? clientIp(req)}`, 120);
    if (!quota.allowed) {
      return NextResponse.json({ error: "Too many uploads. Try again later." }, { status: 429, headers: { "Retry-After": String(quota.retryAfterSec) } });
    }
  }
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file provided (field name: file)" }, { status: 400 });
    }
    if (file.size === 0) {
      return NextResponse.json({ error: "File is empty" }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: `File too large (max ${Math.round(MAX_BYTES / 1024 / 1024)}MB)` }, { status: 413 });
    }
    const mime = (file.type || "").split(";")[0].trim().toLowerCase();
    const ext = safeExtForMime(mime);
    if (!ext) {
      return NextResponse.json({ error: `Unsupported or unsafe file type: ${mime || "unknown"}` }, { status: 415 });
    }

    const dir = path.join(process.cwd(), "public", "uploads");
    await mkdir(dir, { recursive: true });

    const safe = sanitizeBaseName(file.name || "file");
    const stored = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${safe}.${ext}`;
    const bytes = Buffer.from(await file.arrayBuffer());
    await writeFile(path.join(dir, stored), bytes);

    const url = `/uploads/${stored}`;
    const asset = await db.mediaAsset.create({
      data: {
        filename: stored,
        original: (file.name || "file").slice(0, 120),
        mime,
        size: file.size,
        url,
      },
    });

    return NextResponse.json({ asset, url, name: asset.original, size: asset.size, mime }, { status: 201 });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Upload failed" }, { status: 500 });
  }
}
