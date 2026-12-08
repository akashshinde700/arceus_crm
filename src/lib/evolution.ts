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

/**
 * A WhatsApp GROUP target (Baileys JID, e.g. "314159265@g.us"). Group JIDs
 * must reach the gateway untouched - normalizePhone would turn them into
 * digits and the send would land nowhere. wa.me deep links do not work for
 * groups either, so callers fall back to API-only delivery for them.
 */
export function isGroupJid(target: string): boolean {
  return /@g\.us$/i.test(target.trim());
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

/**
 * Refuse to send while the instance is not linked. A logged-out / removed
 * device makes every send 500 with an opaque "Connection Closed"; automations
 * (auto-outreach, campaigns, auto-replies) would keep hammering it. The state
 * is cached for 30s per instance so bulk sends cost one probe, not one each.
 * If the probe itself fails, the send is attempted as before.
 */
const STATE_TTL_MS = 30_000;
const stateCache = new Map<string, { state: string; at: number }>();

/** Link state of an instance, cached 30s; null when the gateway cannot be asked. */
export async function cachedWaState(s: EvolutionSettings): Promise<string | null> {
  const key = `${waGateway(s)}|${s.evolutionInstance}`;
  const hit = stateCache.get(key);
  if (hit && Date.now() - hit.at <= STATE_TTL_MS) return hit.state;
  const st = await waConnectionState(s);
  if (!st.ok || !st.state) return null;
  stateCache.set(key, { state: st.state, at: Date.now() });
  return st.state;
}

async function linkedError(s: EvolutionSettings): Promise<string | null> {
  const state = await cachedWaState(s);
  return !state || state === "open"
    ? null
    : `WhatsApp number "${s.evolutionInstance}" is disconnected (state: ${state}). Relink it in Settings > WhatsApp.`;
}

/** Send a plain text WhatsApp message (a phone number or a group JID). */
export async function sendWaText(s: EvolutionSettings, phone: string, text: string): Promise<WaSendResult> {
  const down = await linkedError(s);
  if (down) return { ok: false, error: down, viaApi: false };
  const url = `${waGateway(s)}/message/sendText/${s.evolutionInstance}`;
  const target = isGroupJid(phone) ? phone.trim() : normalizePhone(phone);
  return post(url, s.evolutionApiKey, { number: target, text });
}

/** Guess media type from URL extension (default: document for PDFs, image otherwise). */
export function guessMediaType(url: string): WaMediaType {
  const u = url.toLowerCase().split("?")[0];
  if (u.endsWith(".pdf") || u.endsWith(".doc") || u.endsWith(".docx") || u.endsWith(".xls") || u.endsWith(".xlsx") || u.endsWith(".csv") || u.endsWith(".zip")) return "document";
  if (u.endsWith(".mp4") || u.endsWith(".mov") || u.endsWith(".webm")) return "video";
  if (u.endsWith(".mp3") || u.endsWith(".ogg") || u.endsWith(".wav")) return "audio";
  return "image";
}

/** Best-effort MIME type for a media URL (used for ChatMessage.mediaMime so the UI can render it). */
export function mimeForMediaUrl(url: string): string | null {
  const u = url.toLowerCase().split("?")[0];
  if (u.endsWith(".png")) return "image/png";
  if (u.endsWith(".jpg") || u.endsWith(".jpeg")) return "image/jpeg";
  if (u.endsWith(".webp")) return "image/webp";
  if (u.endsWith(".gif")) return "image/gif";
  if (u.endsWith(".mp4")) return "video/mp4";
  if (u.endsWith(".webm")) return "video/webm";
  if (u.endsWith(".mov")) return "video/quicktime";
  if (u.endsWith(".mp3")) return "audio/mpeg";
  if (u.endsWith(".ogg")) return "audio/ogg";
  if (u.endsWith(".wav")) return "audio/wav";
  if (u.endsWith(".pdf")) return "application/pdf";
  if (u.endsWith(".zip")) return "application/zip";
  if (u.endsWith(".csv")) return "text/csv";
  if (u.endsWith(".txt")) return "text/plain";
  return null;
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
 * Evolution API v2 expects the FLAT payload (mediatype/media/caption at the
 * root - verified against v2.3.8, which 400s with "instance requires property
 * mediatype" on anything else). The nested { mediaMessage: {...} } shape is
 * kept as a fallback for older/other gateway builds.
 */
export async function sendWaMedia(
  s: EvolutionSettings,
  phone: string,
  mediaUrl: string,
  caption?: string
): Promise<WaSendResult> {
  const down = await linkedError(s);
  if (down) return { ok: false, error: down, viaApi: false };
  const type = guessMediaType(mediaUrl);
  const base = `${waGateway(s)}/message/sendMedia/${s.evolutionInstance}`;
  const name = fileNameFromUrl(mediaUrl);
  const target = isGroupJid(phone) ? phone.trim() : normalizePhone(phone);

  // media (up to 30MB) must be downloaded + re-uploaded by the gateway - give
  // it a generous 120s so large videos/catalogs/PDFs never time out
  const flat = await post(
    base,
    s.evolutionApiKey,
    {
      number: target,
      mediatype: type,
      media: mediaUrl,
      caption: caption || undefined,
      fileName: type === "document" ? name : undefined,
    },
    120_000
  );
  if (flat.ok) return flat;

  // nested mediaMessage payload (older Evolution builds)
  const nested = await post(
    base,
    s.evolutionApiKey,
    {
      number: target,
      mediaMessage: {
        mediatype: type,
        media: mediaUrl,
        caption: caption || undefined,
        fileName: type === "document" ? name : undefined,
      },
    },
    90_000
  );
  if (nested.ok) return nested;
  return { ok: false, error: flat.error || nested.error || "Media send failed", viaApi: false };
}

/** Quick connection state check. */
export async function waConnectionState(s: EvolutionSettings): Promise<{ ok: boolean; state?: string; error?: string }> {
  stateCache.delete(`${waGateway(s)}|${s.evolutionInstance}`);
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

/* ------------------------------------------------------------------ */
/* WhatsApp groups (fetch only - membership is managed in WhatsApp)   */
/* ------------------------------------------------------------------ */

export interface WaGroup {
  /** Group JID, e.g. "314159265@g.us" - the send target. */
  jid: string;
  /** Group name (WhatsApp calls it "subject"). */
  name: string;
  /** Participant count, 0 when the gateway did not include it. */
  participants: number;
}

function countParticipants(raw: unknown): number {
  if (!Array.isArray(raw)) return 0;
  return raw.length;
}

/**
 * Parse the /group/fetchAll answer of every known Evolution shape into
 * { jid, name, participants } rows, skipping entries without a group JID.
 * Pure function - unit tested (tests/unit/wa-groups.test.ts).
 */
export function parseWaGroups(data: unknown): WaGroup[] {
  const raw = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as { groups?: unknown }).groups)
      ? (data as { groups: unknown[] }).groups
      : [];
  const out: WaGroup[] = [];
  for (const g of raw) {
    if (!g || typeof g !== "object") continue;
    const rec = g as Record<string, unknown>;
    const jid = typeof rec.id === "string" ? rec.id : typeof rec.jid === "string" ? rec.jid : "";
    if (!isGroupJid(jid)) continue;
    const name =
      (typeof rec.subject === "string" && rec.subject.trim()) ||
      (typeof rec.name === "string" && rec.name.trim()) ||
      jid;
    out.push({ jid, name, participants: countParticipants(rec.participants) });
  }
  return out;
}

/**
 * List every WhatsApp group the instance is a member of
 * (GET /group/fetchAll/{instance}). Never throws.
 */
export async function waFetchGroups(s: EvolutionSettings): Promise<{ ok: boolean; groups: WaGroup[]; error?: string }> {
  try {
    const res = await fetch(`${waGateway(s)}/group/fetchAll/${s.evolutionInstance}`, {
      headers: { apikey: s.evolutionApiKey },
      signal: AbortSignal.timeout(20_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const text = JSON.stringify(data).slice(0, 180);
      return { ok: false, groups: [], error: `HTTP ${res.status}${text ? `: ${text}` : ""}` };
    }
    return { ok: true, groups: parseWaGroups(data) };
  } catch (e) {
    return { ok: false, groups: [], error: e instanceof Error ? e.message : "Group fetch failed" };
  }
}

export interface WaConnectResult {
  ok: boolean;
  /** data:image/png;base64,... QR to scan from WhatsApp > Linked devices */
  qr?: string;
  /** 8-char code for "Link with phone number instead" (only when a number was given) */
  pairingCode?: string;
  state?: string;
  error?: string;
}

async function getJson(url: string, apiKey: string, method = "GET", timeoutMs = 20_000) {
  const res = await fetch(url, { method, headers: { apikey: apiKey }, signal: AbortSignal.timeout(timeoutMs) });
  const data = await res.json().catch(() => ({}));
  return { res, data: data as Record<string, unknown> };
}

/** Log the instance out of WhatsApp (clears stale/removed-device credentials). */
export async function waLogout(s: EvolutionSettings): Promise<{ ok: boolean; error?: string }> {
  try {
    const { res, data } = await getJson(`${waGateway(s)}/instance/logout/${s.evolutionInstance}`, s.evolutionApiKey, "DELETE", 10_000);
    return res.ok ? { ok: true } : { ok: false, error: `HTTP ${res.status}: ${JSON.stringify(data).slice(0, 180)}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Logout failed" };
  }
}

/**
 * Start (re)linking the instance: returns a QR (and a pairing code when a
 * phone number is given). A session killed by WhatsApp ("device_removed" /
 * 401 conflict) keeps stale credentials and returns no QR - in that case the
 * instance is logged out once and connect is retried.
 */
export async function waConnect(s: EvolutionSettings, phone?: string): Promise<WaConnectResult> {
  const number = phone ? normalizePhone(phone) : "";
  const url = `${waGateway(s)}/instance/connect/${s.evolutionInstance}${number ? `?number=${number}` : ""}`;
  const pick = (d: Record<string, unknown>): WaConnectResult | null => {
    const qr = typeof d.base64 === "string" ? d.base64 : undefined;
    const pairingCode = typeof d.pairingCode === "string" ? d.pairingCode : undefined;
    return qr || pairingCode ? { ok: true, qr, pairingCode, state: "connecting" } : null;
  };
  try {
    const before = await waConnectionState(s);
    if (before.state === "open") return { ok: true, state: "open" };

    const first = await getJson(url, s.evolutionApiKey);
    const got = first.res.ok ? pick(first.data) : null;
    if (got) return got;

    await waLogout(s);
    await new Promise((r) => setTimeout(r, 2500));
    const second = await getJson(url, s.evolutionApiKey);
    const retry = second.res.ok ? pick(second.data) : null;
    if (retry) return retry;
    return { ok: false, error: `Gateway returned no QR (HTTP ${second.res.status}): ${JSON.stringify(second.data).slice(0, 180)}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Connect failed" };
  }
}

export async function getEvolutionSettings(): Promise<EvolutionSettings | null> {
  const s = await db.settings.findUnique({ where: { id: "default" } });
  if (!waConfigured(s)) return null;
  return s as unknown as EvolutionSettings;
}

/* ------------------------------------------------------------------ */
/* Instance management (one instance per team member's own number)    */
/* ------------------------------------------------------------------ */

/** Create an instance on the gateway; "already exists" counts as success. */
export async function waCreateInstance(s: EvolutionSettings): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`${waGateway(s)}/instance/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: s.evolutionApiKey },
      body: JSON.stringify({ instanceName: s.evolutionInstance, integration: "WHATSAPP-BAILEYS", qrcode: false }),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text().catch(() => "");
    if (res.ok || /already in use|already exists/i.test(text)) return { ok: true };
    return { ok: false, error: `HTTP ${res.status}: ${text.slice(0, 180)}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Create instance failed" };
  }
}

/** Remove an instance from the gateway (logs it out first). */
export async function waDeleteInstance(s: EvolutionSettings): Promise<{ ok: boolean; error?: string }> {
  await waLogout(s);
  try {
    const { res, data } = await getJson(`${waGateway(s)}/instance/delete/${s.evolutionInstance}`, s.evolutionApiKey, "DELETE", 15_000);
    stateCache.delete(`${waGateway(s)}|${s.evolutionInstance}`);
    return res.ok || res.status === 404 ? { ok: true } : { ok: false, error: `HTTP ${res.status}: ${JSON.stringify(data).slice(0, 180)}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Delete instance failed" };
  }
}

/**
 * Point the instance's webhook at the CRM. byEvents MUST stay false: with it
 * on, Evolution appends "/<event>" to the URL, which lands inside the
 * ?token= query value and every inbound message is rejected with 401.
 * base64 on so inbound media arrives decrypted (WhatsApp's own media URLs
 * are encrypted and unusable).
 */
export async function waSetWebhook(s: EvolutionSettings, url: string): Promise<{ ok: boolean; error?: string }> {
  const events = ["MESSAGES_UPSERT", "CONNECTION_UPDATE"];
  const target = `${waGateway(s)}/webhook/set/${s.evolutionInstance}`;
  const nested = await post(target, s.evolutionApiKey, { webhook: { enabled: true, url, byEvents: false, base64: true, events } });
  if (nested.ok) return { ok: true };
  // older v2 builds take the flat shape
  const flat = await post(target, s.evolutionApiKey, { enabled: true, url, webhookByEvents: false, webhookBase64: true, events });
  return flat.ok ? { ok: true } : { ok: false, error: nested.error || flat.error };
}
