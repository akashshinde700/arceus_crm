import ZAI from "z-ai-web-dev-sdk";

/**
 * Shared web search used by every scraper/enrichment path.
 *
 * 1. z.ai SDK `functions.invoke("web_search")` - works only when the
 *    configured baseUrl actually hosts the functions gateway.
 * 2. DuckDuckGo HTML endpoint - free, no API key, always available.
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
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      Accept: "text/html",
    },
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

export async function webSearch(query: string, num = 8): Promise<WebSearchItem[]> {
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
  try {
    return await ddgSearch(query, num);
  } catch {
    return [];
  }
}
