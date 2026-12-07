"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { Contact } from "@/lib/types";

/** Max recipients per campaign - keep in sync with POST /api/campaigns. */
export const MAX_RECIPIENTS = 500;

export type AudienceMode = "all" | "filter" | "selected";

const MODES: { id: AudienceMode; label: string }[] = [
  { id: "all", label: "All leads" },
  { id: "filter", label: "Filter" },
  { id: "selected", label: "Select contacts" },
];

/** Leads a bulk send may reach on this channel (never Not-Interested / do-not-contact). */
export function eligibleFor(contacts: Contact[], channel: "EMAIL" | "WHATSAPP"): Contact[] {
  return contacts.filter((c) => {
    if (c.doNotContact || c.status === "LOST") return false;
    return channel === "EMAIL" ? Boolean(c.email?.includes("@")) : Boolean(c.phone);
  });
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
 * Searchable checklist of eligible leads. "Select all matching" adds every
 * lead matching the search (up to the recipient cap); only the first 200
 * matches are rendered so 15k-lead workspaces stay fast.
 */
export function ContactPicker({
  contacts,
  selectedIds,
  onChange,
}: {
  contacts: Contact[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) =>
      [c.name, c.company, c.phone, c.email, c.city, c.tags].some((v) => v?.toLowerCase().includes(q))
    );
  }, [contacts, query]);

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange([...next]);
  };

  const selectAllMatching = () => {
    const next = new Set(selected);
    for (const c of matches) {
      if (next.size >= MAX_RECIPIENTS) break;
      next.add(c.id);
    }
    onChange([...next]);
  };

  const clearMatching = () => {
    if (!query.trim()) return onChange([]);
    const drop = new Set(matches.map((c) => c.id));
    onChange(selectedIds.filter((id) => !drop.has(id)));
  };

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, company, phone, city, tag..."
          className="pl-8"
          aria-label="Search leads to select"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium tabular-nums">{selectedIds.length} selected</span>
        <span className="text-muted-foreground">- {matches.length} matching</span>
        <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={selectAllMatching} disabled={matches.length === 0}>
          Select all matching{matches.length > MAX_RECIPIENTS ? ` (first ${MAX_RECIPIENTS})` : ""}
        </Button>
        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={clearMatching} disabled={selectedIds.length === 0}>
          {query.trim() ? "Unselect matching" : "Clear all"}
        </Button>
      </div>
      <ul className="scrollbar-slim max-h-64 divide-y overflow-y-auto rounded-lg border" aria-label="Leads">
        {matches.slice(0, VISIBLE_ROWS).map((c) => {
          const on = selected.has(c.id);
          const id = `pick-${c.id}`;
          return (
            <li key={c.id}>
              <label htmlFor={id} className="flex cursor-pointer items-center gap-2.5 px-3 py-2 hover:bg-accent/50">
                <Checkbox id={id} checked={on} onCheckedChange={() => toggle(c.id)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{c.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[c.company, c.phone || c.email, c.city].filter(Boolean).join(" - ")}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
        {matches.length === 0 && <li className="px-3 py-6 text-center text-xs text-muted-foreground">No leads match.</li>}
        {matches.length > VISIBLE_ROWS && (
          <li className="px-3 py-2 text-center text-xs text-muted-foreground">
            Showing {VISIBLE_ROWS} of {matches.length} - search to narrow, or use &quot;Select all matching&quot;.
          </li>
        )}
      </ul>
    </div>
  );
}
