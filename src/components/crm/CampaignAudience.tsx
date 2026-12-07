"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, History, Layers, Loader2, MessageCircle, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MAX_RECIPIENTS, type BulkChannel } from "@/components/crm/AudiencePicker";
export { LeadTypeChips } from "@/components/crm/shared";
import { WaLinkPanel } from "@/components/crm/WaLinkPanel";
import { useApi } from "@/lib/crm-client";
import type { CategoryFilter } from "@/lib/lead-category";
import { useCrmStore } from "@/lib/store";
import type { TeamMember } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * Building blocks of a bulk campaign (WhatsApp bulk dialog + Campaigns page):
 *   SenderCard     which WhatsApp number it goes out from (the starter's own)
 *   OwnerSelect    admins: All leads / My leads / one person's / Unassigned
 *   LeadTypeChips  (from shared) Fresh AI ... Long term planning
 *   GroupList      groups of 400 with the campaigns each one got (lib/lead-groups)
 */

/** Who a filter-mode bulk send targets. Callers always use scope "me". */
export interface AudienceFilter {
  scope: string; // ALL | me | UNASSIGNED | team member id
  categories: CategoryFilter[];
  groupNo: number | null;
}

export function defaultAudience(isAdmin: boolean): AudienceFilter {
  return { scope: isAdmin ? "ALL" : "me", categories: [], groupNo: null };
}

/** /api/contacts query string for the leads a send on `channel` would reach. */
export function audienceQuery(channel: BulkChannel, a: AudienceFilter, extra?: Record<string, string>): string {
  const q = new URLSearchParams({ eligible: channel });
  if (a.scope !== "ALL") q.set("assignedTo", a.scope);
  if (a.categories.length) q.set("category", a.categories.join(","));
  if (a.groupNo) q.set(a.scope === "ALL" ? "group" : "ownerGroup", String(a.groupNo));
  for (const [k, v] of Object.entries(extra ?? {})) if (v) q.set(k, v);
  return q.toString();
}

/** Live count (+ per-type counts for the chips) of an audience, from the server. */
export function useAudienceSummary(channel: BulkChannel, a: AudienceFilter | null, extra?: Record<string, string>) {
  const url = a ? `/api/contacts?summary=1&${audienceQuery(channel, a, extra)}` : null;
  const res = useApi<{ total: number; byCategory?: Record<string, number> }>(url, []);
  return {
    total: a ? (res.loading ? null : res.data?.total ?? null) : 0,
    byCategory: res.data?.byCategory,
    error: res.error,
  };
}

/* ---------------- Sending number ---------------- */

interface MyWhatsApp {
  configured: boolean;
  state: string;
  instance?: string;
  error?: string;
}

/**
 * Shows the number the campaign goes out from and, when it is not usable,
 * the link panel (QR) right here. `onReady(ready, label)` tells the parent
 * whether a WhatsApp campaign can start.
 */
export function SenderCard({ onReady, className }: { onReady?: (ready: boolean, label: string) => void; className?: string }) {
  const isAdmin = useCrmStore((s) => s.isAdmin);
  const me = useApi<MyWhatsApp>("/api/whatsapp/me", []);
  const [live, setLive] = useState<string | null>(null);
  const state = live ?? me.data?.state ?? null;
  const noOwnNumber = state === "not_linked" || state === "not_configured";

  const ready = state === "open" || (isAdmin && noOwnNumber);
  const label = state === "open" ? "Your own WhatsApp number" : "Company WhatsApp number";
  useEffect(() => {
    onReady?.(state !== null && ready, label);
  }, [onReady, state, ready, label]);

  if (state === null) {
    return (
      <div className={cn("flex items-center gap-2 rounded-lg border p-3 text-sm text-muted-foreground", className)}>
        <Loader2 className="h-4 w-4 animate-spin" /> Checking your WhatsApp number...
      </div>
    );
  }

  return (
    <div className={cn("space-y-3", className)}>
      {state === "open" ? (
        <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm dark:border-emerald-500/30 dark:bg-emerald-500/10">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <div>
            <p className="font-semibold text-emerald-800 dark:text-emerald-300">Sends from your own WhatsApp number</p>
            <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80">
              Connected. Replies come to your phone and your Inbox. One campaign at a time per number - a second one waits its turn.
            </p>
          </div>
        </div>
      ) : isAdmin && noOwnNumber ? (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-500/30 dark:bg-amber-500/10">
          <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold text-amber-800 dark:text-amber-300">Sends from the company WhatsApp number</p>
            <p className="text-xs text-amber-800/80 dark:text-amber-300/80">
              You have not linked your own number. Link it below to send from your number instead.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm dark:border-rose-500/30 dark:bg-rose-500/10" role="alert">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div>
            <p className="font-semibold text-rose-800 dark:text-rose-300">
              {noOwnNumber ? "Link your WhatsApp number first" : "Your WhatsApp number is disconnected"}
            </p>
            <p className="text-xs text-rose-800/80 dark:text-rose-300/80">
              {me.data?.error ||
                (noOwnNumber
                  ? "Campaigns go out from your own number. Scan the QR code below with WhatsApp on your phone (Linked devices)."
                  : "Scan the QR code below again (WhatsApp > Linked devices), then continue.")}
            </p>
          </div>
        </div>
      )}
      {me.data?.configured !== false && state !== "open" && (
        <div className="rounded-lg border p-3">
          <WaLinkPanel endpoint="/api/whatsapp/me" title="My WhatsApp:" onStateChange={setLive} />
        </div>
      )}
    </div>
  );
}

/* ---------------- Whose leads (admins) ---------------- */

export function OwnerSelect({
  channel,
  value,
  onChange,
  id = "aud-owner",
}: {
  channel: BulkChannel;
  value: string;
  onChange: (scope: string) => void;
  id?: string;
}) {
  const isAdmin = useCrmStore((s) => s.isAdmin);
  const meId = useCrmStore((s) => s.currentUserId);
  const team = useApi<TeamMember[]>(isAdmin ? "/api/team" : null, []);
  const counts = useApi<{ total: number; byOwner?: Record<string, number> }>(isAdmin ? `/api/contacts?summary=1&eligible=${channel}` : null, []);
  if (!isAdmin) return null;
  const byOwner = counts.data?.byOwner ?? {};
  const n = (v?: number) => (v === undefined ? "" : ` (${v.toLocaleString("en-IN")})`);
  const members = (team.data ?? [])
    .filter((m) => m.id !== meId && (m.active || (byOwner[m.id] ?? 0) > 0))
    .sort((a, b) => (byOwner[b.id] ?? 0) - (byOwner[a.id] ?? 0));
  const myName = team.data?.find((m) => m.id === meId)?.name;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>Whose leads</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full sm:w-80">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-72">
          <SelectItem value="ALL">All leads{n(counts.data?.total)}</SelectItem>
          {meId && (
            <SelectItem value={meId}>
              My leads{myName ? ` - ${myName}` : ""}
              {n(byOwner[meId] ?? 0)}
            </SelectItem>
          )}
          {members.map((m) => (
            <SelectItem key={m.id} value={m.id}>
              {m.name}
              {n(byOwner[m.id] ?? 0)}
            </SelectItem>
          ))}
          {(byOwner.UNASSIGNED ?? 0) > 0 && <SelectItem value="UNASSIGNED">Unassigned{n(byOwner.UNASSIGNED)}</SelectItem>}
        </SelectContent>
      </Select>
    </div>
  );
}

