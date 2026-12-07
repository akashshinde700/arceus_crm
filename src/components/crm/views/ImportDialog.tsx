"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  Facebook,
  Info,
  Loader2,
  MapPin,
  Store,
  Upload,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useCrmStore } from "@/lib/store";
import { apiFetch } from "@/lib/crm-client";
import { cn } from "@/lib/utils";

export interface ImportInfo {
  created: number;
  source: string;
  autoOutreach: number;
}

interface ImportResult {
  created: number;
  skipped?: number;
  viaApi?: boolean;
  autoOutreach?: number;
  note?: string;
}

/** Sources offered for generic CSV imports (LEAD_SOURCES minus CAMPAIGN / INDIA_MART / MANUAL). */
const CSV_SOURCES = ["GOOGLE_MAPS", "IMPORT", "WEBSITE", "REFERRAL", "TRADE_FAIR"] as const;
type CsvSource = (typeof CSV_SOURCES)[number];

const MAX_IMPORT_ROWS = 500;

function sourceLabel(source: string): string {
  return source.replace(/_/g, " ");
}

/* ---------- tiny local CSV parser (handles quoted commas + tab files) ---------- */

interface CsvRow {
  name: string;
  email?: string;
  phone?: string;
  company?: string;
  city?: string;
  website?: string;
  address?: string;
  rating?: number;
  notes?: string;
  machineInterest?: string;
}

/** Header matchers: `exact` wins first, `loose` is substring fallback (case-insensitive). */
const CSV_FIELDS: Array<{ key: keyof CsvRow; exact: string[]; loose: string[] }> = [
  { key: "name", exact: ["name", "contact name"], loose: ["contact name"] },
  { key: "email", exact: ["email", "e-mail"], loose: ["email"] },
  { key: "phone", exact: ["phone", "mobile", "phone number"], loose: ["phone", "mobile"] },
  { key: "company", exact: ["company", "company name", "business"], loose: ["company", "business"] },
  { key: "city", exact: ["city"], loose: ["city"] },
  { key: "website", exact: ["website"], loose: ["website"] },
  { key: "address", exact: ["address"], loose: ["address"] },
  { key: "rating", exact: ["rating"], loose: ["rating"] },
  { key: "notes", exact: ["notes", "message"], loose: ["notes", "message"] },
  {
    key: "machineInterest",
    exact: ["machine", "product", "requirement"],
    loose: ["machine", "product", "requirement"],
  },
];

/** Split one CSV line honouring quoted cells (commas inside quotes survive). */
function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function detectHeaderMap(headerCells: string[]): Partial<Record<keyof CsvRow, number>> {
  const map: Partial<Record<keyof CsvRow, number>> = {};
  const claimed = new Set<number>();
  // Pass 1: exact header matches win (so "Company Name" never steals "name").
  headerCells.forEach((cell, idx) => {
    const c = cell.trim().toLowerCase();
    if (!c) return;
    for (const f of CSV_FIELDS) {
      if (map[f.key] !== undefined) continue;
      if (f.exact.includes(c)) {
        map[f.key] = idx;
        claimed.add(idx);
        break;
      }
    }
  });
  // Pass 2: substring matches for what's left ("Sender Name" -> name).
  headerCells.forEach((cell, idx) => {
    if (claimed.has(idx)) return;
    const c = cell.trim().toLowerCase();
    if (!c) return;
    for (const f of CSV_FIELDS) {
      if (map[f.key] !== undefined) continue;
      if (f.loose.some((a) => c.includes(a))) {
        map[f.key] = idx;
        break;
      }
    }
  });
  return map;
}

