"use client";

import { useEffect, useState } from "react";
import { Loader2, MessageCircle, Unlink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiFetch } from "@/lib/crm-client";

interface WaLinkResult {
  ok: boolean;
  state?: string;
  qr?: string;
  pairingCode?: string;
  error?: string;
}

/**
 * Link status + (re)link flow (QR or pairing code) for one WhatsApp number.
 * `endpoint` answers GET { state }, POST { phone? } -> { qr?, pairingCode? }
 * and, when `allowUnlink`, DELETE. Polls while a code is shown until "open".
 *
 *  - /api/whatsapp/connection -> the shared company number (Settings)
 *  - /api/whatsapp/me         -> the signed-in member's own number
 */
export function WaLinkPanel({
  endpoint,
  title = "WhatsApp link status:",
  allowUnlink = false,
  onStateChange,
}: {
  endpoint: string;
  title?: string;
  allowUnlink?: boolean;
  /** told every time the link state is read (e.g. "open" once the QR is scanned) */
  onStateChange?: (state: string) => void;
}) {
  const [state, setState] = useState<string | null>(null);
  const [stateError, setStateError] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [linking, setLinking] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [link, setLink] = useState<WaLinkResult | null>(null);

  const refresh = async () => {
    try {
      const r = await apiFetch<{ state: string; error?: string }>(endpoint);
      setState(r.state);
      setStateError(r.error || null);
      onStateChange?.(r.state);
      return r.state;
    } catch {
      setState("unknown");
      onStateChange?.("unknown");
      return "unknown";
    }
  };

  // refresh() only reads from the network; every setState inside it happens after an
  // await, never synchronously in the effect body. The polling effect below reuses it.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- false positive for async fetch-then-setState; documented above
    void refresh();
  }, [endpoint]);

  // While a QR / pairing code is on screen, poll until the phone links it.
  useEffect(() => {
    if (!link?.qr && !link?.pairingCode) return;
    let tries = 0;
    const t = setInterval(async () => {
      tries += 1;
      const s = await refresh();
      if (s === "open" || tries >= 40) {
        clearInterval(t);
        if (s === "open") setLink(null);
      }
    }, 4000);
    return () => clearInterval(t);
  }, [link]);

  const startLink = async () => {
    setLinking(true);
    setLink(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone.trim() || undefined }),
        signal: AbortSignal.timeout(60_000),
      });
      const data = (await res.json().catch(() => ({}))) as WaLinkResult;
      setLink(res.ok ? data : { ok: false, error: data.error || `HTTP ${res.status}` });
      if (data.state) setState(data.state);
    } catch (e) {
      setLink({ ok: false, error: e instanceof Error ? e.message : "Link failed" });
    } finally {
      setLinking(false);
    }
  };

  const unlink = async () => {
    if (!window.confirm("Unlink this WhatsApp number from the CRM? Messages will go out from the company number instead.")) return;
    setUnlinking(true);
    try {
      await apiFetch(endpoint, { method: "DELETE" });
      setLink(null);
      await refresh();
    } finally {
      setUnlinking(false);
    }
  };

  const open = state === "open";
  const notConfigured = state === "not_configured";
  const notLinked = state === "not_linked";

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{title}</span>
        {state === null ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : open ? (
          <Badge className="border-transparent bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
            Connected
          </Badge>
        ) : (
          <Badge className="border-transparent bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
            {notConfigured ? "Not available" : notLinked ? "Not linked" : `Disconnected (${state})`}
          </Badge>
        )}
        <Button variant="ghost" size="sm" onClick={() => void refresh()}>
          Refresh
        </Button>
        {allowUnlink && open && (
          <Button variant="ghost" size="sm" className="text-rose-600" onClick={() => void unlink()} disabled={unlinking}>
            {unlinking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unlink className="h-4 w-4" />}
            Unlink
          </Button>
        )}
      </div>

      {notConfigured && stateError && <p className="text-xs text-muted-foreground">{stateError}</p>}

      {!open && !notConfigured && state !== null && (
        <>
          <p className="text-xs text-muted-foreground">
            {notLinked
              ? "Link your WhatsApp so your leads get messages from your own number and their replies land in your inbox."
              : "Messages cannot go out on this number until it is linked again."}{" "}
            Optionally enter the WhatsApp number to also get a pairing code (WhatsApp &gt; Linked devices &gt; Link a
            device &gt; Link with phone number instead).
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="max-w-[220px]"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="WhatsApp number (optional)"
              inputMode="tel"
            />
            <Button onClick={startLink} disabled={linking}>
              {linking ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
              {link?.qr || link?.pairingCode ? "Get new code" : notLinked ? "Link my WhatsApp" : "Relink WhatsApp"}
            </Button>
          </div>
        </>
      )}

      {link && !link.ok && (
        <p className="text-xs font-medium text-rose-600 dark:text-rose-400" role="alert">
          {link.error || "Link failed"}
        </p>
      )}
      {link?.pairingCode && (
        <p className="text-sm">
          Pairing code: <span className="font-mono text-lg font-semibold tracking-widest">{link.pairingCode}</span>
        </p>
      )}
      {link?.qr && (
        <div className="space-y-1">
          <img src={link.qr} alt="WhatsApp link QR code" className="h-56 w-56 rounded border bg-white p-2" />
          <p className="text-xs text-muted-foreground">
            Scan from WhatsApp &gt; Linked devices &gt; Link a device. Codes expire in about a minute - click
            &quot;Get new code&quot; if it stops working. This panel updates automatically once linked.
          </p>
        </div>
      )}
    </div>
  );
}
