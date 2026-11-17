import { db } from "@/lib/db";
import ZAI from "z-ai-web-dev-sdk";

/**
 * Multi-provider AI router with automatic fallback.
 *
 * Order (first available wins, next on failure):
 *  1. glm-sdk  - built-in z-ai-web-dev-sdk (works with no key in this environment)
 *  2. glm      - Zhipu BigModel API      (settings.glmApiKey)     model glm-4-flash (free tier)
 *  3. gemini   - Google AI Studio        (settings.geminiApiKey)  model gemini-2.0-flash (free tier)
 *  4. nvidia   - build.nvidia.com        (settings.nvidiaApiKey)  model llama-3.3-70b-instruct (free tier)
 *  5. claude   - Anthropic               (settings.claudeApiKey)  model claude-3-5-haiku
 *
 * Every call has a timeout; a failing/dead provider never blocks the chain.
 */

export interface AiMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface AiRouteResult {
  ok: boolean;
  content: string;
  provider: string;
  tried: string[];
  errors: string[];
}

const TIMEOUT_MS = 45_000;

async function postJson(url: string, headers: Record<string, string>, payload: unknown): Promise<{ ok: boolean; status: number; json: unknown; text: string }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      // non-JSON response body
    }
    return { ok: res.ok, status: res.status, json, text };
  } catch (e) {
    return { ok: false, status: 0, json: null, text: e instanceof Error ? e.message : "request failed" };
  }
}

/* ---------------- Provider: built-in SDK (GLM powered, no key) ---------------- */

async function callSdk(messages: AiMessage[]): Promise<string> {
  const zai = await ZAI.create();
  const completion = await zai.chat.completions.create({
    messages: messages.map((m, i) => ({
      role: m.role === "system" && i === 0 ? "assistant" : m.role,
      content: m.content,
    })),
    thinking: { type: "disabled" },
  });
  const content =
    completion?.choices?.[0]?.message?.content ??
    completion?.choices?.[0]?.message?.reasoning_content ??
    "";
  if (!content) throw new Error("SDK returned empty content");
  return content;
}

/* ---------------- Provider: Zhipu GLM (open.bigmodel.cn) ---------------- */

async function callGlm(key: string, messages: AiMessage[]): Promise<string> {
  const res = await postJson(
    "https://open.bigmodel.cn/api/paas/v4/chat/completions",
    { Authorization: `Bearer ${key}` },
    { model: "glm-4-flash", messages, temperature: 0.4, max_tokens: 2048 }
  );
  const content = (res.json as never as { choices?: { message?: { content?: string } }[] })?.choices?.[0]?.message?.content;
  if (!res.ok || !content) throw new Error(`GLM HTTP ${res.status}: ${res.text.slice(0, 140)}`);
  return content;
}

/* ---------------- Provider: Google Gemini ---------------- */

function toGeminiContents(messages: AiMessage[]) {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n") || undefined;
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
  return { system, contents };
}

async function callGemini(key: string, messages: AiMessage[]): Promise<string> {
  const { system, contents } = toGeminiContents(messages);
  const res = await postJson(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`,
    {},
    {
      contents,
      ...(system ? { system_instruction: { parts: [{ text: system }] } } : {}),
      generationConfig: { temperature: 0.4, maxOutputTokens: 2048 },
    }
  );
  const content = (res.json as never as { candidates?: { content?: { parts?: { text?: string }[] } }[] })?.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || "")
    .join("");
  if (!res.ok || !content) throw new Error(`Gemini HTTP ${res.status}: ${res.text.slice(0, 140)}`);
  return content;
}

/* ---------------- Provider: NVIDIA NIM (OpenAI compatible) ---------------- */

async function callNvidia(key: string, messages: AiMessage[]): Promise<string> {
  const res = await postJson(
    "https://integrate.api.nvidia.com/v1/chat/completions",
    { Authorization: `Bearer ${key}` },
    { model: "meta/llama-3.3-70b-instruct", messages, temperature: 0.4, max_tokens: 2048 }
  );
  const content = (res.json as never as { choices?: { message?: { content?: string } }[] })?.choices?.[0]?.message?.content;
  if (!res.ok || !content) throw new Error(`NVIDIA HTTP ${res.status}: ${res.text.slice(0, 140)}`);
  return content;
}

/* ---------------- Provider: Anthropic Claude ---------------- */

async function callClaude(key: string, messages: AiMessage[]): Promise<string> {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n") || undefined;
  const rest = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role === "assistant" ? ("assistant" as const) : ("user" as const), content: m.content }));
  const res = await postJson(
    "https://api.anthropic.com/v1/messages",
    { "x-api-key": key, "anthropic-version": "2023-06-01" },
    { model: "claude-3-5-haiku-20241022", max_tokens: 2048, ...(system ? { system } : {}), messages: rest }
  );
  const content = (res.json as never as { content?: { type?: string; text?: string }[] })?.content
    ?.filter((b) => b.type === "text")
    .map((b) => b.text || "")
    .join("");
  if (!res.ok || !content) throw new Error(`Claude HTTP ${res.status}: ${res.text.slice(0, 140)}`);
  return content;
}

/* ---------------- Router ---------------- */

interface ProviderCandidate {
  id: string;
  label: string;
  available: boolean;
  run: () => Promise<string>;
}

export async function aiChat(messages: AiMessage[], opts?: { temperature?: number; maxTokens?: number }): Promise<AiRouteResult> {
  const settings = await db.settings.findUnique({ where: { id: "default" } });
  void opts;

  const candidates: ProviderCandidate[] = [
    { id: "glm-sdk", label: "Built-in GLM (SDK)", available: true, run: () => callSdk(messages) },
    ...(settings?.glmApiKey
      ? [{ id: "glm", label: "GLM glm-4-flash", available: true, run: () => callGlm(settings.glmApiKey, messages) }]
      : []),
    ...(settings?.geminiApiKey
      ? [{ id: "gemini", label: "Gemini 2.0 Flash", available: true, run: () => callGemini(settings.geminiApiKey, messages) }]
      : []),
    ...(settings?.nvidiaApiKey
      ? [{ id: "nvidia", label: "NVIDIA llama-3.3-70b", available: true, run: () => callNvidia(settings.nvidiaApiKey, messages) }]
      : []),
    ...(settings?.claudeApiKey
      ? [{ id: "claude", label: "Claude 3.5 Haiku", available: true, run: () => callClaude(settings.claudeApiKey, messages) }]
      : []),
  ];

  const tried: string[] = [];
  const errors: string[] = [];
  for (const c of candidates) {
    tried.push(c.id);
    try {
      const content = await c.run();
      return { ok: true, content, provider: c.id, tried, errors };
    } catch (e) {
      errors.push(`${c.id}: ${e instanceof Error ? e.message : "failed"}`);
    }
  }
  return { ok: false, content: "", provider: "none", tried, errors };
}

/** Extract a JSON object/array from a model reply (handles ```json fences and prose). */
export function extractJson<T>(raw: string): T | null {
  if (!raw) return null;
  const cleaned = raw.replace(/```json|```/g, "").trim();
  // direct parse
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // find first { ... } or [ ... ] block
    const objMatch = cleaned.match(/\{[\s\S]*\}/);
    if (objMatch) {
      try {
        return JSON.parse(objMatch[0]) as T;
      } catch {
        // fall through
      }
    }
    const arrMatch = cleaned.match(/\[[\s\S]*\]/);
    if (arrMatch) {
      try {
        return JSON.parse(arrMatch[0]) as T;
      } catch {
        // fall through
      }
    }
  }
  return null;
}

export type { ProviderCandidate };
