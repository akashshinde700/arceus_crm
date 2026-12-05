"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { useApi, apiFetch, timeAgo } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
import { MemberAvatar } from "@/components/crm/shared";
import type { HunterConfig, HunterFilters, HunterProviders, HunterRun, TeamMember } from "@/lib/types";
import {
  Bird,
  Bot,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  Info,
  KeyRound,
  Loader2,
  Mail,
  MapPin,
  Play,
  Plus,
  Radar,
  RefreshCw,
  RotateCcw,
  Settings2,
  Sparkles,
  Trash2,
  TriangleAlert,
  XCircle,
  Zap,
} from "lucide-react";

/* ------------------------- constants ------------------------- */

const BUSINESS_TYPE_CHIPS = [
  "food & snacks manufacturers",
  "spice mills & masala packers",
  "pharma packaging units",
  "FMCG co-packers",
  "beverages & bottling plants",
  "bakery & confectionery units",
  "dairy products units",
  "cosmetics & personal care",
  "chemicals & agro packing",
  "rice mills & grain processors",
  "export houses",
  "dealers & wholesalers",
];

const INTERVAL_OPTIONS = [
  { value: 60, label: "Every hour" },
  { value: 120, label: "Every 2 hours" },
  { value: 360, label: "Every 6 hours" },
  { value: 720, label: "Every 12 hours" },
  { value: 1440, label: "Every day" },
  { value: 4320, label: "Every 3 days" },
  { value: 10080, label: "Every week" },
];

const LEAD_TYPE_OPTIONS = [
  { value: "", label: "Any type" },
  { value: "manufacturer", label: "Manufacturer" },
  { value: "dealer", label: "Dealer" },
  { value: "distributor", label: "Distributor" },
  { value: "wholesaler", label: "Wholesaler" },
  { value: "exporter", label: "Exporter" },
  { value: "service provider", label: "Service provider" },
];