function parseCsvRows(text: string): CsvRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const delimiterOf = (line: string) =>
    (line.match(/\t/g) || []).length > (line.match(/,/g) || []).length ? "\t" : ",";
  const delimiter = delimiterOf(lines[0]);

  let headerMap: Partial<Record<keyof CsvRow, number>> | null = null;
  let dataLines = lines;
  const firstCells = splitCsvLine(lines[0], delimiter);
  const headerHits = CSV_FIELDS.reduce(
    (n, f) => n + (firstCells.some((c) => f.exact.includes(c.trim().toLowerCase())) ? 1 : 0),
    0
  );
  if (headerHits > 0) {
    headerMap = detectHeaderMap(firstCells);
    dataLines = lines.slice(1);
  }

  const rows: CsvRow[] = [];
  for (const line of dataLines) {
    const cells = splitCsvLine(line, delimiterOf(line));
    const row: CsvRow = { name: "" };
    const assign = (key: keyof CsvRow, raw: string) => {
      const val = raw.trim();
      if (!val) return;
      if (key === "rating") {
        const n = Number(val);
        if (!Number.isNaN(n) && n > 0) row.rating = Math.min(5, Math.max(1, Math.round(n)));
      } else {
        (row as unknown as Record<string, string | number>)[key] = val;
      }
    };
    if (headerMap) {
      for (const [key, idx] of Object.entries(headerMap)) {
        if (idx === undefined) continue;
        assign(key as keyof CsvRow, cells[idx] ?? "");
      }
    } else {
      // No recognisable header: assume name, email, phone, company column order.
      assign("name", cells[0] ?? "");
      assign("email", cells[1] ?? "");
      assign("phone", cells[2] ?? "");
      assign("company", cells[3] ?? "");
    }
    if (row.name || row.company || row.email || row.phone) rows.push(row);
    if (rows.length >= MAX_IMPORT_ROWS) break;
  }
  return rows;
}

/* ---------- dialog ---------- */