/* ---------------- Groups of 400 ---------------- */

export interface GroupCampaign {
  id: string;
  name: string;
  status: string;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  replies: number;
  audienceLabel?: string | null;
  createdAt: string;
  completedAt?: string | null;
  createdBy?: { id: string; name: string; color?: string | null } | null;
}

export interface LeadGroup {
  no: number;
  leads: number;
  ready: number;
  room: number;
  campaignCount: number;
  campaigns: GroupCampaign[];
  unsent: number | null;
}

export interface LeadGroupsData {
  scope: string;
  scopeLabel: string;
  channel: BulkChannel;
  groupSize: number;
  totals: { leads: number; ready: number; groups: number };
  next: number | null;
  groups: LeadGroup[];
}

/** Groups of a scope; `extra` = optional status / source / tag narrowing (Campaigns page Filter mode). */
export function useLeadGroups(
  channel: BulkChannel,
  scope: string,
  categories: CategoryFilter[],
  enabled = true,
  deps: unknown[] = [],
  extra?: Record<string, string>
) {
  const q = new URLSearchParams({ channel, scope });
  if (categories.length) q.set("category", categories.join(","));
  for (const [k, v] of Object.entries(extra ?? {})) if (v) q.set(k, v);
  return useApi<LeadGroupsData>(enabled ? `/api/lead-groups?${q.toString()}` : null, deps);
}

/** `value`, but only after it stopped changing for `ms` (typing in a filter box). */
export function useDebouncedValue<T>(value: T, ms = 400): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

const STATE_WORD: Record<string, string> = { RUNNING: "sending now", PAUSED: "paused", CANCELLED: "cancelled" };

/** One campaign in a group's history: name, when, who, how far. */
export function CampaignLine({ c, className }: { c: GroupCampaign; className?: string }) {
  return (
    <span className={cn("min-w-0", className)}>
      <span className="font-medium text-foreground">&ldquo;{c.name}&rdquo;</span> - {when(c.createdAt)}
      {c.createdBy ? ` - by ${c.createdBy.name}` : ""} - {c.sent}/{c.total} sent
      {STATE_WORD[c.status] ? ` (${STATE_WORD[c.status]})` : ""}
    </span>
  );
}

/**
 * Groups of a scope. With `onPick` it is a radio list (choose one group to
 * send to); with `onUse` an overview with a Use button per group.
 */
