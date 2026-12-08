"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BadgeCheck,
  Building2,
  Download,
  ExternalLink,
  History,
  Loader2,
  Mail,
  MapPin,
  Package,
  Phone,
  Radar,
  RefreshCw,
  Sparkles,
  UserPlus,
  X,
} from "lucide-react";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { MemberAvatar } from "@/components/crm/shared";
import { apiFetch } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
import type { ScrapeJob, ScrapedLead, TeamMember } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Preset business types tuned for packaging-machinery buyers, plus custom chips. */
const BT_PRESETS = [
  "Food & snacks manufacturers",
  "Spice mills & masala packers",
  "Bakery & confectionery units",
  "Dairy & beverage bottlers",
  "Pharma & ayurvedic units",
  "Chemical & cosmetic fillers",
  "Flour mills & atta chakki",
  "FMCG co-packers (3PL)",
  "Packaging wholesalers & dealers",
  "Hotels, restaurants & cloud kitchens",
  "Agro & poultry feed units",
  "Water & bottling plants",
];

const COUNT_OPTIONS = ["10", "15", "20", "30", "40", "50"] as const;
const SCORE_OPTIONS = [
  { value: "0", label: "Any score" },
  { value: "60", label: "60+ (warm)" },
  { value: "75", label: "75+ (hot)" },
  { value: "85", label: "85+ (best only)" },
] as const;

const COUNTRIES = [
  "India",
  "UAE",
  "Saudi Arabia",
  "USA",
  "UK",
  "Singapore",
  "Australia",
  "Canada",
  "Germany",
  "Qatar",
  "Oman",
  "Kuwait",
  "Nepal",
  "Bangladesh",
  "Sri Lanka",
  "Kenya",
  "Nigeria",
  "South Africa",
  "Indonesia",
  "Malaysia",
] as const;

const INDIAN_STATES = [
  "Andhra Pradesh", "Assam", "Bihar", "Chhattisgarh", "Delhi", "Goa", "Gujarat", "Haryana",
  "Himachal Pradesh", "Jammu & Kashmir", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh",
  "Maharashtra", "Odisha", "Punjab", "Rajasthan", "Tamil Nadu", "Telangana", "Uttar Pradesh",
  "Uttarakhand", "West Bengal",
] as const;

const LEAD_TYPE_OPTIONS = [
  { value: "ANY", label: "Any type" },
  { value: "manufacturer", label: "Manufacturer" },
  { value: "dealer", label: "Dealer" },
  { value: "distributor", label: "Distributor" },
  { value: "wholesaler", label: "Wholesaler" },
  { value: "retailer", label: "Retailer" },
  { value: "exporter", label: "Exporter" },
  { value: "service provider", label: "Service provider" },
] as const;

const SIZE_OPTIONS = [
  { value: "ANY", label: "Any size" },
  { value: "msme", label: "Micro / Small (MSME)" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
  { value: "enterprise", label: "Enterprise" },
] as const;

const STATUS_STEPS = [
  "Building search queries...",
  "Scraping the web...",
  "Extracting business data...",
  "Applying your filters...",
];

interface ScrapeResponse {
  jobId?: string;
  leads?: ScrapedLead[];
  queries?: string[];
  provider?: string;
  usedSearch?: boolean;
  droppedCount?: number;
  reliability?: {
    searchesPlanned: number;
    searchesSucceeded: number;
    extractionOk: boolean;
    usedFallback: boolean;
  };
  note?: string;
  error?: string;
}

interface ImportResponse {
  created?: number;
  autoOutreach?: number;
  note?: string;
  error?: string;
}

/** Job row + the live meta the API merges in while polling. */
type PolledScrapeJob = ScrapeJob & {
  droppedCount?: number;
  reliability?: ScrapeResponse["reliability"];
};

const POLL_INTERVAL_MS = 2500;
const POLL_MAX_ATTEMPTS = 130; // ~5.5 minutes - the background job keeps running anyway

/**
 * Poll a background scrape job until it leaves RUNNING (the scrape now runs
 * server-side exactly like the AI Hunter, so it can never time out).
 */
async function pollScrapeJob(jobId: string): Promise<PolledScrapeJob> {
  let networkBlips = 0;
  for (let attempt = 0; attempt < POLL_MAX_ATTEMPTS; attempt++) {
    try {
      const job = await apiFetch<PolledScrapeJob>(`/api/leads/scrape?id=${encodeURIComponent(jobId)}`);
      if (job.status && job.status !== "RUNNING") return job;
      networkBlips = 0;
    } catch (err) {
      // tolerate a few transient network blips mid-poll
      if (++networkBlips > 3) throw err;
    }
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
  throw new Error(
    "Scrape is still running (taking longer than 5 minutes) - it keeps going in the background; check the History tab in a minute."
  );
}

function toCsv(rows: string[][]): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          let v = (cell ?? "").replace(/\r?\n/g, " ");
          // spreadsheet formula injection guard (CWE-1236) - scraped data is
          // attacker-influenced; never let a cell become a live Excel formula
          if (/^[\s]*[=+\-@]/.test(v)) v = `'${v}`;
          return /[",;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
        })
        .join(",")
    )
    .join("\n");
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

