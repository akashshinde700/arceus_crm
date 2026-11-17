import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { mkdir, writeFile } from "fs/promises";
import path from "path";

/**
 * Media upload endpoint - powers media on WhatsApp, Email and Bulk campaigns.
 * POST multipart/form-data { file }
 * Stores the file in public/uploads and registers it in the MediaAsset library.
 */

export const runtime = "nodejs";

const MAX_BYTES = 15 * 1024 * 1024; // 15MB (WhatsApp media limit is 16MB)

const ALLOWED_PREFIXES = ["image/", "video/", "audio/", "application/pdf", "application/msword", "application/vnd.openxmlformats", "application/vnd.ms-excel", "application/vnd.ms-powerpoint", "application/zip", "text/csv", "text/plain"];

function sanitizeName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(-80) || "file";
}

export async function POST(req: NextRequest) {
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
    const mime = file.type || "application/octet-stream";
    if (!ALLOWED_PREFIXES.some((p) => mime.startsWith(p))) {
      return NextResponse.json({ error: `Unsupported file type: ${mime}` }, { status: 415 });
    }

    const dir = path.join(process.cwd(), "public", "uploads");
    await mkdir(dir, { recursive: true });

    const safe = sanitizeName(file.name || "file");
    const stored = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${safe}`;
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
    return NextResponse.json({ error: e instanceof Error ? e.message : "Upload failed" }, { status: 500 });
  }
}
