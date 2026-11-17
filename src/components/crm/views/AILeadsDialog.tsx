"use client";

import { useEffect, useState } from "react";
import { Download, ExternalLink, Loader2, Mail, Phone, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { apiFetch } from "@/lib/crm-client";
import type { GeneratedLead } from "@/lib/types";
import { cn } from "@/lib/utils";

const COUNT_OPTIONS = ["5", "8", "12", "20"] as const;
type CountOption = (typeof COUNT_OPTIONS)[number];
const DEFAULT_COUNT: CountOption = "8";

/** Friendly rotating status labels shown while the AI pipeline runs. */
const STATUS_STEPS = ["Thinking queries...", "Searching the web...", "Extracting leads..."];

interface GenerateResponse {
  leads?: GeneratedLead[];
  queries?: string[];
  provider?: string;
  usedSearch?: boolean;
  note?: string;
  error?: string;
}

interface ImportResponse {
  created?: number;
  autoOutreach?: number;
  note?: string;
}

function ScoreBadge({ score }: { score: number }) {
  if (score >= 80) {
    return (
      <Badge className="border-transparent bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
        Hot {score}
      </Badge>
    );
  }
  if (score >= 60) {
    return (
      <Badge className="border-transparent bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
        {score}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="border-transparent bg-muted text-muted-foreground">
      {score}
    </Badge>
  );
}

export function AILeadsDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onImported: (info: { created: number; autoOutreach: number }) => void;
}) {
  const { toast } = useToast();
  const [city, setCity] = useState("");
  const [industry, setIndustry] = useState("");
  const [hint, setHint] = useState("");
  const [count, setCount] = useState<CountOption>(DEFAULT_COUNT);
  const [generating, setGenerating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [statusIdx, setStatusIdx] = useState(0);
  const [leads, setLeads] = useState<GeneratedLead[]>([]);
  const [queries, setQueries] = useState<string[]>([]);
  const [provider, setProvider] = useState("");
  const [usedSearch, setUsedSearch] = useState(false);
  const [note, setNote] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());

  // Rotate the friendly status label while the AI works.
  useEffect(() => {
    if (!generating) return;
    setStatusIdx(0);
    const t = window.setInterval(() => setStatusIdx((i) => (i + 1) % STATUS_STEPS.length), 2600);
    return () => window.clearInterval(t);
  }, [generating]);

  const selectedLeads = leads.filter((_, i) => selected.has(i));

  function toggleLead(idx: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  }

  function selectAll() {
    setSelected(new Set(leads.map((_, i) => i)));
  }

  function deselectAll() {
    setSelected(new Set());
  }

  function resetAll() {
    setCity("");
    setIndustry("");
    setHint("");
    setCount(DEFAULT_COUNT);
    setLeads([]);
    setQueries([]);
    setProvider("");
    setUsedSearch(false);
    setNote("");
    setSelected(new Set());
  }

  async function handleGenerate() {
    setGenerating(true);
    try {
      const res = await apiFetch<GenerateResponse>("/api/leads/generate", {
        method: "POST",
        body: JSON.stringify({
          city: city.trim() || undefined,
          industry: industry.trim() || undefined,
          count: Number(count),
          hint: hint.trim() || undefined,
        }),
      });
      if (!res.leads || res.leads.length === 0) {
        throw new Error(res.error || "No leads found - try a different city or industry.");
      }
      setLeads(res.leads);
      setQueries(res.queries ?? []);
      setProvider(res.provider || "AI");
      setUsedSearch(Boolean(res.usedSearch));
      setNote(res.note ?? "");
      setSelected(new Set(res.leads.map((_, i) => i)));
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lead generation failed",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setGenerating(false);
    }
  }

  async function handleImport() {
    if (selectedLeads.length === 0) return;
    setImporting(true);
    try {
      const res = await apiFetch<ImportResponse>("/api/leads/generate", {
        method: "POST",
        body: JSON.stringify({ import: true, leads: selectedLeads }),
      });
      const created = res.created ?? selectedLeads.length;
      const autoOutreach = res.autoOutreach ?? 0;
      const bits: string[] = [];
      if (res.note) bits.push(res.note);
      else if (autoOutreach > 0)
        bits.push("Auto Outreach started - intro email + WhatsApp going out automatically.");
      toast({
        title: `${created} lead${created === 1 ? "" : "s"} imported from AI Lead Finder`,
        description: bits.join(" - ") || undefined,
      });
      onImported({ created, autoOutreach });
      resetAll();
      onOpenChange(false);
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Import failed",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setImporting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] gap-0 overflow-y-auto scrollbar-slim sm:max-w-2xl">
        <DialogHeader className="pb-2">
          <DialogTitle>AI Lead Finder</DialogTitle>
          <DialogDescription>
            AI hunts packaging-machinery buyers for Arceus India - food &amp; snack manufacturers, pharma
            packers, co-packers, dealers. Uses the provider fallback chain from Settings (GLM / Gemini /
            NVIDIA / Claude).
          </DialogDescription>
        </DialogHeader>

        {/* Search form */}
        <div className="grid grid-cols-1 gap-4 py-2 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="ai-city">City</Label>
            <Input
              id="ai-city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Jaipur, Ahmedabad, Delhi - optional"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ai-industry">Industry</Label>
            <Input
              id="ai-industry"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              placeholder="e.g. snacks, pharma, dairy, chemicals - optional"
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="ai-hint">Hint</Label>
            <Input
              id="ai-hint"
              value={hint}
              onChange={(e) => setHint(e.target.value)}
              placeholder="anything specific? e.g. spice mills with 50+ staff"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ai-count">How many leads</Label>
            <Select value={count} onValueChange={(v) => setCount(v as CountOption)}>
              <SelectTrigger id="ai-count" className="w-full" aria-label="Number of leads to generate">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {COUNT_OPTIONS.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end">
            <Button
              type="button"
              onClick={() => void handleGenerate()}
              disabled={generating || importing}
              className="h-11 w-full bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-700 sm:h-9"
              aria-label="Generate leads with AI"
            >
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {generating ? STATUS_STEPS[statusIdx] : "Generate leads"}
            </Button>
          </div>
        </div>

        {/* Results */}
        {leads.length > 0 ? (
          <div className="mt-2 space-y-3 rounded-lg border bg-muted/40 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold">
                Found {leads.length} lead{leads.length === 1 ? "" : "s"}
              </p>
              <Badge
                variant="outline"
                className="border-transparent bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300"
              >
                AI: {provider}
              </Badge>
              <Badge
                variant="outline"
                className={cn(
                  "border-transparent",
                  usedSearch
                    ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                    : "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                )}
              >
                {usedSearch ? "Live web search" : "AI knowledge - verify contacts"}
              </Badge>
              <span className="ml-auto flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={selectAll}
                  aria-label="Select all generated leads"
                  disabled={selected.size === leads.length}
                >
                  Select all
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs text-muted-foreground"
                  onClick={deselectAll}
                  aria-label="Deselect all generated leads"
                  disabled={selected.size === 0}
                >
                  Deselect all
                </Button>
              </span>
            </div>

            {note && <p className="text-xs text-muted-foreground">{note}</p>}

            {queries.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {queries.map((q) => (
                  <span
                    key={q}
                    className="rounded bg-background px-2 py-0.5 text-[11px] text-muted-foreground ring-1 ring-border"
                  >
                    {q}
                  </span>
                ))}
              </div>
            )}

            <div className="max-h-[420px] space-y-2 overflow-y-auto scrollbar-slim pr-1">
              {leads.map((l, i) => (
                <div key={`${l.name}-${i}`} className="rounded-lg border bg-card p-3">
                  <div className="flex items-start gap-3">
                    <Checkbox
                      checked={selected.has(i)}
                      onCheckedChange={() => toggleLead(i)}
                      aria-label={`Select ${l.name}`}
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold leading-tight">{l.name}</p>
                        <ScoreBadge score={l.score} />
                      </div>
                      {(l.company || l.city) && (
                        <p className="text-xs text-muted-foreground">
                          {[l.company, l.city].filter(Boolean).join(" - ")}
                        </p>
                      )}
                      {(l.industry || l.interest) && (
                        <div className="flex flex-wrap gap-1.5">
                          {l.industry && (
                            <span className="rounded bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                              {l.industry}
                            </span>
                          )}
                          {l.interest && (
                            <span className="rounded bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                              {l.interest}
                            </span>
                          )}
                        </div>
                      )}
                      {(l.email || l.phone) && (
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                          {l.email && (
                            <span className="inline-flex max-w-full items-center gap-1 text-xs text-muted-foreground">
                              <Mail className="h-3 w-3 shrink-0" />
                              <span className="truncate">{l.email}</span>
                            </span>
                          )}
                          {l.phone && (
                            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                              <Phone className="h-3 w-3 shrink-0" />
                              {l.phone}
                            </span>
                          )}
                        </div>
                      )}
                      {l.reason && <p className="text-xs text-muted-foreground">{l.reason}</p>}
                      {l.sourceUrl && (
                        <a
                          href={l.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Source
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : generating ? (
          <div className="mt-2 flex items-center gap-2 rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {STATUS_STEPS[statusIdx]}
          </div>
        ) : null}

        <DialogFooter className="pt-3">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={importing}>
            Close
          </Button>
          <Button
            type="button"
            onClick={() => void handleImport()}
            disabled={importing || generating || selectedLeads.length === 0}
            className="h-11 w-full bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-700 sm:h-9 sm:w-auto"
            aria-label={`Import ${selectedLeads.length} selected lead${selectedLeads.length === 1 ? "" : "s"}`}
          >
            {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {importing
              ? "Importing..."
              : `Import ${selectedLeads.length} selected lead${selectedLeads.length === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
