import { db } from "@/lib/db";
import ZAI from "z-ai-web-dev-sdk";

/**
 * Multi-provider AI router with automatic fallback.
 *
 * Order (first available wins, next on failure) - USER KEYS FIRST:
 *  1. glm      - Zhipu BigModel API      (settings.glmApiKey)    model settings.glmModel (default glm-4-flash)
 *  2. claude   - Anthropic               (settings.claudeApiKey) model settings.claudeModel (default claude-haiku-5-5)
 *  3. openrouter - openrouter.ai         (settings.openrouterApiKey) free ":free" models
 *  4. gemini   - Google AI Studio        (settings.geminiApiKey) model gemini-2.0-flash (free tier)
 *  5. nvidia   - build.nvidia.com        (settings.nvidiaApiKey) nemotron-3-ultra, then nemotron-3.5-super (free tier)
 *  6. glm-sdk  - built-in z-ai-web-dev-sdk (always-on final fallback, no key needed)
 *
 * Every call has a timeout; a failing/dead provider never blocks the chain.
 * Interactive callers (chat, drafts, reply suggestions) also pass a total
 * time budget so the user gets an answer or a clear error instead of a hang.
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
// Never start a provider with less time than this left in the budget.
const MIN_PROVIDER_MS = 4_000;

export interface AiChatOptions {
  temperature?: number;
  maxTokens?: number;
  /** Total time for the whole fallback chain (default: no limit). */
  budgetMs?: number;
  /** Most time one provider may take (default 120s). */
  perProviderMs?: number;
}

/** Bounded settings for screens where a person is waiting for the answer. */
export const INTERACTIVE_AI: Pick<AiChatOptions, "budgetMs" | "perProviderMs"> = {
  budgetMs: 90_000,
  perProviderMs: 45_000,
};

function msLeft(deadline: number): number {
  return Math.max(1_000, deadline - Date.now());
}

async function postJson(url: string, headers: Record<string, string>, payload: unknown, deadline: number): Promise<{ ok: boolean; status: number; json: unknown; text: string }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(msLeft(deadline)),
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
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return { ok: false, status: 0, json: null, text: timedOut ? "timed out" : e instanceof Error ? e.message : "request failed" };
  }
}

