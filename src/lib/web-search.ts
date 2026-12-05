import ZAI from "z-ai-web-dev-sdk";
import { db } from "@/lib/db";
import { extractJson } from "@/lib/ai-router";
import { stealthBrowserHeaders } from "@/lib/security";

/**
 * Shared web search used by every scraper/enrichment path.
 *
 * 1. GLM `web_search` tool (chat/completions with tools) - real web-grounded
 *    results via the user's glmApiKey. Reliable from any server (this is what
 *    makes hunting work on the VPS, where plain scraping endpoints 403).
 * 2. z.ai SDK `functions.invoke("web_search")` - works only when the
 *    configured baseUrl actually hosts the functions gateway (currently 404s).
 * 3. DuckDuckGo HTML endpoint - free, no API key; often blocked on datacenter IPs.
 *
 * Never throws; returns [] when everything fails.
 */

export interface WebSearchItem {
  url: string;
  name: string;
  snippet: string;
  host_name: string;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripTags(s: string): string {
  return decodeEntities(s.replace(/<[^>]+>/g, " "));
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** DuckDuckGo HTML endpoint - no key needed. */
async function ddgSearch(query: string, num: number): Promise<WebSearchItem[]> {
  const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
    headers: stealthBrowserHeaders("https://duckduckgo.com/"),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) return [];
  const html = await res.text();

  const items: WebSearchItem[] = [];
  const blocks = html.split('result__a"');
  for (let i = 1; i < blocks.length && items.length < num; i++) {
    const block = blocks[i];
    const hrefMatch = block.match(/href="([^"]+)"/);
    if (!hrefMatch) continue;
    let url = hrefMatch[1].replace(/&amp;/g, "&");
    const uddg = url.match(/uddg=([^&]+)/);
    if (uddg) url = decodeURIComponent(uddg[1]);
    if (!/^https?:\/\//i.test(url)) continue;

    const titleMatch = block.match(/>([\s\S]*?)<\/a>/);
    const name = titleMatch ? stripTags(titleMatch[1]) : "";

    const snipMatch = block.match(/result__snippet[^>]*>([\s\S]*?)<\/a>/);
    const snippet = snipMatch ? stripTags(snipMatch[1]).slice(0, 400) : "";

    if (!name && !snippet) continue;
    items.push({ url, name: name || hostOf(url), snippet, host_name: hostOf(url) });
  }
  return items;
}

let sdkDeadUntil = 0;
const SDK_COOLDOWN_MS = 10 * 60_000;

/** GLM web_search cooldown (short: the tool is paid/free-tier metered, not dead). */
let glmSearchDeadUntil = 0;
const GLM_SEARCH_COOLDOWN_MS = 60_000;

interface GlmSearchItem {
  name?: string;
  url?: string;
  snippet?: string;
}

/**
 * GLM `web_search` tool - ask the model to search the web and return a JSON
 * array of results. Real, fresh, web-grounded; works from any host (no bot
 * walls). Uses the glmApiKey stored in Settings (same key as the AI router).
 */
async function glmSearch(query: string, num: number): Promise<WebSearchItem[]> {
  if (Date.now() < glmSearchDeadUntil) return [];
  let key = "";
  let model = "glm-4-flash";
  let base = "https://api.z.ai/api/paas/v4";
  try {
    const settings = await db.settings.findUnique({ where: { id: "default" } });
    key = (settings?.glmApiKey || "").trim();
    model = (settings?.glmModel || "").trim() || "glm-4-flash";
    if (!key) return [];
    // z.ai keys are "<id>.<secret>"; bigmodel.cn keys are plain hex
    base = key.includes(".") ? "https://api.z.ai/api/paas/v4" : "https://open.bigmodel.cn/api/paas/v4";
  } catch {
    return [];
  }

  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "user",
            content:
              `Search the web for: ${query}\n\n` +
              `Return ONLY a JSON array (no prose, no markdown fences) of the ${num} most relevant results, each as ` +
              `{"name": "<page or business title>", "url": "<full https URL>", "snippet": "<1-2 sentences; include any contact details (phone/email/address) visible on the page>"}.`,
          },
        ],
        tools: [{ type: "web_search", web_search: { search_result: true } }],
        thinking: { type: "disabled" },
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) {
      glmSearchDeadUntil = Date.now() + GLM_SEARCH_COOLDOWN_MS;
      return [];
    }
    const json = (await res.json().catch(() => null)) as
      | { choices?: { message?: { content?: string; reasoning_content?: string } }[] }
      | null;
    const content = json?.choices?.[0]?.message?.content || json?.choices?.[0]?.message?.reasoning_content || "";
    const parsed = extractJson<GlmSearchItem[]>(content);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      glmSearchDeadUntil = Date.now() + GLM_SEARCH_COOLDOWN_MS;
      return [];
    }
    const items: WebSearchItem[] = [];
    for (const it of parsed) {
      if (!it?.url || !/^https?:\/\//i.test(it.url)) continue;
      const url = String(it.url).trim();
      items.push({
        url,
        name: String(it.name || "").slice(0, 200) || hostOf(url),
        snippet: String(it.snippet || "").slice(0, 400),
        host_name: hostOf(url),
      });
      if (items.length >= num) break;
    }
    return items;
  } catch {
    glmSearchDeadUntil = Date.now() + GLM_SEARCH_COOLDOWN_MS;
    return [];
  }
}

export async function webSearch(query: string, num = 8): Promise<WebSearchItem[]> {
  // 1. GLM web_search tool - the reliable primary on servers
  try {
    const glm = await glmSearch(query, num);
    if (glm.length) return glm;
  } catch {
    // fall through
  }

  // 2. z.ai SDK functions gateway (currently 404 - kept for compatibility)
  if (Date.now() >= sdkDeadUntil) {
    try {
      const zai = await ZAI.create();
      const result = await zai.functions.invoke("web_search", { query, num });
      const items = (result || []).map((r) => ({
        url: r.url || "",
        name: r.name || "",
        snippet: r.snippet || "",
        host_name: r.host_name || hostOf(r.url || ""),
      }));
      if (items.length) return items;
      sdkDeadUntil = Date.now() + SDK_COOLDOWN_MS;
    } catch {
      sdkDeadUntil = Date.now() + SDK_COOLDOWN_MS;
    }
  }

  // 3. DuckDuckGo HTML endpoint - free last resort (often blocked on VPS IPs)
  try {
    return await ddgSearch(query, num);
  } catch {
    return [];
  }
}
