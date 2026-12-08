import { NextRequest, NextResponse } from "next/server";
import { readFile, stat } from "fs/promises";
import { resolveSafeAttachmentPath, MAX_UPLOAD_BYTES } from "@/lib/security";

/**
 * GET /uploads/<file> - serve runtime-uploaded media.
 *
 * Next.js in production (output: "standalone") only serves public/ files that
 * existed at BUILD time: the static handler checks the build-time manifest
 * before touching disk, so files written to public/uploads at runtime (media
 * uploads from /api/upload, inbound WhatsApp media) 404 on the production
 * server even though they exist on disk. This route reads them from disk so
 * /uploads/... media URLs resolve in every environment.
 *
 * Dev keeps working as before (the dev server reads public/ dynamically and
 * serves the file statically before this route is reached).
 *
 * Size limit: identical to /api/upload (MAX_UPLOAD_BYTES).
 * Path safety: resolveSafeAttachmentPath() pins every request inside
 * public/uploads (no traversal, no null bytes); unknown extensions get
 * application/octet-stream. The middleware matcher skips extension-terminated
 * paths, so these downloads stay reachable by gateways (Evolution API) and
 * signed-out browsers without a session.
 */

export const runtime = "nodejs";

const MAX_BYTES = MAX_UPLOAD_BYTES; // same limit as /api/upload - files in between must not 404 after upload

const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  pdf: "application/pdf",
  txt: "text/plain",
  csv: "text/csv",
  zip: "application/zip",
};

export async function GET(_req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path: segments } = await params;
  const rel = (segments || []).join("/");
  const resolved = resolveSafeAttachmentPath(`/uploads/${rel}`);
  if (!resolved) return new NextResponse("Not found", { status: 404 });

  try {
    const info = await stat(resolved);
    if (!info.isFile() || info.size <= 0 || info.size > MAX_BYTES) {
      return new NextResponse("Not found", { status: 404 });
    }
    const ext = resolved.split(".").pop()?.toLowerCase() || "";
    const mime = MIME_BY_EXT[ext] || "application/octet-stream";
    const bytes = await readFile(resolved);
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Content-Length": String(info.size),
        // immutable: filenames are random + never overwritten
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