/** Reject when the deadline passes (for the SDK, which takes no abort signal). */
function withDeadline<T>(work: Promise<T>, deadline: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timed out")), msLeft(deadline));
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/* ---------------- Provider: built-in SDK (GLM powered, no key) ---------------- */

async function callSdk(messages: AiMessage[], deadline: number): Promise<string> {
  const zai = await withDeadline(ZAI.create(), deadline);
  const completion = await withDeadline(zai.chat.completions.create({
    model: "glm-4.5-flash",
    messages: messages.map((m, i) => ({
      role: m.role === "system" && i === 0 ? "assistant" : m.role,
      content: m.content,
    })),
    thinking: { type: "disabled" },
  }), deadline);
  const content =
    completion?.choices?.[0]?.message?.content ??
    completion?.choices?.[0]?.message?.reasoning_content ??
    "";
  if (!content) throw new Error("SDK returned empty content");
  return content;
}

/* ---------------- Provider: Zhipu GLM (api.z.ai / open.bigmodel.cn) ---------------- */

async function callGlm(key: string, model: string, messages: AiMessage[], maxTokens: number, deadline: number): Promise<string> {
  // z.ai keys are "<id>.<secret>"; bigmodel.cn keys are plain hex
  const base = key.includes(".") ? "https://api.z.ai/api/paas/v4" : "https://open.bigmodel.cn/api/paas/v4";
  const res = await postJson(
    `${base}/chat/completions`,
    { Authorization: `Bearer ${key}` },
    // thinking disabled: glm-4.5-* are reasoning models; without this they
    // burn minutes + max_tokens on hidden reasoning_content and time out.
    { model, messages, temperature: 0.4, max_tokens: maxTokens, thinking: { type: "disabled" } },
    deadline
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

async function callGemini(key: string, messages: AiMessage[], maxTokens: number, deadline: number): Promise<string> {
  const { system, contents } = toGeminiContents(messages);
  const res = await postJson(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`,
    {},
    {
      contents,
      ...(system ? { system_instruction: { parts: [{ text: system }] } } : {}),
      generationConfig: { temperature: 0.4, maxOutputTokens: maxTokens },
    },
    deadline
  );
  const content = (res.json as never as { candidates?: { content?: { parts?: { text?: string }[] } }[] })?.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || "")
    .join("");
  if (!res.ok || !content) throw new Error(`Gemini HTTP ${res.status}: ${res.text.slice(0, 140)}`);
  return content;
}

/* ---------------- Provider: NVIDIA NIM (OpenAI compatible) ---------------- */

// Live NIM chat models, best first (measured 2026-12-07 on a CRM question:
// nemotron-3-ultra ~8s, nemotron-3.5-super ~1.5s). mistral-large-4.1 took
// 50s+ per answer, so chat timed out before it replied; llama-3.3-70b and the
// other older ids are end-of-life (HTTP 410).
export const NVIDIA_MODELS = ["nvidia/nemotron-3-ultra-550b-a55b", "nvidia/nemotron-3.5-super-vl-120b-a12b"] as const;
// The larger model gets at most this long, so the fast one still has time.
const NVIDIA_PRIMARY_MS = 30_000;

/**
 * Remove a reasoning model's thinking from its answer. Some models put it in
 * the reply as <think>...</think>; a reply that is only unfinished thinking
 * (cut off by max_tokens) is no answer at all.
 */
export function stripReasoning(text: string): string {
  let out = text.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const close = out.toLowerCase().lastIndexOf("</think>");
  if (close !== -1) out = out.slice(close + "</think>".length);
  if (/^\s*<think>/i.test(out)) return "";
  return out.trim();
}

async function callNvidia(key: string, messages: AiMessage[], maxTokens: number, deadline: number): Promise<string> {
  let lastErr = "";
  for (const [i, model] of NVIDIA_MODELS.entries()) {
    const now = Date.now();
    let until = deadline;
    if (i < NVIDIA_MODELS.length - 1) {
      const share = Math.min(NVIDIA_PRIMARY_MS, deadline - now - MIN_PROVIDER_MS);
      // not enough time for both: go straight to the fast model
      if (share < MIN_PROVIDER_MS) continue;
      until = now + share;
    }
    const res = await postJson(
      "https://integrate.api.nvidia.com/v1/chat/completions",
      { Authorization: `Bearer ${key}` },
      // Nemotron models think before answering; with thinking on they spend
      // all of max_tokens on hidden reasoning and return an empty answer.
      {
        model,
        messages,
        temperature: 0.4,
        max_tokens: maxTokens,
        chat_template_kwargs: { enable_thinking: false, thinking: false },
      },
      until
    );
    const raw = (res.json as never as { choices?: { message?: { content?: string } }[] })?.choices?.[0]?.message?.content;
    const content = stripReasoning(raw ?? "");
    if (res.ok && content) return content;
    lastErr = `NVIDIA ${model.split("/").pop()} HTTP ${res.status}: ${res.text.slice(0, 120)}`;
    // a bad key will not work for the other model either
    if (res.status === 401 || res.status === 403) break;
  }
  throw new Error(lastErr || "NVIDIA: no time left");
}

/* ---------------- Provider: OpenRouter (free ":free" models) ---------------- */

// OpenRouter's free catalogue rotates; if the configured model is dead or
// rate-limited we retry one known-free fallback before giving up.
const OPENROUTER_FREE_FALLBACKS = [
  "nvidia/nemotron-3.5-lightning:free",
  "baidu/ernie-5.5-flash-preview:free",
  "~recursive/flint-latest:free",
];

async function callOpenrouter(key: string, model: string, messages: AiMessage[], maxTokens: number, deadline: number): Promise<string> {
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
      { model: m, messages, temperature: 0.4, max_tokens: maxTokens },
      deadline
    );
    const raw = (res.json as never as { choices?: { message?: { content?: string } }[] })?.choices?.[0]?.message?.content;
    // free models are often reasoning models: never show their thinking
    const content = stripReasoning(raw ?? "");
    if (res.ok && content) return content;
    lastErr = `OpenRouter ${m} HTTP ${res.status}: ${res.text.slice(0, 120)}`;
    // auth/rejection errors will not improve by switching models; a timeout
    // has used up this provider's time
    if (res.status === 401 || res.status === 403 || res.status === 0) break;
  }
  throw new Error(lastErr || "OpenRouter failed");
}

/* ---------------- Provider: Anthropic Claude ---------------- */

/** Current fast, low-cost Claude model. */
export const DEFAULT_CLAUDE_MODEL = "claude-haiku-5-5";

// Claude models Anthropic has retired: requests for them fail, so a saved
// setting that still names one is moved to the current Haiku.
const RETIRED_CLAUDE_MODELS = [
  /^claude-(2|3|instant)/,
  /^claude-(opus|sonnet)-4(-0)?(-\d{8})?$/,
  /^claude-opus-4-1(-\d{8})?$/,
  /^claude-sonnet-4-5(-\d{8})?$/,
];

export function resolveClaudeModel(configured?: string | null): string {
  const model = (configured ?? "").trim();
  if (!model || RETIRED_CLAUDE_MODELS.some((re) => re.test(model))) return DEFAULT_CLAUDE_MODEL;
  return model;
}

async function callClaude(key: string, model: string, messages: AiMessage[], maxTokens: number, deadline: number): Promise<string> {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n") || undefined;
  const rest = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role === "assistant" ? ("assistant" as const) : ("user" as const), content: m.content }));
  // The conversation must start with the user (saved chat history can begin
  // with an assistant reply) and end with the user (current models reject a
  // trailing assistant turn).
  while (rest.length && rest[0].role === "assistant") rest.shift();
  if (!rest.length || rest[rest.length - 1].role !== "user") throw new Error("Claude: conversation must end with a user message");
  const res = await postJson(
    "https://api.anthropic.com/v1/messages",
    { "x-api-key": key, "anthropic-version": "2023-06-01" },
    // current models think before answering and that counts toward
    // max_tokens, so leave room for it even when the reply is short
    { model, max_tokens: Math.max(maxTokens, 1024), ...(system ? { system } : {}), messages: rest },
    deadline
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
  run: (deadline: number) => Promise<string>;
}

export async function aiChat(messages: AiMessage[], opts?: AiChatOptions): Promise<AiRouteResult> {
  const started = Date.now();
  const budgetMs = opts?.budgetMs && opts.budgetMs > 0 ? opts.budgetMs : Infinity;
  const perProviderMs = opts?.perProviderMs && opts.perProviderMs > 0 ? opts.perProviderMs : TIMEOUT_MS;
  const settings = await db.settings.findUnique({ where: { id: "default" } });
  const maxTokens = Math.max(256, Math.min(8192, Number(opts?.maxTokens) || 2048));
  const glmModel = settings?.glmModel?.trim() || "glm-4-flash";
  const claudeModel = resolveClaudeModel(settings?.claudeModel);
  const openrouterModel = settings?.openrouterModel?.trim() || "nvidia/nemotron-3.5-lightning:free";

  const candidates: ProviderCandidate[] = [
    ...(settings?.glmApiKey
      ? [{ id: "glm", label: `GLM ${glmModel}`, available: true, run: (d: number) => callGlm(settings.glmApiKey, glmModel, messages, maxTokens, d) }]
      : []),
    ...(settings?.claudeApiKey
      ? [{ id: "claude", label: `Claude ${claudeModel.replace(/-\d{8}$/, "")}`, available: true, run: (d: number) => callClaude(settings.claudeApiKey, claudeModel, messages, maxTokens, d) }]
      : []),
    ...(settings?.openrouterApiKey
      ? [{ id: "openrouter", label: `OpenRouter ${openrouterModel.split("/").pop()}`, available: true, run: (d: number) => callOpenrouter(settings.openrouterApiKey, openrouterModel, messages, maxTokens, d) }]
      : []),
    ...(settings?.geminiApiKey
      ? [{ id: "gemini", label: "Gemini 2.0 Flash", available: true, run: (d: number) => callGemini(settings.geminiApiKey, messages, maxTokens, d) }]
      : []),
    ...(settings?.nvidiaApiKey
      ? [{ id: "nvidia", label: "NVIDIA nemotron-3-ultra", available: true, run: (d: number) => callNvidia(settings.nvidiaApiKey, messages, maxTokens, d) }]
      : []),
    { id: "glm-sdk", label: "Built-in GLM (SDK)", available: true, run: (d: number) => callSdk(messages, d) },
  ];

  const tried: string[] = [];
  const errors: string[] = [];
  for (const c of candidates) {
    const left = budgetMs - (Date.now() - started);
    if (left < MIN_PROVIDER_MS) {
      errors.push(`${c.id}: skipped - no time left`);
      break;
    }
    tried.push(c.id);
    try {
      const content = await c.run(Date.now() + Math.min(perProviderMs, left));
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
