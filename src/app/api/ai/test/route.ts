import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { aiChat } from "@/lib/ai-router";

/**
 * Probe the AI fallback chain (GLM -> Claude -> OpenRouter -> Gemini -> NVIDIA
 * -> built-in SDK) with a one-line connectivity question.
 *
 * 200 = a provider answered (returns which one), 502 = all failed.
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const res = await aiChat(
    [
      { role: "system", content: "You are the Arceus CRM connectivity probe. Answer in one short line." },
      { role: "user", content: "Connectivity check - reply with exactly: AI online" },
    ],
    // a probe should answer fast: skip a provider that hangs
    { maxTokens: 64, budgetMs: 60_000, perProviderMs: 25_000 }
  );

  if (res.ok) {
    return NextResponse.json({
      ok: true,
      provider: res.provider,
      reply: res.content,
      tried: res.tried,
      note: "The fallback chain is answering.",
    });
  }

  return NextResponse.json(
    {
      ok: false,
      provider: "none",
      tried: res.tried,
      error: res.errors[res.errors.length - 1] || "All providers failed",
      hint: "Save at least one provider API key in AI settings (or rely on the built-in SDK fallback) and try again.",
    },
    { status: 502 }
  );
}