const SIZE_OPTIONS = [
  { value: "", label: "Any size" },
  { value: "msme", label: "Micro / Small (MSME)" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
  { value: "enterprise", label: "Enterprise" },
];

interface HunterResponse {
  configs: HunterConfig[];
  runs: (HunterRun & { configName: string })[];
  providers: HunterProviders;
}

interface FormState {
  name: string;
  businessTypes: string[];
  state: string;
  city: string;
  area: string;
  pincode: string;
  cities: string; // comma separated rotation list
  autoRotate: boolean;
  leadType: string;
  businessSize: string;
  minScore: number;
  maxLeadsPerRun: number;
  intervalMinutes: number;
  hasPhone: boolean;
  hasEmail: boolean;
  hasWebsite: boolean;
  hint: string;
  autoImport: boolean;
  autoEnroll: boolean;
  assignedMemberId: string;
  enabled: boolean;
}

const EMPTY_FORM: FormState = {
  name: "",
  businessTypes: ["food & snacks manufacturers"],
  state: "",
  city: "",
  area: "",
  pincode: "",
  cities: "",
  autoRotate: false,
  leadType: "",
  businessSize: "",
  minScore: 60,
  maxLeadsPerRun: 10,
  intervalMinutes: 360,
  hasPhone: false,
  hasEmail: false,
  hasWebsite: false,
  hint: "",
  autoImport: true,
  autoEnroll: true,
  assignedMemberId: "",
  enabled: true,
};

/* ------------------------- small helpers ------------------------- */

function intervalLabel(mins: number): string {
  const hit = INTERVAL_OPTIONS.find((o) => o.value === mins);
  return hit ? hit.label : `Every ${mins} min`;
}

function locationSummary(c: HunterConfig): string {
  const parts = [c.area, c.city, c.state].filter(Boolean);
  const loc = parts.length ? parts.join(", ") : c.country;
  return c.pincode ? `${loc} - ${c.pincode}` : loc;
}

function RunStatusBadge({ status }: { status: string }) {
  if (status === "RUNNING")
    return (
      <Badge className="gap-1 border-transparent bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
        <Loader2 className="h-3 w-3 animate-spin" /> Hunting
      </Badge>
    );
  if (status === "DONE")
    return (
      <Badge className="gap-1 border-transparent bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
        <CheckCircle2 className="h-3 w-3" /> Done
      </Badge>
    );
  return (
    <Badge className="gap-1 border-transparent bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
      <XCircle className="h-3 w-3" /> Failed
    </Badge>
  );
}

/* ------------------------- main view ------------------------- */

export function AiHunterView() {
  const { toast } = useToast();
  const setView = useCrmStore((s) => s.setView);
  const currentUserId = useCrmStore((s) => s.currentUserId);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<HunterConfig | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [detailRun, setDetailRun] = useState<(HunterRun & { configName?: string }) | null>(null);
  const [providersOpen, setProvidersOpen] = useState(false);

  const { data, loading, refetch } = useApi<HunterResponse>("/api/hunter");
  const { data: team } = useApi<TeamMember[]>("/api/team");

  // Light polling so RUNNING runs + upcoming schedules stay live.
  const hasRunning = useMemo(
    () => (data?.runs || []).some((r) => r.status === "RUNNING"),
    [data]
  );
  useEffect(() => {
    const t = setInterval(refetch, hasRunning ? 8000 : 30000);
    return () => clearInterval(t);
  }, [refetch, hasRunning]);

  const configs = data?.configs || [];
  const runs = data?.runs || [];
  const providers = data?.providers;
  const totals = useMemo(() => {
    let found = 0;
    let imported = 0;
    for (const c of configs) {
      found += c.totalFound;
      imported += c.totalImported;
    }
    return { found, imported };
  }, [configs]);
  const activeProviders = providers
    ? [providers.glm && "GLM", providers.claude && "Claude", providers.gemini && "Gemini", providers.nvidia && "NVIDIA", providers.sdk && "Built-in"].filter(Boolean)
    : [];
  const hasUserKey = Boolean(providers?.glm || providers?.claude);

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM, assignedMemberId: currentUserId || "" });
    setDialogOpen(true);
  };

  const openEdit = (c: HunterConfig) => {
    let filters: Partial<HunterFilters> = {};
    try {
      filters = JSON.parse(c.filters || "{}") as Partial<HunterFilters>;
    } catch {
      filters = {};
    }
    setEditing(c);
    setForm({
      name: c.name,
      businessTypes: (c.businessTypes || "").split(",").map((t) => t.trim()).filter(Boolean),
      state: c.state || "",
      city: c.city || "",
      area: c.area || "",
      pincode: c.pincode || "",
      cities: (filters.cities || []).join(", "),
      autoRotate: Boolean(c.autoRotate),
      leadType: filters.leadType || "",
      businessSize: filters.businessSize || "",
      minScore: c.minScore,
      maxLeadsPerRun: c.maxLeadsPerRun,
      intervalMinutes: c.intervalMinutes,
      hasPhone: Boolean(filters.hasPhone),
      hasEmail: Boolean(filters.hasEmail),
      hasWebsite: Boolean(filters.hasWebsite),
      hint: filters.hint || "",
      autoImport: c.autoImport,
      autoEnroll: c.autoEnroll,
      assignedMemberId: c.assignedMemberId || "",
      enabled: c.enabled,
    });
    setDialogOpen(true);
  };

  const save = async () => {
    if (!form.name.trim()) {
      toast({ title: "Name your hunter", description: "e.g. 'Masala packers - Gujarat'", variant: "destructive" });
      return;
    }
    if (form.businessTypes.length === 0) {
      toast({ title: "Pick at least one business type", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/api/hunter/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(form),
        });
        toast({ title: "Hunter updated", description: `${form.name} will keep hunting with the new brief.` });
      } else {
        await apiFetch("/api/hunter", { method: "POST", body: JSON.stringify(form) });
        toast({
          title: "Hunter deployed",
          description: form.enabled
            ? `${form.name} is live - the first hunt starts within a minute.`
            : `${form.name} saved. Turn it ON when you want it to hunt.`,
        });
      }
      setDialogOpen(false);
      refetch();
    } catch (e) {
      toast({ title: "Could not save hunter", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (c: HunterConfig, enabled: boolean) => {
    setBusyId(c.id);
    try {
      await apiFetch(`/api/hunter/${c.id}`, { method: "PATCH", body: JSON.stringify({ enabled }) });
      toast({
        title: enabled ? "Hunter is ON" : "Hunter paused",
        description: enabled ? `${c.name} will hunt again right away.` : `${c.name} will not hunt until you turn it back on.`,
      });
      refetch();
    } catch (e) {
      toast({ title: "Failed", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  };

  const runNow = async (c: HunterConfig) => {
    setBusyId(c.id);
    try {
      await apiFetch(`/api/hunter/${c.id}/run`, { method: "POST" });
      toast({ title: "Hunt started", description: `${c.name} is scouting the web - leads land in a minute or two.` });
      refetch();
    } catch (e) {
      toast({ title: "Could not start", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (c: HunterConfig) => {
    if (!window.confirm(`Delete hunter "${c.name}"? Its run history is deleted too.`)) return;
    setBusyId(c.id);
    try {
      await apiFetch(`/api/hunter/${c.id}`, { method: "DELETE" });
      toast({ title: "Hunter deleted" });
      refetch();
    } catch (e) {
      toast({ title: "Failed", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  };

  const toggleType = (t: string) => {
    setForm((f) => ({
      ...f,
      businessTypes: f.businessTypes.includes(t) ? f.businessTypes.filter((x) => x !== t) : [...f.businessTypes, t].slice(0, 6),
    }));
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight sm:text-2xl">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
              <Bird className="h-5 w-5" aria-hidden />
            </span>
            AI Hunter
            <Badge className="border-transparent bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">Autonomous</Badge>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Set-and-forget hunting agents. They scout the web on their own schedule, import qualified leads and start outreach - you just watch the pipeline fill.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={refetch} aria-label="Refresh hunter data">
            <RefreshCw className="h-4 w-4 sm:mr-1.5" />
            <span className="hidden sm:inline">Refresh</span>
          </Button>
          <Button size="sm" onClick={openCreate}>
            <Plus className="mr-1.5 h-4 w-4" /> New Hunter
          </Button>
        </div>
      </div>

      {/* AI keys strip - the brain of the hunter */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-primary" aria-hidden />
              <h2 className="text-sm font-semibold">AI brain (your API keys)</h2>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setProvidersOpen((v) => !v)}>
              <Settings2 className="mr-1 h-3.5 w-3.5" /> {providersOpen ? "Hide" : "How it works"}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: "GLM", ok: providers?.glm, model: providers?.glmModel },
              { id: "Claude", ok: providers?.claude, model: providers?.claudeModel },
              { id: "OpenRouter", ok: providers?.openrouter, model: providers?.openrouterModel || "free models" },
              { id: "Gemini", ok: providers?.gemini, model: "gemini-2.0-flash" },
              { id: "NVIDIA", ok: providers?.nvidia, model: "mistral-large-4.1" },
              { id: "Built-in", ok: providers?.sdk, model: "always on" },
            ].map((p) => (
              <Badge
                key={p.id}
                variant="outline"
                className={`gap-1.5 px-2.5 py-1 ${p.ok ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300" : "text-muted-foreground"}`}
              >
                {p.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5 opacity-50" />}
                {p.id}
                <span className="text-[10px] font-normal opacity-70">{p.ok ? p.model : "not connected"}</span>
              </Badge>
            ))}
          </div>
          {providersOpen && (
            <Alert>
              <Info className="h-4 w-4" />
              <AlertTitle>How the chain works</AlertTitle>
              <AlertDescription>
                Hunting, scoring and drafting all run through a fallback chain: your GLM key → your Claude key → OpenRouter (free models) → Gemini → NVIDIA → built-in GLM. The first provider that answers wins, so a dead key never blocks the hunt. Add or rotate keys in <button className="font-semibold underline underline-offset-2" onClick={() => setView("settings")}>Settings → AI keys</button>.
              </AlertDescription>
            </Alert>
          )}
          {!hasUserKey && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed p-3">
              <p className="text-xs text-muted-foreground">
                Running on the built-in GLM. Plug in your own GLM / Claude keys for full power and dedicated quota.
              </p>
              <Button size="sm" variant="outline" onClick={() => setView("settings")}>
                <KeyRound className="mr-1.5 h-4 w-4" /> Add keys
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Totals */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Active hunters", value: configs.filter((c) => c.enabled).length, icon: Zap, tone: "text-emerald-600" },
          { label: "Total hunters", value: configs.length, icon: Bot, tone: "text-primary" },
          { label: "Leads found", value: totals.found, icon: Radar, tone: "text-amber-600" },
          { label: "Leads imported", value: totals.imported, icon: Download, tone: "text-sky-600" },
        ].map((s) => {
          const Icon = s.icon;
          return (
            <Card key={s.label}>
              <CardContent className="flex items-center gap-3 p-4">
                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted ${s.tone}`}>
                  <Icon className="h-5 w-5" aria-hidden />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">{s.label}</p>
                  <p className="text-lg font-bold leading-tight">{loading ? "-" : s.value}</p>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Hunter configs */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-44 rounded-xl" />
          ))}
        </div>
      ) : configs.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              <Bird className="h-7 w-7" aria-hidden />
            </span>
            <h3 className="text-base font-semibold">Deploy your first hunter</h3>
            <p className="max-w-md text-sm text-muted-foreground">
              Pick business types + an area, choose how often it hunts, and it finds, imports and contacts leads by itself - every run, forever.
            </p>
            <Button onClick={openCreate}>
              <Sparkles className="mr-1.5 h-4 w-4" /> Create a hunter
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {configs.map((c) => {
            const running = (c.runs || []).some((r) => r.status === "RUNNING");
            const member = team?.find((m) => m.id === c.assignedMemberId);
            const types = (c.businessTypes || "").split(",").map((t) => t.trim()).filter(Boolean);
            return (
              <Card key={c.id} className={running ? "border-sky-300 dark:border-sky-500/40" : undefined}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="flex items-center gap-2 text-sm font-semibold">
                        <Bird className={`h-4 w-4 shrink-0 ${c.enabled ? "text-emerald-600" : "text-muted-foreground"}`} aria-hidden />
                        <span className="truncate">{c.name}</span>
                        {running && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-500" aria-label="hunt in progress" />}
                      </h3>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                        <MapPin className="h-3 w-3" aria-hidden /> {locationSummary(c)}
                      </p>
                    </div>
                    <Switch
                      checked={c.enabled}
                      onCheckedChange={(v) => toggleEnabled(c, v)}
                      disabled={busyId === c.id}
                      aria-label={`${c.enabled ? "Pause" : "Enable"} hunter ${c.name}`}
                    />
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {types.slice(0, 3).map((t) => (
                      <Badge key={t} variant="secondary" className="max-w-[160px] truncate text-[10px]">
                        {t}
                      </Badge>
                    ))}
                    {types.length > 3 && <Badge variant="secondary" className="text-[10px]">+{types.length - 3}</Badge>}
                    <Badge variant="outline" className="gap-1 text-[10px]">
                      <Clock className="h-3 w-3" /> {intervalLabel(c.intervalMinutes)}
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">{c.maxLeadsPerRun}/run</Badge>
                    {c.autoImport && <Badge variant="outline" className="text-[10px]">auto-import</Badge>}
                    {c.autoEnroll && (
                      <Badge variant="outline" className="gap-1 text-[10px]">
                        <Mail className="h-3 w-3" /> outreach
                      </Badge>
                    )}
                    {c.autoRotate && (
                      <Badge variant="outline" className="gap-1 border-emerald-300 text-[10px] text-emerald-700 dark:border-emerald-500/40 dark:text-emerald-300">
                        <RotateCcw className="h-3 w-3" /> rotating
                      </Badge>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/60 p-2.5 text-center">
                    <div>
                      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Last</p>
                      <p className="text-sm font-semibold">
                        {c.lastRunAt ? `${c.lastFound} found` : "-"}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Imported</p>
                      <p className="text-sm font-semibold">{c.lastRunAt ? c.lastImported : "-"}</p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Lifetime</p>
                      <p className="text-sm font-semibold">{c.totalImported}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      {member && <MemberAvatar name={member.name} color={member.color} size="sm" />}
                      {member ? `Leads to ${member.name}` : "Unassigned leads"}
                    </span>
                    <span>
                      {c.enabled
                        ? c.nextRunAt
                          ? `Next hunt ${timeAgo(c.nextRunAt).includes("just now") ? "starting" : timeAgo(c.nextRunAt)}`
                          : "Waiting for next slot"
                        : "Paused"}
                    </span>
                  </div>

                  <div className="flex gap-2">
                    <Button size="sm" className="flex-1" onClick={() => runNow(c)} disabled={busyId === c.id || running}>
                      {running ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Play className="mr-1.5 h-4 w-4" />}
                      {running ? "Hunting..." : "Run now"}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => openEdit(c)} aria-label={`Edit ${c.name}`}>
                      <Settings2 className="h-4 w-4" />
                    </Button>
                    <Button size="sm" variant="outline" className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-500/10" onClick={() => remove(c)} disabled={busyId === c.id} aria-label={`Delete ${c.name}`}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Run history */}
      {runs.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Clock className="h-4 w-4 text-muted-foreground" /> Hunt log
            </h2>
          </CardHeader>
          <CardContent className="p-0">
            <div className="max-h-96 divide-y overflow-y-auto scrollbar-slim">
              {runs.map((r) => (
                <button
                  key={r.id}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60"
                  onClick={() => setDetailRun(r)}
                >
                  <RunStatusBadge status={r.status} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{r.configName}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {r.trigger === "MANUAL" ? "Manual" : "Scheduled"} - {timeAgo(r.startedAt)}
                      {r.provider ? ` - ${r.provider}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-xs">
                    <span className="hidden sm:inline text-muted-foreground">{r.leadsFound} found</span>
                    <span className="font-semibold text-emerald-600">+{r.leadsImported}</span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Run detail dialog */}
      <Dialog open={!!detailRun} onOpenChange={(v) => !v && setDetailRun(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {detailRun && <RunStatusBadge status={detailRun.status} />}
              {detailRun?.configName}
            </DialogTitle>
            <DialogDescription>
              {detailRun?.trigger === "MANUAL" ? "Manual run" : "Scheduled run"} - started {detailRun ? timeAgo(detailRun.startedAt) : ""}
            </DialogDescription>
          </DialogHeader>
          {detailRun && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-muted p-2">
                  <p className="text-xs text-muted-foreground">Found</p>
                  <p className="font-bold">{detailRun.leadsFound}</p>
                </div>
                <div className="rounded-lg bg-muted p-2">
                  <p className="text-xs text-muted-foreground">Imported</p>
                  <p className="font-bold">{detailRun.leadsImported}</p>
                </div>
                <div className="rounded-lg bg-muted p-2">
                  <p className="text-xs text-muted-foreground">Outreach</p>
                  <p className="font-bold">{detailRun.leadsEnrolled}</p>
                </div>
              </div>
              {detailRun.importedNames && (
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Leads</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(JSON.parse(detailRun.importedNames) as string[]).slice(0, 12).map((n, i) => (
                      <Badge key={i} variant="secondary" className="max-w-[200px] truncate">{n}</Badge>
                    ))}
                  </div>
                </div>
              )}
              {detailRun.queries && (
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Search queries used</p>
                  <ul className="list-inside list-disc space-y-0.5 text-xs text-muted-foreground">
                    {(JSON.parse(detailRun.queries) as string[]).slice(0, 6).map((q, i) => (
                      <li key={i} className="truncate">{q}</li>
                    ))}
                  </ul>
                </div>
              )}
              {detailRun.note && (
                <Alert>
                  <Info className="h-4 w-4" />
                  <AlertDescription>{detailRun.note}</AlertDescription>
                </Alert>
              )}
              {detailRun.error && (
                <Alert variant="destructive">
                  <TriangleAlert className="h-4 w-4" />
                  <AlertDescription>{detailRun.error}</AlertDescription>
                </Alert>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Create / edit hunter dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Bird className="h-5 w-5 text-emerald-600" /> {editing ? `Edit ${editing.name}` : "Deploy a new hunter"}
            </DialogTitle>
            <DialogDescription>
              {editing ? "Update the hunting brief - the next run uses it automatically." : "The hunter will repeat this brief on its own schedule, without you pressing anything."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="hunter-name">Hunter name</Label>
              <Input
                id="hunter-name"
                placeholder="e.g. Masala packers - Gujarat"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Business types to hunt ({form.businessTypes.length}/6)</Label>
              <div className="flex flex-wrap gap-1.5">
                {BUSINESS_TYPE_CHIPS.map((t) => {
                  const active = form.businessTypes.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => toggleType(t)}
                      aria-pressed={active}
                      className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                        active
                          ? "border-emerald-600 bg-emerald-600 text-white"
                          : "bg-background text-muted-foreground hover:border-emerald-400 hover:text-foreground"
                      }`}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="space-y-1.5">
                <Label htmlFor="hunter-state">State</Label>
                <Input id="hunter-state" placeholder="Gujarat" value={form.state} onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="hunter-city">City</Label>
                <Input id="hunter-city" placeholder="Ahmedabad" value={form.city} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="hunter-area">Area</Label>
                <Input id="hunter-area" placeholder="Vatva GIDC" value={form.area} onChange={(e) => setForm((f) => ({ ...f, area: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="hunter-pin">Pin code</Label>
                <Input id="hunter-pin" inputMode="numeric" placeholder="382445" value={form.pincode} onChange={(e) => setForm((f) => ({ ...f, pincode: e.target.value.replace(/\D/g, "").slice(0, 6) }))} />
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-500/30 dark:bg-emerald-500/5">
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>
                  <span className="font-medium">Auto-rotate cities (zero-touch)</span>
                  <span className="block text-xs text-muted-foreground">
                    Har hunt agla city khud lega - ek hunter se poora region cover, koi editing nahi
                  </span>
                </span>
                <Switch
                  checked={form.autoRotate}
                  onCheckedChange={(v) => setForm((f) => ({ ...f, autoRotate: v }))}
                  aria-label="Auto rotate cities"
                />
              </label>
              {form.autoRotate && (
                <div className="space-y-1.5">
                  <Label htmlFor="hunter-cities">Cities (comma separated, max 12)</Label>
                  <Input
                    id="hunter-cities"
                    placeholder="Ahmedabad, Surat, Vadodara, Rajkot, Bhavnagar"
                    value={form.cities}
                    onChange={(e) => setForm((f) => ({ ...f, cities: e.target.value }))}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Run 1 pehla city, run 2 doosra... list khatam hone par firse pehle se start.
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Hunt frequency</Label>
                <Select value={String(form.intervalMinutes)} onValueChange={(v) => setForm((f) => ({ ...f, intervalMinutes: Number(v) }))}>
                  <SelectTrigger aria-label="Hunt frequency"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {INTERVAL_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={String(o.value)}>{o.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Leads per hunt</Label>
                <Select value={String(form.maxLeadsPerRun)} onValueChange={(v) => setForm((f) => ({ ...f, maxLeadsPerRun: Number(v) }))}>
                  <SelectTrigger aria-label="Leads per hunt"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[5, 8, 10, 15, 20, 25].map((n) => (
                      <SelectItem key={n} value={String(n)}>{n} leads</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Min score</Label>
                <Select value={String(form.minScore)} onValueChange={(v) => setForm((f) => ({ ...f, minScore: Number(v) }))}>
                  <SelectTrigger aria-label="Minimum lead score"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[0, 50, 60, 75, 85].map((n) => (
                      <SelectItem key={n} value={String(n)}>{n === 0 ? "Any score" : `${n}+`}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Lead type</Label>
                <Select value={form.leadType || "ANY"} onValueChange={(v) => setForm((f) => ({ ...f, leadType: v === "ANY" ? "" : v }))}>
                  <SelectTrigger aria-label="Lead type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {LEAD_TYPE_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value || "ANY"}>{o.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Business size</Label>
                <Select value={form.businessSize || "ANY"} onValueChange={(v) => setForm((f) => ({ ...f, businessSize: v === "ANY" ? "" : v }))}>
                  <SelectTrigger aria-label="Business size"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {SIZE_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value || "ANY"}>{o.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Assign leads to</Label>
                <Select value={form.assignedMemberId || "NONE"} onValueChange={(v) => setForm((f) => ({ ...f, assignedMemberId: v === "NONE" ? "" : v }))}>
                  <SelectTrigger aria-label="Assign leads to"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">Unassigned</SelectItem>
                    {(team || []).filter((m) => m.active).map((m) => (
                      <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="hunter-hint">Extra hint for the AI (optional)</Label>
              <Textarea
                id="hunter-hint"
                rows={2}
                placeholder="e.g. companies buying pouch packing machines for 1kg masala packs"
                value={form.hint}
                onChange={(e) => setForm((f) => ({ ...f, hint: e.target.value }))}
              />
            </div>

            <div className="space-y-2.5 rounded-lg border p-3">
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>
                  <span className="font-medium">Must have phone number</span>
                  <span className="block text-xs text-muted-foreground">Skip leads without a callable number</span>
                </span>
                <Switch checked={form.hasPhone} onCheckedChange={(v) => setForm((f) => ({ ...f, hasPhone: v }))} aria-label="Must have phone" />
              </label>
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>
                  <span className="font-medium">Must have email</span>
                  <span className="block text-xs text-muted-foreground">Skip leads without an email address</span>
                </span>
                <Switch checked={form.hasEmail} onCheckedChange={(v) => setForm((f) => ({ ...f, hasEmail: v }))} aria-label="Must have email" />
              </label>
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>
                  <span className="font-medium">Import found leads into CRM</span>
                  <span className="block text-xs text-muted-foreground">Qualifying leads become CRM contacts automatically</span>
                </span>
                <Switch checked={form.autoImport} onCheckedChange={(v) => setForm((f) => ({ ...f, autoImport: v }))} aria-label="Auto import" />
              </label>
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>
                  <span className="font-medium">Start outreach automatically</span>
                  <span className="block text-xs text-muted-foreground">Intro email + WhatsApp with your catalog, right after import</span>
                </span>
                <Switch checked={form.autoEnroll} onCheckedChange={(v) => setForm((f) => ({ ...f, autoEnroll: v }))} aria-label="Auto outreach" />
              </label>
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>
                  <span className="font-medium">Hunter active</span>
                  <span className="block text-xs text-muted-foreground">ON = hunts on schedule, starting within a minute</span>
                </span>
                <Switch checked={form.enabled} onCheckedChange={(v) => setForm((f) => ({ ...f, enabled: v }))} aria-label="Hunter active" />
              </label>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving}>
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {editing ? "Save changes" : "Deploy hunter"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
