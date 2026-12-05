import { db } from "@/lib/db";

/**
 * Evolution API (self-hosted WhatsApp gateway) client.
 * Text + media messages. Never throws - always returns a result object.
 */

export interface WaSendResult {
  ok: boolean;
  error?: string;
  viaApi: boolean;
}

export type WaMediaType = "image" | "video" | "document" | "audio";

export interface EvolutionSettings {
  evolutionApiUrl: string;
  evolutionApiKey: string;
  evolutionInstance: string;
}

export function waConfigured(s: Partial<EvolutionSettings> | null | undefined): boolean {
  return Boolean(s && s.evolutionApiUrl?.trim() && s.evolutionApiKey?.trim() && s.evolutionInstance?.trim());
}

export function waGateway(s: EvolutionSettings): string {
  return `${s.evolutionApiUrl.replace(/\/$/, "")}`;
}

export function normalizePhone(phone: string): string {
  let digits = phone.replace(/[^0-9]/g, "");
  // Local Indian numbers (10 digits, starting 6-9) -> add country code 91
  if (digits.length === 10 && /^[6-9]/.test(digits)) digits = `91${digits}`;
  return digits;
}

async function post(url: string, apiKey: string, payload: unknown, timeoutMs = 15_000): Promise<WaSendResult> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: apiKey },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) return { ok: true, viaApi: true };
    const text = await res.text().catch(() => "");
    return { ok: false, error: `HTTP ${res.status}${text ? `: ${text.slice(0, 180)}` : ""}`, viaApi: false };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Request failed", viaApi: false };
  }
}

/** Send a plain text WhatsApp message. */
export async function sendWaText(s: EvolutionSettings, phone: string, text: string): Promise<WaSendResult> {
  const url = `${waGateway(s)}/message/sendText/${s.evolutionInstance}`;
  return post(url, s.evolutionApiKey, { number: normalizePhone(phone), text });
}

/** Guess media type from URL extension (default: document for PDFs, image otherwise). */
export function guessMediaType(url: string): WaMediaType {
  const u = url.toLowerCase().split("?")[0];
  if (u.endsWith(".pdf") || u.endsWith(".doc") || u.endsWith(".docx") || u.endsWith(".xls") || u.endsWith(".xlsx") || u.endsWith(".csv") || u.endsWith(".zip")) return "document";
  if (u.endsWith(".mp4") || u.endsWith(".mov") || u.endsWith(".webm")) return "video";
  if (u.endsWith(".mp3") || u.endsWith(".ogg") || u.endsWith(".wav")) return "audio";
  return "image";
}

function fileNameFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const last = u.pathname.split("/").filter(Boolean).pop();
    return last || "catalog.pdf";
  } catch {
    return "catalog.pdf";
  }
}

/**
 * Send a media WhatsApp message (image/video/document/audio from a public URL).
 * Evolution API v2 uses { mediaMessage: {...} } - we try v2 first and fall back
 * to the flat v1 payload for older versions.
 */
export async function sendWaMedia(
  s: EvolutionSettings,
  phone: string,
  mediaUrl: string,
  caption?: string
): Promise<WaSendResult> {
  const type = guessMediaType(mediaUrl);
  const base = `${waGateway(s)}/message/sendMedia/${s.evolutionInstance}`;
  const name = fileNameFromUrl(mediaUrl);

  // media (up to 15MB) must be downloaded + re-uploaded by the gateway - give
  // it a generous 90s so large catalogs/PDFs never time out
  const v2 = await post(
    base,
    s.evolutionApiKey,
    {
      number: normalizePhone(phone),
      mediaMessage: {
        mediatype: type,
        media: mediaUrl,
        caption: caption || undefined,
        fileName: type === "document" ? name : undefined,
      },
    },
    90_000
  );
  if (v2.ok) return v2;

  // v1 flat payload fallback
  const v1 = await post(
    base,
    s.evolutionApiKey,
    {
      number: normalizePhone(phone),
      mediatype: type,
      media: mediaUrl,
      caption: caption || undefined,
      fileName: type === "document" ? name : undefined,
    },
    90_000
  );
  if (v1.ok) return v1;
  return { ok: false, error: v1.error || v2.error || "Media send failed", viaApi: false };
}

/** Quick connection state check. */
export async function waConnectionState(s: EvolutionSettings): Promise<{ ok: boolean; state?: string; error?: string }> {
  try {
    const res = await fetch(`${waGateway(s)}/instance/connectionState/${s.evolutionInstance}`, {
      headers: { apikey: s.evolutionApiKey },
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, state: data?.instance?.state || data?.state || "unknown" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Connection failed" };
  }
}

export async function getEvolutionSettings(): Promise<EvolutionSettings | null> {
  const s = await db.settings.findUnique({ where: { id: "default" } });
  if (!waConfigured(s)) return null;
  return s as unknown as EvolutionSettings;
}
