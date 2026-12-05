import { db } from "@/lib/db";
import ZAI from "z-ai-web-dev-sdk";

/**
 * Multi-provider AI router with automatic fallback.
 *
 * Order (first available wins, next on failure) - USER KEYS FIRST:
 *  1. glm      - Zhipu BigModel API      (settings.glmApiKey)    model settings.glmModel (default glm-4-flash)
 *  2. claude   - Anthropic               (settings.claudeApiKey) model settings.claudeModel (default claude-3-5-haiku)
 *  3. openrouter - openrouter.ai         (settings.openrouterApiKey) free ":free" models
 *  4. gemini   - Google AI Studio        (settings.geminiApiKey) model gemini-2.0-flash (free tier)
 *  5. nvidia   - build.nvidia.com        (settings.nvidiaApiKey) model mistralai/mistral-large-4-1t-a52b (free tier)
 *  6. glm-sdk  - built-in z-ai-web-dev-sdk (always-on final fallback, no key needed)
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

// 120s per provider: hunting/extraction prompts are large and reasoning
// models can take a while - a slow provider must never abort the whole chain.
const TIMEOUT_MS = 120_000;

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
    model: "glm-4.5-flash",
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

/* ---------------- Provider: Zhipu GLM (api.z.ai / open.bigmodel.cn) ---------------- */

async function callGlm(key: string, model: string, messages: AiMessage[], maxTokens: number): Promise<string> {
  // z.ai keys are "<id>.<secret>"; bigmodel.cn keys are plain hex
  const base = key.includes(".") ? "https://api.z.ai/api/paas/v4" : "https://open.bigmodel.cn/api/paas/v4";
  const res = await postJson(
    `${base}/chat/completions`,
    { Authorization: `Bearer ${key}` },
    // thinking disabled: glm-4.5-* are reasoning models; without this they
    // burn minutes + max_tokens on hidden reasoning_content and time out.
    { model, messages, temperature: 0.4, max_tokens: maxTokens, thinking: { type: "disabled" } }
  );
  const msg = (res.json as never as { choices?: { message?: { content?: string; reasoning_content?: string } }[] })?.choices?.[0]?.message;
  const content = msg?.content || msg?.reasoning_content;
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

async function callGemini(key: string, messages: AiMessage[], maxTokens: number): Promise<string> {
  const { system, contents } = toGeminiContents(messages);
  const res = await postJson(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`,
    {},
    {
      contents,
      ...(system ? { system_instruction: { parts: [{ text: system }] } } : {}),
      generationConfig: { temperature: 0.4, maxOutputTokens: maxTokens },
    }
  );
  const content = (res.json as never as { candidates?: { content?: { parts?: { text?: string }[] } }[] })?.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || "")
    .join("");
  if (!res.ok || !content) throw new Error(`Gemini HTTP ${res.status}: ${res.text.slice(0, 140)}`);
  return content;
}

/* ---------------- Provider: NVIDIA NIM (OpenAI compatible) ---------------- */

// live NIM chat model (llama-3.3-70b reached end-of-life on 2026-08-26 -> 410)
const NVIDIA_MODEL = "mistralai/mistral-large-4-1t-a52b";

async function callNvidia(key: string, messages: AiMessage[], maxTokens: number): Promise<string> {
  const res = await postJson(
    "https://integrate.api.nvidia.com/v1/chat/completions",
    { Authorization: `Bearer ${key}` },
    { model: NVIDIA_MODEL, messages, temperature: 0.4, max_tokens: maxTokens }
  );
  const content = (res.json as never as { choices?: { message?: { content?: string } }[] })?.choices?.[0]?.message?.content;
  if (!res.ok || !content) throw new Error(`NVIDIA HTTP ${res.status}: ${res.text.slice(0, 140)}`);
  return content;
}

/* ---------------- Provider: OpenRouter (free ":free" models) ---------------- */

// OpenRouter's free catalogue rotates; if the configured model is dead or
// rate-limited we retry one known-free fallback before giving up.
const OPENROUTER_FREE_FALLBACKS = [
  "nvidia/nemotron-3.5-lightning:free",
  "baidu/ernie-5.5-flash-preview:free",
  "~recursive/flint-latest:free",
];

async function callOpenrouter(key: string, model: string, messages: AiMessage[], maxTokens: number): Promise<string> {
  const models = [model, ...OPENROUTER_FREE_FALLBACKS.filter((m) => m !== model)].slice(0, 2);
  let lastErr = "";
  for (const m of models) {
    const res = await postJson(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        Authorization: `Bearer ${key}`,
        "HTTP-Referer": "https://www.arceuscrm.in",
        "X-Title": "Arceus CRM",
      },
      { model: m, messages, temperature: 0.4, max_tokens: maxTokens }
    );
    const content = (res.json as never as { choices?: { message?: { content?: string } }[] })?.choices?.[0]?.message?.content;
    if (res.ok && content) return content;
    lastErr = `OpenRouter ${m} HTTP ${res.status}: ${res.text.slice(0, 120)}`;
    // auth/rejection errors will not improve by switching models
    if (res.status === 401 || res.status === 403) break;
  }
  throw new Error(lastErr || "OpenRouter failed");
}

/* ---------------- Provider: Anthropic Claude ---------------- */

async function callClaude(key: string, model: string, messages: AiMessage[], maxTokens: number): Promise<string> {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n") || undefined;
  const rest = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role === "assistant" ? ("assistant" as const) : ("user" as const), content: m.content }));
  const res = await postJson(
    "https://api.anthropic.com/v1/messages",
    { "x-api-key": key, "anthropic-version": "2023-06-01" },
    { model, max_tokens: maxTokens, ...(system ? { system } : {}), messages: rest }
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
  const maxTokens = Math.max(256, Math.min(8192, Number(opts?.maxTokens) || 2048));
  const glmModel = settings?.glmModel?.trim() || "glm-4-flash";
  const claudeModel = settings?.claudeModel?.trim() || "claude-3-5-haiku-20241022";
  const openrouterModel = settings?.openrouterModel?.trim() || "nvidia/nemotron-3.5-lightning:free";

  const candidates: ProviderCandidate[] = [
    ...(settings?.glmApiKey
      ? [{ id: "glm", label: `GLM ${glmModel}`, available: true, run: () => callGlm(settings.glmApiKey, glmModel, messages, maxTokens) }]
      : []),
    ...(settings?.claudeApiKey
      ? [{ id: "claude", label: `Claude ${claudeModel.replace(/-\d{8}$/, "")}`, available: true, run: () => callClaude(settings.claudeApiKey, claudeModel, messages, maxTokens) }]
      : []),
    ...(settings?.openrouterApiKey
      ? [{ id: "openrouter", label: `OpenRouter ${openrouterModel.split("/").pop()}`, available: true, run: () => callOpenrouter(settings.openrouterApiKey, openrouterModel, messages, maxTokens) }]
      : []),
    ...(settings?.geminiApiKey
      ? [{ id: "gemini", label: "Gemini 2.0 Flash", available: true, run: () => callGemini(settings.geminiApiKey, messages, maxTokens) }]
      : []),
    ...(settings?.nvidiaApiKey
      ? [{ id: "nvidia", label: "NVIDIA mistral-large-4.1", available: true, run: () => callNvidia(settings.nvidiaApiKey, messages, maxTokens) }]
      : []),
    { id: "glm-sdk", label: "Built-in GLM (SDK)", available: true, run: () => callSdk(messages) },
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
