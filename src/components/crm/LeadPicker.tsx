"use client";

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TempBadge } from "@/components/crm/shared";
import { useApi } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
import type { Contact } from "@/lib/types";

export type PickedLead = Pick<Contact, "id" | "name"> &
  Partial<Pick<Contact, "company" | "phone" | "status" | "score" | "doNotContact" | "assignedToId">>;

/**
 * Pick a lead by typing: the search runs on the server, so every lead can be
 * found (not just the newest few hundred). Callers search their own leads,
 * admins everyone's. The currently chosen lead always stays in the list so the
 * box shows its name while editing.
 */
export function LeadPicker({
  id,
  value,
  onChange,
  current,
  noneValue = "NONE",
  noneLabel = "No contact",
}: {
  id?: string;
  value: string;
  onChange: (id: string, lead: PickedLead | null) => void;
  /** The lead already linked (when editing), shown even if not in the results. */
  current?: PickedLead | null;
  noneValue?: string;
  noneLabel?: string;
}) {
  const isAdmin = useCrmStore((s) => s.isAdmin);
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setSearch(input.trim()), 300);
    return () => clearTimeout(t);
  }, [input]);

  const url = `/api/contacts?limit=30&sort=temp${search ? `&search=${encodeURIComponent(search)}` : ""}${isAdmin ? "" : "&assignedTo=me"}`;
  const { data, loading } = useApi<Contact[]>(url);
  const [picked, setPicked] = useState<PickedLead | null>(null);

  const options = useMemo(() => {
    const list: PickedLead[] = [...(data ?? [])];
    for (const keep of [picked, current]) {
      if (keep && keep.id === value && !list.some((c) => c.id === keep.id)) list.unshift(keep);
    }
    return list;
  }, [data, picked, current, value]);

  return (
    <div className="grid grid-cols-1 gap-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={isAdmin ? "Search all leads: name, company, phone..." : "Search your leads: name, company, phone..."}
          aria-label="Search leads"
          className="pl-8"
        />
      </div>
      <Select
        value={value}
        onValueChange={(v) => {
          const lead = options.find((c) => c.id === v) ?? null;
          setPicked(lead);
          onChange(v, lead);
        }}
      >
        <SelectTrigger id={id} className="w-full" aria-label="Select lead">
          <SelectValue placeholder={loading ? "Searching..." : "Choose a lead"} />
        </SelectTrigger>
        <SelectContent className="max-h-72">
          <SelectItem value={noneValue}>{noneLabel}</SelectItem>
          {options.length === 0 ? (
            <div className="px-2 py-3 text-xs text-muted-foreground">
              {loading ? "Searching..." : search ? `No leads match "${search}".` : "No leads yet."}
            </div>
          ) : (
            options.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                <span className="flex min-w-0 items-center gap-2">
                  {c.status ? <TempBadge contact={{ status: c.status, score: c.score, doNotContact: c.doNotContact }} className="shrink-0" /> : null}
                  <span className="truncate">
                    {c.name}
                    {c.company ? ` - ${c.company}` : ""}
                    {c.phone ? ` - ${c.phone}` : ""}
                  </span>
                </span>
              </SelectItem>
            ))
          )}
        </SelectContent>
      </Select>
      {!search && (data?.length ?? 0) >= 30 && (
        <p className="text-[11px] text-muted-foreground">Showing 30 leads, hottest first. Type to find any lead.</p>
      )}
    </div>
  );
}