export function GroupList({
  data,
  loading,
  value,
  onPick,
  onUse,
  wholeCount,
  className,
}: {
  data: LeadGroupsData | null;
  loading?: boolean;
  value?: number | null;
  onPick?: (groupNo: number | null) => void;
  onUse?: (groupNo: number) => void;
  /** leads in the whole audience (no group) - shown as the first option when picking */
  wholeCount?: number | null;
  className?: string;
}) {
  if (!data) {
    return (
      <div className={cn("flex items-center gap-2 rounded-lg border p-3 text-xs text-muted-foreground", className)}>
        {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Layers className="h-3.5 w-3.5" />}
        {loading ? "Loading groups..." : "No groups yet."}
      </div>
    );
  }
  const picking = Boolean(onPick);
  const tooMany = (wholeCount ?? 0) > MAX_RECIPIENTS;
  const selected = data.groups.find((g) => g.no === value) ?? null;

  return (
    <div className={cn("space-y-2", className)}>
      <ul
        role={picking ? "radiogroup" : undefined}
        aria-label={picking ? "Lead group" : "Lead groups"}
        className="scrollbar-slim max-h-72 divide-y overflow-y-auto rounded-lg border"
      >
        {picking && (
          <li>
            <button
              type="button"
              role="radio"
              aria-checked={!value}
              disabled={tooMany}
              onClick={() => onPick?.(null)}
              className={cn("flex w-full items-start gap-2.5 px-3 py-2.5 text-left hover:bg-accent/50", !value && "bg-accent/60")}
            >
              <Radio on={!value} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">No group - everyone matching</span>
                <span className={cn("block text-[11px]", tooMany ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
                  {wholeCount === null || wholeCount === undefined
                    ? "Counting..."
                    : tooMany
                      ? `${wholeCount.toLocaleString("en-IN")} leads - more than ${MAX_RECIPIENTS}, pick a group below`
                      : `${wholeCount.toLocaleString("en-IN")} leads`}
                </span>
              </span>
            </button>
          </li>
        )}
        {data.groups.length === 0 && <li className="px-3 py-4 text-center text-xs text-muted-foreground">No leads in groups yet.</li>}
        {data.groups.map((g) => {
          const last = g.campaigns[0];
          const isNext = data.next === g.no;
          const body = (
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-semibold">Group {g.no}</span>
                {isNext && (
                  <Badge className="border-transparent bg-emerald-600 px-1.5 py-0 text-[10px] text-white hover:bg-emerald-600">Next</Badge>
                )}
                <span className="ml-auto text-xs tabular-nums">
                  <span className="font-semibold">{g.ready.toLocaleString("en-IN")}</span>
                  <span className="text-muted-foreground"> ready</span>
                </span>
              </span>
              <span className="block text-[11px] text-muted-foreground">
                {g.leads}/{data.groupSize} leads{g.room > 0 ? ` - ${g.room} free (new leads join here)` : ""}
                {g.campaignCount > 1 ? ` - ${g.campaignCount} campaigns` : ""}
              </span>
              <span className="block text-[11px] text-muted-foreground">
                {last ? (
                  <>
                    Last: <CampaignLine c={last} />
                  </>
                ) : (
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">Never sent</span>
                )}
              </span>
              {g.unsent ? (
                <span className="block text-[11px] font-medium text-amber-700 dark:text-amber-400">
                  {g.unsent} lead{g.unsent === 1 ? "" : "s"} did not get the last campaign (joined later or skipped)
                </span>
              ) : null}
            </span>
          );
          return (
            <li key={g.no}>
              {picking ? (
                <button
                  type="button"
                  role="radio"
                  aria-checked={value === g.no}
                  aria-label={`Group ${g.no}, ${g.ready} ready${last ? "" : ", never sent"}`}
                  disabled={g.ready === 0}
                  onClick={() => onPick?.(g.no)}
                  className={cn(
                    "flex w-full items-start gap-2.5 px-3 py-2.5 text-left hover:bg-accent/50 disabled:cursor-not-allowed disabled:opacity-50",
                    value === g.no && "bg-accent/60"
                  )}
                >
                  <Radio on={value === g.no} />
                  {body}
                </button>
              ) : (
                <div className="flex items-start gap-2.5 px-3 py-2.5">
                  {body}
                  {onUse && (
                    <Button type="button" size="sm" variant="outline" className="h-7 shrink-0 px-2 text-xs" disabled={g.ready === 0} onClick={() => onUse(g.no)}>
                      Use
                    </Button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {picking && selected && selected.campaigns.length > 0 && (
        <div className="rounded-lg border bg-muted/30 p-2.5 text-[11px] text-muted-foreground">
          <p className="mb-1 flex items-center gap-1 font-semibold text-foreground">
            <History className="h-3.5 w-3.5" /> Group {selected.no} history ({selected.campaignCount})
          </p>
          <ul className="space-y-0.5">
            {selected.campaigns.map((c) => (
              <li key={c.id}>
                <CampaignLine c={c} />
                {c.audienceLabel ? <span className="block pl-2 text-[10px]">{c.audienceLabel}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Radio({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
        on ? "border-primary" : "border-muted-foreground/40"
      )}
    >
      {on && <span className="h-2 w-2 rounded-full bg-primary" />}
    </span>
  );
}