function BusinessChip({
  label,
  active,
  onClick,
  onRemove,
}: {
  label: string;
  active?: boolean;
  onClick?: () => void;
  onRemove?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
        active
          ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
          : "bg-background text-muted-foreground hover:border-emerald-300 hover:text-emerald-700 dark:hover:text-emerald-300"
      )}
    >
      {active && <BadgeCheck className="h-3 w-3" />}
      <span className="max-w-[220px] truncate">{label}</span>
      {onRemove && (
        <span
          role="button"
          tabIndex={0}
          aria-label={`Remove ${label}`}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.stopPropagation();
              onRemove();
            }
          }}
          className="ml-0.5 rounded-full p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
        >
          <X className="h-3 w-3" />
        </span>
      )}
    </button>
  );
}

function LeadRow({
  lead,
  checked,
  onToggle,
}: {
  lead: ScrapedLead;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className={cn("rounded-lg border bg-card p-3 transition-colors", checked && "border-emerald-300 dark:border-emerald-500/40")}>
      <div className="flex items-start gap-3">
        <Checkbox checked={checked} onCheckedChange={onToggle} aria-label={`Select ${lead.name}`} className="mt-0.5" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold leading-tight">{lead.name}</p>
            <ScoreBadge score={lead.score} />
            {lead.businessType && (
              <span className="rounded bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-700 dark:bg-teal-500/10 dark:text-teal-300">
                {lead.businessType}
              </span>
            )}
          </div>
          {(lead.company || lead.contactPerson) && (
            <p className="text-xs text-muted-foreground">
              {[lead.company, lead.contactPerson ? `Contact: ${lead.contactPerson}` : ""].filter(Boolean).join(" - ")}
            </p>
          )}
          {(lead.area || lead.city || lead.district || lead.state || lead.pincode || (lead.country && lead.country !== "India")) && (
            <p className="inline-flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              <MapPin className="h-3 w-3 shrink-0" />
              {[lead.area, lead.city, lead.district, lead.state, lead.pincode ? `PIN ${lead.pincode}` : "", lead.country && lead.country !== "India" ? lead.country : ""]
                .filter(Boolean)
                .join(", ")}
            </p>
          )}
          {(lead.leadType || lead.businessSize) && (
            <div className="flex flex-wrap gap-1.5">
              {lead.leadType && (
                <span className="rounded bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-500/10 dark:text-violet-300">
                  {lead.leadType}
                </span>
              )}
              {lead.businessSize && (
                <span className="rounded bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:bg-sky-500/10 dark:text-sky-300">
                  {lead.businessSize}
                </span>
              )}
            </div>
          )}
          {(lead.email || lead.phone || lead.website) && (
            <div className="flex flex-wrap gap-x-3 gap-y-0.5">
              {lead.phone && (
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <Phone className="h-3 w-3 shrink-0" />
                  {lead.phone}
                </span>
              )}
              {lead.email && (
                <span className="inline-flex max-w-full items-center gap-1 text-xs text-muted-foreground">
                  <Mail className="h-3 w-3 shrink-0" />
                  <span className="truncate">{lead.email}</span>
                </span>
              )}
              {lead.website && (
                <a
                  href={lead.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex max-w-full items-center gap-1 text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  <ExternalLink className="h-3 w-3 shrink-0" />
                  <span className="truncate">website</span>
                </a>
              )}
            </div>
          )}
          {lead.reason && <p className="text-xs text-muted-foreground">{lead.reason}</p>}
          {lead.sourceUrl && (
            <a
              href={lead.sourceUrl}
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
  );
}

export function LeadScraperDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onImported: (info: { created: number; autoOutreach: number }) => void;
}) {
  const { toast } = useToast();
  const currentUserId = useCrmStore((s) => s.currentUserId);
  const dataVersion = useCrmStore((s) => s.dataVersion);

  const [tab, setTab] = useState("scrape");
  const [team, setTeam] = useState<TeamMember[]>([]);

  // form state
  const [businessTypes, setBusinessTypes] = useState<string[]>([]);
  const [customBt, setCustomBt] = useState("");
  const [country, setCountry] = useState<string>("India");
  const [stateName, setStateName] = useState("");
  const [district, setDistrict] = useState("");
  const [city, setCity] = useState("");
  const [area, setArea] = useState("");
  const [pincode, setPincode] = useState("");
  const [leadType, setLeadType] = useState<string>("ANY");
  const [businessSize, setBusinessSize] = useState<string>("ANY");
  const [count, setCount] = useState<string>("15");
  const [minScore, setMinScore] = useState<string>("0");
  const [hasPhone, setHasPhone] = useState(false);
  const [hasEmail, setHasEmail] = useState(false);
  const [hasWebsite, setHasWebsite] = useState(false);
  const [scrapedById, setScrapedById] = useState<string>("NONE");
  const [assignId, setAssignId] = useState<string>("NONE");

  // run state
  const [scraping, setScraping] = useState(false);
  const [importing, setImporting] = useState(false);
  const [statusIdx, setStatusIdx] = useState(0);

  // results state
  const [leads, setLeads] = useState<ScrapedLead[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [queries, setQueries] = useState<string[]>([]);
  const [usedSearch, setUsedSearch] = useState(false);
  const [note, setNote] = useState("");
  const [jobId, setJobId] = useState<string | null>(null);

  // history state
  const [history, setHistory] = useState<ScrapeJob[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [viewingJob, setViewingJob] = useState<ScrapeJob | null>(null);

  // default scraped-by to the signed-in member
  useEffect(() => {
    if (!currentUserId) return;
    const t = setTimeout(() => {
      setScrapedById(currentUserId);
      setAssignId(currentUserId);
    }, 0);
    return () => clearTimeout(t);
  }, [currentUserId]);

  useEffect(() => {
    if (!open) return;
    apiFetch<TeamMember[]>("/api/team")
      .then(setTeam)
      .catch(() => {});
  }, [open, dataVersion]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const jobs = await apiFetch<ScrapeJob[]>("/api/leads/scrape");
      setHistory(jobs);
    } catch {
      // silent
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!(open && tab === "history" && !viewingJob)) return;
    const t = setTimeout(() => {
      void loadHistory();
    }, 0);
    return () => clearTimeout(t);
  }, [open, tab, viewingJob, loadHistory]);

  // rotate status labels while scraping
  useEffect(() => {
    if (!scraping) return;
    const t0 = setTimeout(() => setStatusIdx(0), 0);
    const t = window.setInterval(() => setStatusIdx((i) => (i + 1) % STATUS_STEPS.length), 2800);
    return () => {
      clearTimeout(t0);
      window.clearInterval(t);
    };
  }, [scraping]);

  const selectedLeads = leads.filter((_, i) => selected.has(i));

  function toggleBusinessType(bt: string) {
    setBusinessTypes((prev) => (prev.includes(bt) ? prev.filter((b) => b !== bt) : [...prev, bt]));
  }

  function addCustomBusinessType() {
    const v = customBt.trim();
    if (!v) return;
    if (!businessTypes.includes(v)) setBusinessTypes((prev) => [...prev, v]);
    setCustomBt("");
  }

  function toggleLead(idx: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  }

  function resetResults() {
    setLeads([]);
    setSelected(new Set());
    setQueries([]);
    setUsedSearch(false);
    setNote("");
    setJobId(null);
    setViewingJob(null);
  }

  async function handleScrape() {
    const hasLocation = Boolean(country.trim() && country !== "India") || stateName.trim() || district.trim() || city.trim() || area.trim() || pincode.trim();
    if (businessTypes.length === 0 && !hasLocation) {
      toast({
        variant: "destructive",
        title: "Nothing selected",
        description: "Pick at least one business type chip, or fill in any of country / state / district / city / area / pin code.",
      });
      return;
    }
    setScraping(true);
    resetResults();
    try {
      // start the background job (answers instantly, like the AI Hunter)
      const res = await apiFetch<ScrapeResponse>("/api/leads/scrape", {
        method: "POST",
        body: JSON.stringify({
          businessTypes,
          country: country.trim() || undefined,
          state: stateName.trim() || undefined,
          district: district.trim() || undefined,
          city: city.trim() || undefined,
          area: area.trim() || undefined,
          pincode: pincode.trim() || undefined,
          leadType: leadType !== "ANY" ? leadType : undefined,
          businessSize: businessSize !== "ANY" ? businessSize : undefined,
          count: Number(count),
          minScore: Number(minScore) || 0,
          hasPhone,
          hasEmail,
          hasWebsite,
          scrapedById: scrapedById !== "NONE" ? scrapedById : undefined,
        }),
      });
      if (res.error) throw new Error(res.error);
      if (!res.jobId) throw new Error("Scrape did not start - please try again.");
      setJobId(res.jobId);

      // poll the job row until it finishes (no HTTP timeout can kill the hunt)
      const job = await pollScrapeJob(res.jobId);
      if (job.status === "FAILED") throw new Error(job.error || "Scrape failed - please try again.");

      const scrapedLeads: ScrapedLead[] = (() => {
        try {
          return job.results ? (JSON.parse(job.results) as ScrapedLead[]) : [];
        } catch {
          return [];
        }
      })();
      const droppedCount = job.droppedCount ?? 0;
      if (scrapedLeads.length === 0) {
        // friendly message when everything was dropped by the user's own filters
        throw new Error(
          droppedCount
            ? `${droppedCount} results were found but your filters/duplicates removed them all. Relax the filters (uncheck phone/email/website), lower the score or increase the count.`
            : job.error || "No leads found - try a wider area, a different business type, or relax the filters."
        );
      }
      setLeads(scrapedLeads);
      setQueries(job.queries ? JSON.parse(job.queries) : []);
      setUsedSearch(Boolean(job.usedSearch));
      setNote(job.note ?? "");
      setSelected(new Set(scrapedLeads.map((_, i) => i)));
      const rel = job.reliability;
      toast({
        title: `${scrapedLeads.length} leads scraped`,
        description: rel
          ? `${rel.searchesSucceeded}/${rel.searchesPlanned} searches live chale${rel.usedFallback ? " + AI fallback se results complete kiye" : ""}${droppedCount ? ` - ${droppedCount} duplicates/low-score auto-skipped` : ""}.`
          : droppedCount
            ? `${droppedCount} duplicates/low-score results auto-skipped.`
            : undefined,
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Scraping failed",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setScraping(false);
    }
  }

  async function handleImport() {
    if (selectedLeads.length === 0) return;
    setImporting(true);
    try {
      const res = await apiFetch<ImportResponse>("/api/leads/scrape/import", {
        method: "POST",
        body: JSON.stringify({
          leads: selectedLeads,
          jobId,
          scrapedById: scrapedById !== "NONE" ? scrapedById : undefined,
          assignedToId: assignId !== "NONE" ? assignId : undefined,
        }),
      });
      if (res.error) throw new Error(res.error);
      const created = res.created ?? selectedLeads.length;
      const bits: string[] = [];
      if (res.note) bits.push(res.note);
      if (assignId !== "NONE") {
        const member = team.find((t) => t.id === assignId);
        if (member) bits.push(`Assigned to ${member.name}.`);
      }
      toast({
        title: `${created} lead${created === 1 ? "" : "s"} added to the CRM`,
        description: bits.join(" ") || undefined,
      });
      onImported({ created, autoOutreach: res.autoOutreach ?? 0 });
      resetResults();
      resetForm();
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

  function resetForm() {
    setBusinessTypes([]);
    setCustomBt("");
    setCountry("India");
    setStateName("");
    setDistrict("");
    setCity("");
    setArea("");
    setPincode("");
    setLeadType("ANY");
    setBusinessSize("ANY");
    setCount("15");
    setMinScore("0");
    setHasPhone(false);
    setHasEmail(false);
    setHasWebsite(false);
  }

  function openJobResults(job: ScrapeJob) {
    try {
      const parsed = job.results ? (JSON.parse(job.results) as ScrapedLead[]) : [];
      if (parsed.length === 0) {
        toast({
          variant: "destructive",
          title: "No results saved in this job",
          description: "Everything was dropped by your filters last time. Run the search again to retry.",
        });
        return;
      }
      setViewingJob(job);
      setJobId(job.id);
      setLeads(parsed);
      setQueries(job.queries ? JSON.parse(job.queries) : []);
      setUsedSearch(job.usedSearch);
      setNote(job.note ?? "");
      setSelected(new Set(parsed.map((_, i) => i)));
    } catch {
      toast({ variant: "destructive", title: "Could not load saved results" });
    }
  }

  /** One-click re-run of a past scrape: fills the form from the job record and searches again. */
  function rerunJob(job: ScrapeJob) {
    setBusinessTypes(job.businessTypes ? job.businessTypes.split(", ").filter(Boolean) : []);
    setCountry(job.country || "India");
    setStateName(job.state ?? "");
    setDistrict(job.district ?? "");
    setCity(job.city ?? "");
    setArea(job.area ?? "");
    setPincode(job.pincode ?? "");
    try {
      const f = job.filters
        ? (JSON.parse(job.filters) as {
            hasPhone?: boolean;
            hasEmail?: boolean;
            hasWebsite?: boolean;
            minScore?: number;
            count?: number;
            leadType?: string;
            businessSize?: string;
          })
        : {};
      setHasPhone(Boolean(f.hasPhone));
      setHasEmail(Boolean(f.hasEmail));
      setHasWebsite(Boolean(f.hasWebsite));
      setMinScore(String(f.minScore || 0));
      setCount(String(f.count || 15));
      setLeadType(f.leadType || "ANY");
      setBusinessSize(f.businessSize || "ANY");
    } catch {
      // keep current filter state
    }
    setViewingJob(null);
    setTab("scrape");
    // give React a tick to apply the form state, then auto-run the search
    window.setTimeout(() => void handleScrape(), 150);
  }

  function downloadCsv() {
    if (leads.length === 0) return;
    const header = [
      "Name",
      "Company",
      "Contact person",
      "Phone",
      "WhatsApp",
      "Email",
      "Website",
      "City",
      "District",
      "State",
      "Country",
      "Area",
      "Pincode",
      "Business type",
      "Lead type",
      "Business size",
      "Score",
      "Why relevant",
      "Source URL",
    ];
    const rows = leads.map((l) => [
      l.name ?? "",
      l.company ?? "",
      l.contactPerson ?? "",
      l.phone ?? "",
      l.whatsapp ?? "",
      l.email ?? "",
      l.website ?? "",
      l.city ?? "",
      l.district ?? "",
      l.state ?? "",
      l.country ?? "",
      l.area ?? "",
      l.pincode ?? "",
      l.businessType ?? "",
      l.leadType ?? "",
      l.businessSize ?? "",
      String(l.score ?? ""),
      l.reason ?? "",
      l.sourceUrl ?? "",
    ]);
    const csv = toCsv([header, ...rows]);
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const stamp = new Date().toISOString().slice(0, 10);
    const loc = [stateName, district, city, area, pincode].filter(Boolean).join("-") || "scrape";
    a.download = `leads-${loc}-${stamp}.csv`.replace(/\s+/g, "_");
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast({ title: "CSV downloaded", description: `${leads.length} leads exported.` });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] gap-0 overflow-y-auto scrollbar-slim sm:max-w-3xl">
        <DialogHeader className="pb-2">
          <DialogTitle className="flex items-center gap-2">
            <Radar className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            Team Lead Scraper
          </DialogTitle>
          <DialogDescription>
            Enter a business type, area or pin code - the scraper searches the web for matching businesses and pulls
            them straight into the CRM. Any team member can run their own scrape; leads are assigned to a member directly.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(v) => { setTab(v); if (v === "history") setViewingJob(null); }}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="scrape" className="gap-1.5">
              <Sparkles className="h-3.5 w-3.5" />
              Scrape leads
            </TabsTrigger>
            <TabsTrigger value="history" className="gap-1.5">
              <History className="h-3.5 w-3.5" />
              Team history
            </TabsTrigger>
          </TabsList>

          {/* ---------------- SCRAPE TAB ---------------- */}
          <TabsContent value="scrape" className="mt-3 space-y-4">
            {/* Business types */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold">1. Which businesses do you want leads from?</Label>
              <div className="flex flex-wrap gap-1.5">
                {BT_PRESETS.map((bt) => (
                  <BusinessChip key={bt} label={bt} active={businessTypes.includes(bt)} onClick={() => toggleBusinessType(bt)} />
                ))}
                {businessTypes
                  .filter((b) => !BT_PRESETS.includes(b))
                  .map((bt) => (
                    <BusinessChip key={bt} label={bt} active onRemove={() => toggleBusinessType(bt)} />
                  ))}
              </div>
              <div className="flex gap-2">
                <Input
                  value={customBt}
                  onChange={(e) => setCustomBt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomBusinessType();
                    }
                  }}
                  placeholder="Type a custom business type (e.g. rice exporters) + Enter"
                  aria-label="Custom business type"
                  className="h-9"
                />
                <Button type="button" variant="outline" size="sm" className="h-9" onClick={addCustomBusinessType}>
                  Add
                </Button>
              </div>
            </div>

            {/* Location hierarchy: Country -> State -> District -> City -> Area -> Pin */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold">2. Where should we scrape?</Label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="ls-country" className="text-xs text-muted-foreground">
                    Country
                  </Label>
                  <Select value={country} onValueChange={setCountry}>
                    <SelectTrigger id="ls-country" className="h-9 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {COUNTRIES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ls-state" className="text-xs text-muted-foreground">
                    State
                  </Label>
                  <Input
                    id="ls-state"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    list="indian-states"
                    placeholder="e.g. Rajasthan"
                    className="h-9"
                  />
                  <datalist id="indian-states">
                    {INDIAN_STATES.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ls-district" className="text-xs text-muted-foreground">
                    District
                  </Label>
                  <Input
                    id="ls-district"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    placeholder="e.g. Jaipur District"
                    className="h-9"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ls-city" className="text-xs text-muted-foreground">
                    City
                  </Label>
                  <Input
                    id="ls-city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="e.g. Jaipur"
                    className="h-9"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ls-area" className="text-xs text-muted-foreground">
                    Area / Locality
                  </Label>
                  <Input
                    id="ls-area"
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="e.g. Sitapura Industrial Area"
                    className="h-9"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ls-pincode" className="text-xs text-muted-foreground">
                    Pin code
                  </Label>
                  <Input
                    id="ls-pincode"
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    inputMode="numeric"
                    placeholder="e.g. 302022"
                    className="h-9"
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                The more specific the location, the more precise the results - all fields are optional; fill in only what you need.
              </p>
            </div>

            {/* Filters */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold">3. Filters</Label>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="ls-count" className="text-xs text-muted-foreground">
                    Kitne leads
                  </Label>
                  <Select value={count} onValueChange={setCount}>
                    <SelectTrigger id="ls-count" className="h-9 w-full">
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
                <div className="space-y-1.5">
                  <Label htmlFor="ls-score" className="text-xs text-muted-foreground">
                    Min score
                  </Label>
                  <Select value={minScore} onValueChange={setMinScore}>
                    <SelectTrigger id="ls-score" className="h-9 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SCORE_OPTIONS.map((s) => (
                        <SelectItem key={s.value} value={s.value}>
                          {s.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ls-leadtype" className="text-xs text-muted-foreground">
                    Lead type
                  </Label>
                  <Select value={leadType} onValueChange={setLeadType}>
                    <SelectTrigger id="ls-leadtype" className="h-9 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {LEAD_TYPE_OPTIONS.map((t) => (
                        <SelectItem key={t.value} value={t.value}>
                          {t.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ls-size" className="text-xs text-muted-foreground">
                    Business size
                  </Label>
                  <Select value={businessSize} onValueChange={setBusinessSize}>
                    <SelectTrigger id="ls-size" className="h-9 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SIZE_OPTIONS.map((s) => (
                        <SelectItem key={s.value} value={s.value}>
                          {s.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm has-[[data-state=checked]]:border-emerald-300 has-[[data-state=checked]]:bg-emerald-50 dark:has-[[data-state=checked]]:bg-emerald-500/10">
                  <Checkbox checked={hasPhone} onCheckedChange={(v) => setHasPhone(Boolean(v))} aria-label="Only leads with phone" />
                  <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                  Phone
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm has-[[data-state=checked]]:border-emerald-300 has-[[data-state=checked]]:bg-emerald-50 dark:has-[[data-state=checked]]:bg-emerald-500/10">
                  <Checkbox checked={hasEmail} onCheckedChange={(v) => setHasEmail(Boolean(v))} aria-label="Only leads with email" />
                  <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                  Email
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm has-[[data-state=checked]]:border-emerald-300 has-[[data-state=checked]]:bg-emerald-50 dark:has-[[data-state=checked]]:bg-emerald-500/10">
                  <Checkbox checked={hasWebsite} onCheckedChange={(v) => setHasWebsite(Boolean(v))} aria-label="Only leads with website" />
                  <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                  Website
                </label>
              </div>
              <p className="text-xs text-muted-foreground">
                Duplicates and leads already in the CRM are skipped automatically. Contact filters (phone/email/website) return only the leads that actually have those details.
              </p>
            </div>

            {/* Team */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold">4. Team</Label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ls-scrapedby" className="text-xs text-muted-foreground">
                    Scraping member
                  </Label>
                  <Select value={scrapedById} onValueChange={(v) => { setScrapedById(v); setAssignId(v); }}>
                    <SelectTrigger id="ls-scrapedby" className="h-9 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="NONE">Owner (main)</SelectItem>
                      {team
                        .filter((t) => t.active)
                        .map((t) => (
                          <SelectItem key={t.id} value={t.id}>
                            {t.name} ({t.role})
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ls-assign" className="text-xs text-muted-foreground">
                    Assign leads to
                  </Label>
                  <Select value={assignId} onValueChange={setAssignId}>
                    <SelectTrigger id="ls-assign" className="h-9 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="NONE">Unassigned</SelectItem>
                      {team
                        .filter((t) => t.active)
                        .map((t) => (
                          <SelectItem key={t.id} value={t.id}>
                            <span className="flex items-center gap-2">
                              <MemberAvatar name={t.name} color={t.color} size="xs" />
                              {t.name}
                            </span>
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            {/* Run button */}
            <Button
              type="button"
              onClick={() => void handleScrape()}
              disabled={scraping || importing}
              className="h-11 w-full bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-700 sm:h-10"
              aria-label="Start scraping leads"
            >
              {scraping ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radar className="h-4 w-4" />}
              {scraping ? STATUS_STEPS[statusIdx] : "Start scraping"}
            </Button>

            {/* Results */}
            {leads.length > 0 ? (
              <div className="space-y-3 rounded-lg border bg-muted/40 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold">
                    {viewingJob ? "Saved results" : ""} {leads.length} lead{leads.length === 1 ? "" : "s"} mili
                  </p>
                  <Badge
                    variant="outline"
                    className={cn(
                      "border-transparent",
                      usedSearch
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                        : "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                    )}
                  >
                    {usedSearch ? "Live web scrape" : "AI knowledge - verify contacts"}
                  </Badge>
                  <span className="ml-auto flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-9 px-3 text-xs"
                      onClick={downloadCsv}
                      aria-label="Download results as CSV"
                    >
                      <Download className="mr-1 h-3 w-3" />
                      CSV
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-9 px-3 text-xs"
                      onClick={() => setSelected(new Set(leads.map((_, i) => i)))}
                      aria-label="Select all scraped leads"
                      disabled={selected.size === leads.length}
                    >
                      Select all
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-9 px-3 text-xs text-muted-foreground"
                      onClick={() => setSelected(new Set())}
                      aria-label="Deselect all scraped leads"
                      disabled={selected.size === 0}
                    >
                      Deselect
                    </Button>
                    {viewingJob && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-9 px-3 text-xs text-muted-foreground"
                        onClick={resetResults}
                      >
                        <X className="mr-1 h-3 w-3" />
                        Close view
                      </Button>
                    )}
                  </span>
                </div>

                {note && <p className="text-xs text-muted-foreground">{note}</p>}

                {queries.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {queries.slice(0, 6).map((q) => (
                      <span
                        key={q}
                        className="rounded bg-background px-2 py-0.5 text-[11px] text-muted-foreground ring-1 ring-border"
                      >
                        {q}
                      </span>
                    ))}
                  </div>
                )}

                <div className="max-h-[380px] space-y-2 overflow-y-auto scrollbar-slim pr-1">
                  {leads.map((l, i) => (
                    <LeadRow key={`${l.name}-${i}`} lead={l} checked={selected.has(i)} onToggle={() => toggleLead(i)} />
                  ))}
                </div>
              </div>
            ) : scraping ? (
              <div className="flex items-center gap-2 rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                {STATUS_STEPS[statusIdx]}
              </div>
            ) : null}
          </TabsContent>

          {/* ---------------- HISTORY TAB ---------------- */}
          <TabsContent value="history" className="mt-3 space-y-3">
            {historyLoading ? (
              <div className="flex items-center gap-2 rounded-lg border bg-muted/40 p-4 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading history...
              </div>
            ) : history.length === 0 ? (
              <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                <Radar className="mx-auto mb-2 h-8 w-8 opacity-40" />
                No scrapes yet. Run the first scrape with any team member!
              </div>
            ) : (
              <div className="max-h-[520px] space-y-2 overflow-y-auto scrollbar-slim pr-1">
                {history.map((job) => (
                  <div key={job.id} className="rounded-lg border bg-card p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {job.scrapedBy ? (
                        <MemberAvatar name={job.scrapedBy.name} color={job.scrapedBy.color} size="sm" />
                      ) : (
                        <MemberAvatar name="Owner" color="#0ea5a4" size="sm" />
                      )}
                      <p className="text-sm font-semibold">{job.scrapedBy?.name ?? "Owner"}</p>
                      <Badge
                        variant="outline"
                        className={cn(
                          "border-transparent",
                          job.status === "DONE"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                            : job.status === "FAILED"
                              ? "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300"
                              : "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                        )}
                      >
                        {job.status}
                      </Badge>
                      <span className="ml-auto text-xs text-muted-foreground">
                        {new Date(job.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                      {job.businessTypes &&
                        job.businessTypes.split(", ").map((bt) => (
                          <span key={bt} className="inline-flex items-center gap-1 rounded bg-teal-50 px-2 py-0.5 font-medium text-teal-700 dark:bg-teal-500/10 dark:text-teal-300">
                            <Building2 className="h-3 w-3" />
                            {bt}
                          </span>
                        ))}
                      {(job.area || job.city || job.district || job.state || job.pincode || (job.country && job.country !== "India")) && (
                        <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-muted-foreground">
                          <MapPin className="h-3 w-3" />
                          {[job.area, job.city, job.district, job.state, job.pincode ? `PIN ${job.pincode}` : "", job.country && job.country !== "India" ? job.country : ""]
                            .filter(Boolean)
                            .join(", ")}
                        </span>
                      )}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Package className="h-3 w-3" />
                        {job.totalFound} found
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <UserPlus className="h-3 w-3" />
                        {job.importedCount} imported
                      </span>
                      {job.status === "DONE" && job.results && job.results !== "[]" && job.totalFound > 0 && (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="ml-auto h-9 px-3 text-xs"
                            onClick={() => {
                              openJobResults(job);
                              setTab("scrape");
                            }}
                          >
                            View results
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-9 px-3 text-xs"
                            onClick={() => rerunJob(job)}
                            aria-label={`Re-run this search`}
                          >
                            <RefreshCw className="mr-1 h-3 w-3" />
                            Re-run
                          </Button>
                        </>
                      )}
                    </div>
                    {job.error && <p className="mt-1 text-xs text-red-500">{job.error}</p>}
                  </div>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>

        <DialogFooter className="pt-3">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={importing}>
            Close
          </Button>
          <Button
            type="button"
            onClick={() => void handleImport()}
            disabled={importing || scraping || selectedLeads.length === 0}
            className="h-11 w-full bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-700 sm:h-9 sm:w-auto"
            aria-label={`Import ${selectedLeads.length} selected lead${selectedLeads.length === 1 ? "" : "s"}`}
          >
            {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {importing
              ? "Importing..."
              : `Import ${selectedLeads.length} lead${selectedLeads.length === 1 ? "" : "s"}${assignId !== "NONE" ? " + assign" : ""}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