export function ImportDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (info: ImportInfo) => void;
}) {
  const { toast } = useToast();
  // IndiaMART / Meta pulls use the company API keys - admin only (API enforces it)
  const isAdmin = useCrmStore((s) => s.isAdmin);
  const [indiamartCsv, setIndiamartCsv] = useState("");
  const [indiamartBusy, setIndiamartBusy] = useState(false);
  const [fetchBusy, setFetchBusy] = useState(false);
  const [metaCsv, setMetaCsv] = useState("");
  const [metaBusy, setMetaBusy] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [csvSource, setCsvSource] = useState<CsvSource>("GOOGLE_MAPS");
  const [csvBusy, setCsvBusy] = useState(false);
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);

  const csvRows = useMemo(() => parseCsvRows(csvText), [csvText]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      setOrigin(window.location.origin);
      setCopied(false);
    }, 0);
    return () => clearTimeout(t);
  }, [open]);

  function celebrate(res: ImportResult, label: string, source: string) {
    const bits: string[] = [];
    if (res.skipped) bits.push(`${res.skipped} skipped`);
    if (res.note) {
      bits.push(res.note);
    } else if ((res.autoOutreach ?? 0) > 0) {
      bits.push("Auto Outreach started - intro email + WhatsApp going out automatically.");
    } else if (res.viaApi) {
      bits.push("Fetched live from the IndiaMART API.");
    }
    toast({
      title: `${res.created} lead${res.created === 1 ? "" : "s"} imported from ${label}`,
      description: bits.join(" - ") || undefined,
    });
    onImported({ created: res.created, source, autoOutreach: res.autoOutreach ?? 0 });
  }

  function fail(err: unknown) {
    toast({
      variant: "destructive",
      title: "Import failed",
      description: err instanceof Error ? err.message : "Please try again.",
    });
  }

  async function importIndiaMartCsv() {
    if (!indiamartCsv.trim()) return;
    setIndiamartBusy(true);
    try {
      const res = await apiFetch<ImportResult>("/api/import/indiamart", {
        method: "POST",
        body: JSON.stringify({ csv: indiamartCsv }),
      });
      celebrate(res, "IndiaMART", "INDIA_MART");
      setIndiamartCsv("");
    } catch (err) {
      fail(err);
    } finally {
      setIndiamartBusy(false);
    }
  }

  async function fetchIndiaMartApi() {
    setFetchBusy(true);
    try {
      const res = await apiFetch<ImportResult>("/api/import/indiamart", {
        method: "POST",
        body: JSON.stringify({}),
      });
      celebrate(res, "IndiaMART", "INDIA_MART");
    } catch (err) {
      fail(err);
    } finally {
      setFetchBusy(false);
    }
  }

  async function importMetaCsv() {
    if (!metaCsv.trim()) return;
    setMetaBusy(true);
    try {
      const res = await apiFetch<ImportResult>("/api/import/meta", {
        method: "POST",
        body: JSON.stringify({ csv: metaCsv }),
      });
      celebrate(res, "Meta Ads", "META_ADS");
      setMetaCsv("");
    } catch (err) {
      fail(err);
    } finally {
      setMetaBusy(false);
    }
  }

  async function importCsvRows() {
    if (csvRows.length === 0) return;
    setCsvBusy(true);
    try {
      const res = await apiFetch<ImportResult>("/api/import", {
        method: "POST",
        body: JSON.stringify({ rows: csvRows, source: csvSource }),
      });
      celebrate(res, sourceLabel(csvSource), csvSource);
      setCsvText("");
    } catch (err) {
      fail(err);
    } finally {
      setCsvBusy(false);
    }
  }

  async function copyWebhookUrl() {
    try {
      await navigator.clipboard.writeText(`${origin}/api/webhooks/meta`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const textareaCls = "h-40 font-mono text-xs";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] gap-0 overflow-y-auto scrollbar-slim sm:max-w-2xl">
        <DialogHeader className="pb-2">
          <DialogTitle>Import leads</DialogTitle>
          <DialogDescription>
            Bring leads in from IndiaMART, Meta Ads or any CSV - Auto Outreach can take it from there.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue={isAdmin ? "indiamart" : "csv"} className="gap-4 pb-2">
          <TabsList className={cn("grid h-auto w-full", isAdmin ? "grid-cols-3" : "grid-cols-1")}>
            {isAdmin && (
              <TabsTrigger value="indiamart" className="h-11 sm:h-9">
                <Store className="h-4 w-4" /> IndiaMART
              </TabsTrigger>
            )}
            {isAdmin && (
              <TabsTrigger value="meta" className="h-11 sm:h-9">
                <Facebook className="h-4 w-4" /> Meta Ads
              </TabsTrigger>
            )}
            <TabsTrigger value="csv" className="h-11 sm:h-9">
              <MapPin className="h-4 w-4" /> Maps / CSV
            </TabsTrigger>
          </TabsList>

          {/* ---------------- IndiaMART ---------------- */}
          <TabsContent value="indiamart" className="mt-0 space-y-4">
            <Alert>
              <Info className="h-4 w-4" />
              <AlertTitle>Two ways to import</AlertTitle>
              <AlertDescription>
                Two ways: paste your IndiaMART Lead Manager CSV export, or save your API key in Settings
                and click Fetch. New leads are auto-enrolled into Auto Outreach (intro email + WhatsApp).
              </AlertDescription>
            </Alert>
            <div className="space-y-1.5">
              <Label htmlFor="indiamart-csv">Lead Manager CSV export</Label>
              <Textarea
                id="indiamart-csv"
                value={indiamartCsv}
                onChange={(e) => setIndiamartCsv(e.target.value)}
                className={textareaCls}
                placeholder={
                  "Sender Name, Sender Company, Sender Mobile, Sender Email, Sender City, Product Name\nRahul Gupta, Gupta Packagers, 9876543210, rahul@guptapack.in, Mumbai, Pouch Packing Machine"
                }
              />
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                className="h-11 w-full sm:h-9 sm:w-auto"
                onClick={() => void importIndiaMartCsv()}
                disabled={indiamartBusy || fetchBusy || !indiamartCsv.trim()}
              >
                {indiamartBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                {indiamartBusy ? "Importing..." : "Import CSV"}
              </Button>
              <Button
                variant="outline"
                className="h-11 w-full sm:h-9 sm:w-auto"
                onClick={() => void fetchIndiaMartApi()}
                disabled={indiamartBusy || fetchBusy}
              >
                {fetchBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                {fetchBusy ? "Fetching..." : "Fetch from IndiaMART API"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              No API key yet? Add it in Settings under Integrations, then Fetch pulls the last 7 days of
              leads directly from IndiaMART.
            </p>
          </TabsContent>

          {/* ---------------- Meta Ads ---------------- */}
          <TabsContent value="meta" className="mt-0 space-y-4">
            <Alert>
              <Info className="h-4 w-4" />
              <AlertTitle>Meta Lead Ads CSV</AlertTitle>
              <AlertDescription>
                Paste the Leads CSV exported from Meta Ads Manager (Ads Manager -&gt; Leads -&gt; Export).
                Auto-detects name/email/phone columns and custom questions.
              </AlertDescription>
            </Alert>
            <div className="space-y-1.5">
              <Label htmlFor="meta-csv">Meta Ads Manager leads CSV</Label>
              <Textarea
                id="meta-csv"
                value={metaCsv}
                onChange={(e) => setMetaCsv(e.target.value)}
                className={textareaCls}
                placeholder={
                  "Name, Email, Phone Number, Company Name, City\nAarti Nair, aarti@nirvana.in, 9123456780, Nirvana Foods, Kochi"
                }
              />
            </div>
            <Button
              className="h-11 w-full sm:h-9 sm:w-auto"
              onClick={() => void importMetaCsv()}
              disabled={metaBusy || !metaCsv.trim()}
            >
              {metaBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {metaBusy ? "Importing..." : "Import Meta leads"}
            </Button>
            <Collapsible>
              <CollapsibleTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-11 px-2 text-xs text-muted-foreground sm:h-9"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                  Real-time webhook (advanced)
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="pt-2">
                <div className="rounded-lg border bg-muted/40 p-3">
                  <p className="mb-2 text-xs font-medium text-muted-foreground">
                    Webhook URL - paste this in Meta App Dashboard -&gt; Webhooks -&gt; Leadgen
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-md bg-background px-2 py-2 font-mono text-[11px] ring-1 ring-border">
                      {origin ? `${origin}/api/webhooks/meta` : "/api/webhooks/meta"}
                    </code>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="h-9 w-9 shrink-0"
                      aria-label="Copy webhook URL"
                      onClick={() => void copyWebhookUrl()}
                    >
                      {copied ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Set the Verify Token from Settings (default: arceus-crm) in Meta App Dashboard -&gt;
                    Webhooks -&gt; Leadgen. New leadgen events then land in your CRM instantly.
                  </p>
                </div>
              </CollapsibleContent>
            </Collapsible>
          </TabsContent>

          {/* ---------------- Google Maps / generic CSV ---------------- */}
          <TabsContent value="csv" className="mt-0 space-y-4">
            <Alert>
              <Info className="h-4 w-4" />
              <AlertTitle>Any CSV works</AlertTitle>
              <AlertDescription>
                Paste rows from any CSV: name, email, phone, company, city, website, rating, notes.
              </AlertDescription>
            </Alert>
            <div className="space-y-1.5">
              <Label>Tag imported leads as</Label>
              <Select value={csvSource} onValueChange={(v) => setCsvSource(v as CsvSource)}>
                <SelectTrigger className="w-full sm:w-60" aria-label="Import source">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CSV_SOURCES.map((src) => (
                    <SelectItem key={src} value={src}>
                      {sourceLabel(src)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="csv-rows">CSV rows</Label>
              <Textarea
                id="csv-rows"
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className={textareaCls}
                placeholder={
                  "Name, Email, Phone, Company, City, Website, Rating, Notes\nSuresh Kumar, suresh@kumartraders.in, 9876501234, Kumar Traders, Coimbatore, kumartraders.in, 4.5, Wants a filling machine"
                }
              />
            </div>
            {csvRows.length > 0 && (
              <div className="rounded-lg border bg-muted/40 p-3">
                <p className="text-sm font-medium">
                  {csvRows.length} row{csvRows.length === 1 ? "" : "s"} detected
                  {csvRows.length >= MAX_IMPORT_ROWS ? " (capped at 500)" : ""}
                </p>
                <ul className="mt-2 max-h-32 space-y-1.5 overflow-y-auto scrollbar-slim">
                  {csvRows.slice(0, 5).map((r, i) => (
                    <li key={i} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-medium">{r.name || r.company}</span>
                      {r.company && r.name && <span className="text-muted-foreground">{r.company}</span>}
                      {r.phone && <span className="text-muted-foreground">{r.phone}</span>}
                      {r.email && <span className="truncate text-muted-foreground">{r.email}</span>}
                      {r.machineInterest && (
                        <span className={cn("truncate text-amber-600 dark:text-amber-400")}>
                          {r.machineInterest}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                {csvRows.length > 5 && (
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    + {csvRows.length - 5} more row{csvRows.length - 5 === 1 ? "" : "s"}
                  </p>
                )}
              </div>
            )}
            <Button
              className="h-11 w-full sm:h-9 sm:w-auto"
              onClick={() => void importCsvRows()}
              disabled={csvBusy || csvRows.length === 0}
            >
              {csvBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {csvBusy ? "Importing..." : "Import leads"}
            </Button>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
