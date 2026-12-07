"use client";

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { apiFetch, useApi } from "@/lib/crm-client";
import { cn } from "@/lib/utils";
import type { Contact } from "@/lib/types";
import { useCrmStore } from "@/lib/store";
import { TEMP_META, TempBadge } from "@/components/crm/shared";
import type { LeadTemp } from "@/lib/lead-temp";

/** Callers (non-admins) only ever see and message their own leads. */
function useOwnerScope(): string {
  const isAdmin = useCrmStore((s) => s.isAdmin);
  return isAdmin ? "" : "&assignedTo=me";
}

const PICKABLE_TEMPS: LeadTemp[] = ["HOT", "WARM", "COLD", "CUSTOMER"];

/** Max recipients per campaign - keep in sync with POST /api/campaigns. */
export const MAX_RECIPIENTS = 500;

export type AudienceMode = "all" | "filter" | "selected";

const MODES: { id: AudienceMode; label: string }[] = [
  { id: "all", label: "All leads" },
  { id: "filter", label: "Filter" },
  { id: "selected", label: "Select contacts" },
];

export type BulkChannel = "EMAIL" | "WHATSAPP";

/** Statuses a bulk send may target (LOST = Not Interested is never included). */
export const SENDABLE_STATUSES = ["NEW", "CONTACTED", "QUALIFIED", "CUSTOMER"];

/**
 * Live count of leads a bulk send would reach, computed on the server over
 * ALL leads (not just the newest page the browser has loaded).
 */
export function useAudienceCount(
  channel: BulkChannel,
  filters: { statuses?: string[]; source?: string; tag?: string } | null
): number | null {
  const scope = useOwnerScope();
  const q = new URLSearchParams({ summary: "1", eligible: channel });
  if (filters?.statuses?.length) q.set("status", filters.statuses.join(","));
  if (filters?.source && filters.source !== "all") q.set("source", filters.source);
  if (filters?.tag?.trim()) q.set("tag", filters.tag.trim());
  // an empty status list means "nothing selected" -> zero, no request
  const skip = !filters || (filters.statuses && filters.statuses.length === 0);
  const res = useApi<{ total: number }>(skip ? null : `/api/contacts?${q.toString()}${scope}`, []);
  if (skip) return 0;
  return res.data?.total ?? null;
}

export function AudienceModeTabs({ value, onChange }: { value: AudienceMode; onChange: (m: AudienceMode) => void }) {
  return (
    <div role="tablist" aria-label="Audience" className="inline-flex rounded-lg border bg-muted/40 p-0.5">
      {MODES.map((m) => (
        <button
          key={m.id}
          type="button"
          role="tab"
          aria-selected={value === m.id}
          onClick={() => onChange(m.id)}
          className={cn(
            "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
            value === m.id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}

const VISIBLE_ROWS = 200;

/**
 * Searchable checklist of leads a bulk send can reach. Search runs on the
 * server over every lead; "Select all matching" adds every match up to the
 * recipient cap.
 */
export function ContactPicker({
  channel,
  selectedIds,
  onChange,
}: {
  channel: BulkChannel;
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}) {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [temp, setTemp] = useState<LeadTemp | "ALL">("ALL");
  const scope = useOwnerScope();
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);

  useEffect(() => {
    const t = setTimeout(() => setQuery(input.trim()), 300);
    return () => clearTimeout(t);
  }, [input]);

  const base = `/api/contacts?eligible=${channel}${query ? `&search=${encodeURIComponent(query)}` : ""}${
    temp !== "ALL" ? `&temp=${temp}` : ""
  }${scope}`;
  const rows = useApi<Contact[]>(`${base}&limit=${VISIBLE_ROWS}`, []);
  const count = useApi<{ total: number; byTemp?: Record<string, number> }>(`${base}&summary=1`, []);
  const matches = rows.data ?? [];
  const total = count.data?.total ?? matches.length;

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange([...next]);
  };

  const selectAllMatching = async () => {
    setAdding(true);
    try {
      const all = await apiFetch<Contact[]>(`${base}&limit=${MAX_RECIPIENTS}`);
      const next = new Set(selected);
      for (const c of all) {
        if (next.size >= MAX_RECIPIENTS) break;
        next.add(c.id);
      }
      onChange([...next]);
    } finally {
      setAdding(false);
    }
  };

  const clearMatching = () => {
    if (!query) return onChange([]);
    const drop = new Set(matches.map((c) => c.id));
    onChange(selectedIds.filter((id) => !drop.has(id)));
  };

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={scope ? "Search your leads: name, company, phone, city, tag..." : "Search all leads: name, company, phone, city, tag..."}
          className="pl-8"
          aria-label="Search leads to select"
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by lead type">
        {(["ALL", ...PICKABLE_TEMPS] as const).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={temp === t}
            onClick={() => setTemp(t)}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-medium transition-colors",
              temp === t ? "border-foreground/30 bg-accent" : "bg-card hover:bg-accent/60"
            )}
          >
            {t === "ALL" ? "All types" : <TempBadge temp={t} className="px-1.5 py-0 text-[10px]" />}
            {t !== "ALL" && count.data?.byTemp && <span className="tabular-nums">{count.data.byTemp[t] ?? 0}</span>}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-muted-foreground">
        {TEMP_META.DEAD.label} leads are never listed here - WhatsApp/email to them is blocked.
      </p>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium tabular-nums">{selectedIds.length} selected</span>
        <span className="text-muted-foreground">- {total} matching</span>
        <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => void selectAllMatching()} disabled={total === 0 || adding}>
          {adding ? "Adding..." : `Select all matching${total > MAX_RECIPIENTS ? ` (first ${MAX_RECIPIENTS})` : ""}`}
        </Button>
        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={clearMatching} disabled={selectedIds.length === 0}>
          {query ? "Unselect shown" : "Clear all"}
        </Button>
      </div>
      <ul className="scrollbar-slim max-h-64 divide-y overflow-y-auto rounded-lg border" aria-label="Leads" aria-busy={rows.loading}>
        {matches.map((c) => {
          const on = selected.has(c.id);
          const id = `pick-${c.id}`;
          return (
            <li key={c.id}>
              <label htmlFor={id} className="flex cursor-pointer items-center gap-2.5 px-3 py-2 hover:bg-accent/50">
                <Checkbox id={id} checked={on} onCheckedChange={() => toggle(c.id)} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-medium">{c.name}</span>
                    <TempBadge contact={c} className="shrink-0 px-1.5 py-0 text-[10px]" />
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[c.company, channel === "EMAIL" ? c.email : c.phone, c.city].filter(Boolean).join(" - ")}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
        {!rows.loading && matches.length === 0 && (
          <li className="px-3 py-6 text-center text-xs text-muted-foreground">No leads match.</li>
        )}
        {total > matches.length && (
          <li className="px-3 py-2 text-center text-xs text-muted-foreground">
            Showing {matches.length} of {total} - search to narrow, or use &quot;Select all matching&quot;.
          </li>
        )}
      </ul>
    </div>
  );
}
