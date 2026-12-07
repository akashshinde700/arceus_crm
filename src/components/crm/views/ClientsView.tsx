"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch, formatDateTime, LONG_JOB_TIMEOUT_MS } from "@/lib/crm-client";
import { useToast } from "@/hooks/use-toast";
import { useCrmStore } from "@/lib/store";
import type { ClientProfile, ClientHunt, Contact } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Building2,
  Globe,
  Plus,
  Sparkles,
  Radar,
  Mail,
  MessageCircle,
  MoreVertical,
  RefreshCw,
  Trash2,
  Users,
  ExternalLink,
  Loader2,
  CircleAlert,
  CircleCheck,
  Target,
  Save,
  PhoneCall,
  Zap,
} from "lucide-react";

interface ClientListItem extends ClientProfile {
  _count: { contacts: number; hunts: number };
  hunts: ClientHunt[];
}

interface ClientDetail extends ClientProfile {
  contacts: Contact[];
  hunts: ClientHunt[];
}

const EMPTY_ADD = { website: "", name: "", contactName: "", contactEmail: "", contactPhone: "" };

function statusBadge(status: string) {
  switch (status) {
    case "READY":
      return <Badge className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-700"><CircleCheck className="h-3 w-3" /> Ready</Badge>;
    case "RUNNING":
      return <Badge className="gap-1 border-amber-200 bg-amber-50 text-amber-700"><Loader2 className="h-3 w-3 animate-spin" /> Understanding website</Badge>;
    case "FAILED":
      return <Badge className="gap-1 border-red-200 bg-red-50 text-red-700"><CircleAlert className="h-3 w-3" /> Failed</Badge>;
    default:
      return <Badge variant="outline" className="text-muted-foreground">Pending</Badge>;
  }
}

export function ClientsView() {
  const { toast } = useToast();
  const dataVersion = useCrmStore((s) => s.dataVersion);
  const [clients, setClients] = useState<ClientListItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState({ ...EMPTY_ADD });
  const [adding, setAdding] = useState(false);

  const [detail, setDetail] = useState<ClientDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [hunting, setHunting] = useState(false);
  const [huntLocation, setHuntLocation] = useState("");
  const [huntCount, setHuntCount] = useState(10);
  const [selectedProspects, setSelectedProspects] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState<"EMAIL" | "WHATSAPP" | null>(null);
  const [tpl, setTpl] = useState({ senderName: "", emailSubject: "", emailBody: "", waBody: "", mediaUrl: "" });
  const [savingTpl, setSavingTpl] = useState(false);
  const [rescraping, setRescraping] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [autoForm, setAutoForm] = useState({
    autoHuntEnabled: false,
    huntIntervalHours: 24,
    maxProspectsPerHunt: 10,
    minScore: 75,
    autoOutreachEnabled: false,
    outreachChannel: "BOTH",
    maxOutreachPerDay: 10,
  });
  const [savingAuto, setSavingAuto] = useState(false);
  const [channelReadiness, setChannelReadiness] = useState({ emailReady: false, waReady: false });

  const loadClients = useCallback(async () => {
    try {
      const list = await apiFetch<ClientListItem[]>("/api/clients");
      setClients(list);
    } catch {
      /* keep previous list */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadClients();
    }, 0);
    return () => clearTimeout(t);
  }, [loadClients, dataVersion]);

  // how are the sending channels configured? (autopilot needs this to warn)
  useEffect(() => {
    apiFetch<{ emailReady: boolean; waReady: boolean }>("/api/clients/autopilot")
      .then((r) => setChannelReadiness({ emailReady: Boolean(r.emailReady), waReady: Boolean(r.waReady) }))
      .catch(() => {});
  }, []);

  const refreshDetail = useCallback(async (id: string) => {
    try {
      const fresh = await apiFetch<ClientDetail>(`/api/clients/${id}`);
      setDetail(fresh);
    } catch {
      /* ignore */
    }
  }, []);

  // Poll while any client is being understood or a hunt is running
  const anyHuntRunning = Boolean(detail?.hunts?.some((h) => h.status === "RUNNING"));
  useEffect(() => {
    const busy =
      clients.some((c) => c.scrapeStatus === "RUNNING" || c.scrapeStatus === "PENDING") ||
      (detailOpen && anyHuntRunning);
    if (!busy) return;
    const t = setInterval(() => {
      void loadClients();
      if (detailOpen && detail) void refreshDetail(detail.id);
    }, 4000);
    return () => clearInterval(t);
  }, [clients, detailOpen, anyHuntRunning, detail, loadClients, refreshDetail]);

  const openDetail = useCallback(
    async (id: string) => {
      setDetailOpen(true);
      await refreshDetail(id);
    },
    [refreshDetail]
  );

  const addClient = async () => {
    if (!addForm.website.trim()) {
      toast({ title: "Website required", description: "Enter the client's website URL.", variant: "destructive" });
      return;
    }
    setAdding(true);
    try {
      await apiFetch<ClientProfile>("/api/clients", { method: "POST", body: JSON.stringify(addForm) });
      toast({ title: "Client added", description: "AI is reading their website and building the ICP. This takes under a minute." });
      setAddForm({ ...EMPTY_ADD });
      setAddOpen(false);
      loadClients();
    } catch (e) {
      toast({ title: "Could not add client", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setAdding(false);
    }
  };

  const startHunt = async () => {
    if (!detail) return;
    setHunting(true);
    try {
      await apiFetch(`/api/clients/${detail.id}/hunt`, {
        method: "POST",
        body: JSON.stringify({ location: huntLocation || detail.icpLocations.split(",")[0]?.trim(), count: huntCount }),
      });
      toast({ title: "Hunt started", description: `AI is finding ${huntCount} prospects. Results land here automatically.` });
      refreshDetail(detail.id);
      loadClients();
    } catch (e) {
      toast({ title: "Hunt failed to start", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setHunting(false);
    }
  };

  const rescrape = async () => {
    if (!detail) return;
    setRescraping(true);
    try {
      await apiFetch(`/api/clients/${detail.id}/scrape`, { method: "POST" });
      toast({ title: "Re-reading website", description: "AI is re-analyzing the client's business model." });
      refreshDetail(detail.id);
      loadClients();
    } catch (e) {
      toast({ title: "Failed", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setTimeout(() => setRescraping(false), 1500);
    }
  };

  const sendOutreach = async (channel: "EMAIL" | "WHATSAPP", contactIds?: string[]) => {
    if (!detail) return;
    setSending(channel);
    try {
      const res = await apiFetch<{ total: number; note?: string }>(`/api/clients/${detail.id}/outreach`, {
        method: "POST",
        body: JSON.stringify({ channel, contactIds }),
      });
      toast({ title: `${channel === "EMAIL" ? "Email" : "WhatsApp"} outreach started`, description: `${res.total} prospects queued. ${res.note || ""}` });
      setSelectedProspects(new Set());
    } catch (e) {
      toast({ title: "Outreach failed", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setSending(null);
    }
  };

  const enrichProspects = async () => {
    if (!detail) return;
    setEnriching(true);
    try {
      const res = await apiFetch<{ checked: number; enriched: number; note: string }>(
        `/api/clients/${detail.id}/enrich`,
        { method: "POST", timeoutMs: LONG_JOB_TIMEOUT_MS, body: JSON.stringify({ limit: 12 }) }
      );
      toast({ title: "Contact enrichment done", description: res.note });
      await refreshDetail(detail.id);
    } catch (e) {
      toast({ title: "Enrichment failed", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setEnriching(false);
    }
  };

  const saveTemplates = async () => {
    if (!detail) return;
    setSavingTpl(true);
    try {
      await apiFetch(`/api/clients/${detail.id}`, { method: "PATCH", body: JSON.stringify(tpl) });
      toast({ title: "Templates saved" });
      refreshDetail(detail.id);
    } catch (e) {
      toast({ title: "Save failed", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setSavingTpl(false);
    }
  };

  const saveAutomation = async () => {
    if (!detail) return;
    setSavingAuto(true);
    try {
      await apiFetch(`/api/clients/${detail.id}`, { method: "PATCH", body: JSON.stringify(autoForm) });
      toast({
        title: "Autopilot settings saved",
        description:
          autoForm.autoHuntEnabled || autoForm.autoOutreachEnabled
            ? "The scheduler runs every 60s - hunts and outreach will now happen on their own."
            : "Autopilot turned off for this client.",
      });
      refreshDetail(detail.id);
      loadClients();
    } catch (e) {
      toast({ title: "Save failed", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setSavingAuto(false);
    }
  };

  const deleteClient = async (c: ClientListItem) => {
    if (!confirm(`Remove client "${c.name}"? Hunted prospects stay in Leads but get unlinked.`)) return;
    try {
      await apiFetch(`/api/clients/${c.id}`, { method: "DELETE" });
      toast({ title: "Client removed" });
      if (detail?.id === c.id) setDetailOpen(false);
      loadClients();
    } catch (e) {
      toast({ title: "Delete failed", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    }
  };

  const totals = useMemo(
    () => ({
      clients: clients.length,
      prospects: clients.reduce((a, c) => a + (c._count?.contacts || 0), 0),
      ready: clients.filter((c) => c.scrapeStatus === "READY").length,
    }),
    [clients]
  );

  const onDetailLoaded = (c: ClientDetail) => {
    setTpl({
      senderName: c.senderName || "",
      emailSubject: c.emailSubject || "",
      emailBody: c.emailBody || "",
      waBody: c.waBody || "",
      mediaUrl: c.mediaUrl || "",
    });
    setAutoForm({
      autoHuntEnabled: Boolean(c.autoHuntEnabled),
      huntIntervalHours: c.huntIntervalHours || 24,
      maxProspectsPerHunt: c.maxProspectsPerHunt || 10,
      minScore: c.minScore || 75,
      autoOutreachEnabled: Boolean(c.autoOutreachEnabled),
      outreachChannel: c.outreachChannel || "BOTH",
      maxOutreachPerDay: c.maxOutreachPerDay || 10,
    });
    if (!huntLocation) setHuntLocation(c.icpLocations.split(",")[0]?.trim() || "");
  };

  useEffect(() => {
    if (!detail) return;
    const t = setTimeout(() => onDetailLoaded(detail), 0);
    return () => clearTimeout(t);
  }, [detail?.id]);

  const toggleProspect = (id: string) => {
    setSelectedProspects((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold sm:text-xl">Clients</h2>
          <p className="text-xs text-muted-foreground sm:text-sm">
            Add any business&apos;s website - the AI reads it, understands their product and hunts customers for them. Outreach goes out in the client&apos;s name.
          </p>
        </div>
        <Button onClick={() => setAddOpen(true)} className="gap-1.5">
          <Plus className="h-4 w-4" /> Add Client
        </Button>
      </div>

      {/* Mini stats */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Clients", value: totals.clients, icon: Building2 },
          { label: "Understood", value: totals.ready, icon: Sparkles },
          { label: "Prospects hunted", value: totals.prospects, icon: Users },
        ].map((s) => (
          <Card key={s.label}>
            <CardContent className="flex items-center gap-3 p-4">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <s.icon className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs text-muted-foreground">{s.label}</p>
                <p className="text-lg font-semibold leading-tight">{s.value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Client cards */}
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="h-44 animate-pulse bg-muted/40" />
          ))}
        </div>
      ) : clients.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Target className="h-6 w-6" />
            </div>
            <div>
              <p className="font-medium">Add your first client</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                Paste a company website (e.g. aetherdevsolutions.in). The AI scrapes it, understands the business model and finds their future customers - then emails/WhatsApp them on the client&apos;s behalf.
              </p>
            </div>
            <Button onClick={() => setAddOpen(true)} className="gap-1.5">
              <Plus className="h-4 w-4" /> Add Client
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {clients.map((c) => {
            const lastHunt = c.hunts?.[0];
            return (
              <Card key={c.id} className="flex flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Building2 className="h-4.5 w-4.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{c.name}</p>
                      <a href={c.website} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary hover:underline">
                        <Globe className="h-3 w-3" />
                        <span className="truncate">{c.website.replace(/^https?:\/\//, "")}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    </div>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={`Client actions for ${c.name}`}>
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => openDetail(c.id)}><Sparkles className="mr-2 h-4 w-4" /> Business model</DropdownMenuItem>
                      <DropdownMenuItem onClick={rescraping ? undefined : (() => { apiFetch(`/api/clients/${c.id}/scrape`, { method: "POST" }).then(() => { toast({ title: "Re-reading website" }); loadClients(); }).catch(() => {}); })}>
                        <RefreshCw className="mr-2 h-4 w-4" /> Re-scrape website
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => deleteClient(c)} className="text-destructive"><Trash2 className="mr-2 h-4 w-4" /> Remove client</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                {statusBadge(c.scrapeStatus)}
                {(c.autoHuntEnabled || c.autoOutreachEnabled) && (
                  <Badge className="w-fit gap-1 border-emerald-200 bg-emerald-50 text-emerald-700">
                    <Zap className="h-3 w-3" /> Autopilot ON
                  </Badge>
                )}
                {c.scrapeNote && c.scrapeStatus !== "READY" && (
                  <p className="line-clamp-2 text-xs text-muted-foreground">{c.scrapeNote}</p>
                )}
                {c.contactName && <p className="text-xs text-muted-foreground">Contact: {c.contactName}</p>}

                <div className="mt-auto space-y-2">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5" /> {c._count?.contacts || 0} prospects</span>
                    {lastHunt && <span>· last hunt {lastHunt.imported} imported</span>}
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" className="h-8 flex-1 gap-1" onClick={() => { setHuntLocation(c.icpLocations.split(",")[0]?.trim() || ""); openDetail(c.id); }}>
                      <Radar className="h-3.5 w-3.5" /> Find Customers
                    </Button>
                    <Button size="sm" variant="outline" className="h-8" onClick={() => openDetail(c.id)}>Manage</Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add client dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add client</DialogTitle>
            <DialogDescription>
              The AI will read their website, understand the business model and build a customer profile.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="cwebsite">Website URL *</Label>
              <Input id="cwebsite" placeholder="https://www.aetherdevsolutions.in" value={addForm.website} onChange={(e) => setAddForm({ ...addForm, website: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cname">Company name (optional)</Label>
              <Input id="cname" placeholder="Auto-detected from the website" value={addForm.name} onChange={(e) => setAddForm({ ...addForm, name: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="cperson">Contact person</Label>
                <Input id="cperson" placeholder="Founder / owner" value={addForm.contactName} onChange={(e) => setAddForm({ ...addForm, contactName: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cphone">Contact phone</Label>
                <Input id="cphone" placeholder="+91 ..." value={addForm.contactPhone} onChange={(e) => setAddForm({ ...addForm, contactPhone: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cemail">Contact email</Label>
              <Input id="cemail" placeholder="info@company.com" value={addForm.contactEmail} onChange={(e) => setAddForm({ ...addForm, contactEmail: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button onClick={addClient} disabled={adding} className="gap-1.5">
              {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {adding ? "Adding..." : "Add & Understand"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Client detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          {detail ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex flex-wrap items-center gap-2">
                  <Building2 className="h-5 w-5 text-primary" />
                  {detail.name}
                  {statusBadge(detail.scrapeStatus)}
                </DialogTitle>
                <DialogDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <a href={detail.website} target="_blank" rel="noreferrer" className="flex items-center gap-1 hover:text-primary hover:underline">
                    <Globe className="h-3 w-3" /> {detail.website.replace(/^https?:\/\//, "")}
                  </a>
                  {detail.contactName && <span>· {detail.contactName}</span>}
                  {detail.contactPhone && <span>· {detail.contactPhone}</span>}
                </DialogDescription>
              </DialogHeader>

              <Tabs defaultValue="overview">
                <TabsList className="w-full justify-start overflow-x-auto">
                  <TabsTrigger value="overview">Overview</TabsTrigger>
                  <TabsTrigger value="prospects">Prospects ({detail.contacts.length})</TabsTrigger>
                  <TabsTrigger value="hunt">Find Customers</TabsTrigger>
                  <TabsTrigger value="outreach">Outreach</TabsTrigger>
                  <TabsTrigger value="autopilot" className="gap-1">
                    <Zap className="h-3.5 w-3.5" /> Autopilot
                    {(detail.autoHuntEnabled || detail.autoOutreachEnabled) && (
                      <span className="ml-1 inline-block h-2 w-2 rounded-full bg-emerald-500" />
                    )}
                  </TabsTrigger>
                </TabsList>

                {/* OVERVIEW */}
                <TabsContent value="overview" className="space-y-3 pt-2">
                  {detail.scrapeStatus === "RUNNING" && (
                    <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
                      <Loader2 className="h-4 w-4 animate-spin" /> AI is reading the website and building the customer profile...
                    </div>
                  )}
                  {detail.scrapeStatus === "FAILED" && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
                      <span className="flex items-center gap-2"><CircleAlert className="h-4 w-4" /> {detail.scrapeNote || "Scrape failed"}</span>
                      <Button size="sm" variant="outline" className="h-7" onClick={rescrape}><RefreshCw className="mr-1 h-3 w-3" /> Retry</Button>
                    </div>
                  )}
                  {detail.about && (
                    <div>
                      <p className="mb-1 text-xs font-medium text-muted-foreground">What they do</p>
                      <p className="text-sm">{detail.about}</p>
                    </div>
                  )}
                  {detail.businessModel && (
                    <div>
                      <p className="mb-1 text-xs font-medium text-muted-foreground">Business model</p>
                      <p className="text-sm">{detail.businessModel}</p>
                    </div>
                  )}
                  {detail.targetAudience && (
                    <div>
                      <p className="mb-1 text-xs font-medium text-muted-foreground">Their customers</p>
                      <p className="text-sm">{detail.targetAudience}</p>
                    </div>
                  )}
                  {detail.icpBusinessTypes && (
                    <div>
                      <p className="mb-1.5 text-xs font-medium text-muted-foreground">Ideal customers to hunt (ICP)</p>
                      <div className="flex flex-wrap gap-1.5">
                        {detail.icpBusinessTypes.split(",").map((t) => t.trim()).filter(Boolean).map((t) => (
                          <Badge key={t} variant="outline" className="gap-1 text-xs"><Target className="h-3 w-3" /> {t}</Badge>
                        ))}
                      </div>
                    </div>
                  )}
                  {detail.icpLocations && (
                    <div>
                      <p className="mb-1.5 text-xs font-medium text-muted-foreground">Suggested locations</p>
                      <div className="flex flex-wrap gap-1.5">
                        {detail.icpLocations.split(",").map((t) => t.trim()).filter(Boolean).map((t) => (
                          <Badge key={t} variant="outline" className="text-xs"><Globe className="h-3 w-3" /> {t}</Badge>
                        ))}
                      </div>
                    </div>
                  )}
                  {detail.pitchAngle && (
                    <div>
                      <p className="mb-1 text-xs font-medium text-muted-foreground">Pitch angle</p>
                      <p className="text-sm">{detail.pitchAngle}</p>
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-1">
                    <p className="text-xs text-muted-foreground">{detail.scrapeNote}</p>
                    <Button size="sm" variant="outline" className="h-7 gap-1" onClick={rescrape} disabled={rescraping || detail.scrapeStatus === "RUNNING"}>
                      <RefreshCw className={`h-3 w-3 ${rescraping ? "animate-spin" : ""}`} /> Re-scrape
                    </Button>
                  </div>
                </TabsContent>

                {/* PROSPECTS */}
                <TabsContent value="prospects" className="space-y-3 pt-2">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      className="h-8 gap-1"
                      disabled={sending !== null || (!selectedProspects.size && !detail.contacts.some((c) => c.email))}
                      onClick={() => sendOutreach("EMAIL", selectedProspects.size ? Array.from(selectedProspects) : undefined)}
                    >
                      {sending === "EMAIL" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
                      {selectedProspects.size ? `Email selected (${selectedProspects.size})` : "Email all with email"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1"
                      disabled={sending !== null || (!selectedProspects.size && !detail.contacts.some((c) => c.phone))}
                      onClick={() => sendOutreach("WHATSAPP", selectedProspects.size ? Array.from(selectedProspects) : undefined)}
                    >
                      {sending === "WHATSAPP" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MessageCircle className="h-3.5 w-3.5" />}
                      {selectedProspects.size ? `WhatsApp selected (${selectedProspects.size})` : "WhatsApp all with phone"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1"
                      disabled={enriching || sending !== null}
                      onClick={enrichProspects}
                    >
                      {enriching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PhoneCall className="h-3.5 w-3.5" />}
                      {enriching ? "Finding contacts..." : "Find contact details"}
                    </Button>
                  </div>
                  {detail.contacts.some((c) => !c.email || !c.phone) && !enriching && (
                    <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
                      Some prospects are missing email/phone. Click &quot;Find contact details&quot; - the AI searches each business and fills in verified public contact info (never invented).
                    </p>
                  )}
                  {detail.contacts.length === 0 ? (
                    <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                      No prospects yet. Run &quot;Find Customers&quot; to hunt the client&apos;s future customers.
                    </p>
                  ) : (
                    <div className="max-h-80 space-y-1.5 overflow-y-auto rounded-lg border p-2">
                      {detail.contacts.map((p) => (
                        <label key={p.id} className="flex cursor-pointer items-center gap-2.5 rounded-md p-2 text-sm hover:bg-muted/60">
                          <Checkbox checked={selectedProspects.has(p.id)} onCheckedChange={() => toggleProspect(p.id)} aria-label={`Select ${p.name}`} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium">{p.name}</p>
                            <p className="truncate text-xs text-muted-foreground">
                              {p.company}{p.city ? ` · ${p.city}` : ""}{p.email ? ` · ${p.email}` : ""}{p.phone ? ` · ${p.phone}` : ""}
                            </p>
                          </div>
                          <Badge variant="outline" className="shrink-0 text-xs">{p.score}</Badge>
                        </label>
                      ))}
                    </div>
                  )}
                </TabsContent>

                {/* HUNT */}
                <TabsContent value="hunt" className="space-y-3 pt-2">
                  <div className="rounded-lg border p-3">
                    <p className="mb-2 text-xs font-medium text-muted-foreground">
                      The AI searches live directories &amp; the web for businesses matching the client&apos;s ICP, then imports them as prospects.
                    </p>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_110px]">
                      <div className="space-y-1.5">
                        <Label htmlFor="hloc">Location (city / &quot;City, State&quot;)</Label>
                        <Input id="hloc" value={huntLocation} onChange={(e) => setHuntLocation(e.target.value)} placeholder={detail.icpLocations.split(",")[0]?.trim() || "Pune"} />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="hcount">How many</Label>
                        <select
                          id="hcount"
                          value={huntCount}
                          onChange={(e) => setHuntCount(Number(e.target.value))}
                          className="h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm shadow-xs"
                        >
                          {[5, 10, 15, 20, 30].map((n) => (
                            <option key={n} value={n}>{n}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <Button className="mt-3 w-full gap-1.5" onClick={startHunt} disabled={hunting || detail.hunts.some((h) => h.status === "RUNNING")}>
                      {hunting || detail.hunts.some((h) => h.status === "RUNNING") ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radar className="h-4 w-4" />}
                      {hunting ? "Starting..." : detail.hunts.some((h) => h.status === "RUNNING") ? "Hunt running - results incoming..." : "Hunt now"}
                    </Button>
                  </div>

                  <div className="max-h-56 space-y-1.5 overflow-y-auto">
                    {detail.hunts.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No hunts yet.</p>
                    ) : (
                      detail.hunts.map((h) => (
                        <div key={h.id} className="flex items-center justify-between gap-2 rounded-md border p-2.5 text-sm">
                          <div className="min-w-0">
                            <p className="truncate font-medium">{h.location || "India"}</p>
                            <p className="text-xs text-muted-foreground">{formatDateTime(h.startedAt)}{h.queries ? ` · ${JSON.parse(h.queries).length} searches` : ""}</p>
                          </div>
                          {h.status === "RUNNING" && <Badge variant="outline" className="gap-1"><Loader2 className="h-3 w-3 animate-spin" /> running</Badge>}
                          {h.status === "DONE" && <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700">+{h.imported} imported</Badge>}
                          {h.status === "FAILED" && (
                            <Badge variant="outline" className="max-w-[160px] gap-1 truncate border-red-200 text-red-700" title={h.error || ""}>
                              <CircleAlert className="h-3 w-3 shrink-0" /> failed
                            </Badge>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </TabsContent>

                {/* OUTREACH TEMPLATES */}
                <TabsContent value="outreach" className="space-y-3 pt-2">
                  <p className="text-xs text-muted-foreground">
                    Messages go out AS this client (their sender name + signature). Use {"{{name}}"}, {"{{company}}"}, {"{{city}}"} variables.
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="tsender">Sender name</Label>
                      <Input id="tsender" value={tpl.senderName} onChange={(e) => setTpl({ ...tpl, senderName: e.target.value })} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="tmedia">Catalog / brochure link</Label>
                      <Input id="tmedia" placeholder="https://..." value={tpl.mediaUrl} onChange={(e) => setTpl({ ...tpl, mediaUrl: e.target.value })} />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tsubject">Email subject</Label>
                    <Input id="tsubject" value={tpl.emailSubject} onChange={(e) => setTpl({ ...tpl, emailSubject: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tbody">Email body</Label>
                    <Textarea id="tbody" rows={6} value={tpl.emailBody} onChange={(e) => setTpl({ ...tpl, emailBody: e.target.value })} className="text-sm" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="twa">WhatsApp body</Label>
                    <Textarea id="twa" rows={4} value={tpl.waBody} onChange={(e) => setTpl({ ...tpl, waBody: e.target.value })} className="text-sm" />
                  </div>
                  <Button onClick={saveTemplates} disabled={savingTpl} className="gap-1.5">
                    {savingTpl ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save templates
                  </Button>
                </TabsContent>

                {/* AUTOPILOT */}
                <TabsContent value="autopilot" className="space-y-4 pt-2">
                  <p className="text-xs text-muted-foreground">
                    Turn on Autopilot and this client runs itself - the software hunts new prospects every few hours, fills in their contact details and sends the outreach. You only watch the results. A 60s scheduler drives everything; safe caps keep sending slow and human.
                  </p>

                  {/* Auto Hunt */}
                  <div className="rounded-lg border p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 text-sm font-medium"><Radar className="h-4 w-4 text-primary" /> Auto hunt</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Automatically finds new prospects in the least-covered ICP location (rotates between cities).
                        </p>
                      </div>
                      <Switch
                        checked={autoForm.autoHuntEnabled}
                        onCheckedChange={(v) => setAutoForm({ ...autoForm, autoHuntEnabled: v })}
                        aria-label="Toggle auto hunt"
                      />
                    </div>
                    {autoForm.autoHuntEnabled && (
                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div className="space-y-1.5">
                          <Label htmlFor="ainterval">Hunt every</Label>
                          <Select value={String(autoForm.huntIntervalHours)} onValueChange={(v) => setAutoForm({ ...autoForm, huntIntervalHours: Number(v) })}>
                            <SelectTrigger id="ainterval" className="h-9"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="6">6 hours</SelectItem>
                              <SelectItem value="12">12 hours</SelectItem>
                              <SelectItem value="24">1 day</SelectItem>
                              <SelectItem value="48">2 days</SelectItem>
                              <SelectItem value="72">3 days</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="acount">Prospects / hunt</Label>
                          <Select value={String(autoForm.maxProspectsPerHunt)} onValueChange={(v) => setAutoForm({ ...autoForm, maxProspectsPerHunt: Number(v) })}>
                            <SelectTrigger id="acount" className="h-9"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {[5, 10, 15, 20, 30].map((n) => (
                                <SelectItem key={n} value={String(n)}>{n}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="ascore">Min score</Label>
                          <Select value={String(autoForm.minScore)} onValueChange={(v) => setAutoForm({ ...autoForm, minScore: Number(v) })}>
                            <SelectTrigger id="ascore" className="h-9"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {[50, 60, 70, 75, 80, 85, 90].map((n) => (
                                <SelectItem key={n} value={String(n)}>{n}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    )}
                    {detail.autoHuntEnabled && detail.nextHuntAt && (
                      <p className="mt-2 flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                        <CircleCheck className="h-3.5 w-3.5" />
                        Next auto hunt: {formatDateTime(detail.nextHuntAt)}
                      </p>
                    )}
                  </div>

                  {/* Auto Outreach */}
                  <div className="rounded-lg border p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 text-sm font-medium"><Zap className="h-4 w-4 text-primary" /> Auto outreach</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Fresh prospects scoring above the minimum get the pitch automatically - never the same prospect twice, daily cap keeps it safe.
                        </p>
                      </div>
                      <Switch
                        checked={autoForm.autoOutreachEnabled}
                        onCheckedChange={(v) => setAutoForm({ ...autoForm, autoOutreachEnabled: v })}
                        aria-label="Toggle auto outreach"
                      />
                    </div>
                    {autoForm.autoOutreachEnabled && (
                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div className="space-y-1.5">
                          <Label htmlFor="achannel">Channel</Label>
                          <Select value={autoForm.outreachChannel} onValueChange={(v) => setAutoForm({ ...autoForm, outreachChannel: v })}>
                            <SelectTrigger id="achannel" className="h-9"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="EMAIL">Email only</SelectItem>
                              <SelectItem value="WHATSAPP">WhatsApp only</SelectItem>
                              <SelectItem value="BOTH">Email + WhatsApp</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="acap">Max per day</Label>
                          <Select value={String(autoForm.maxOutreachPerDay)} onValueChange={(v) => setAutoForm({ ...autoForm, maxOutreachPerDay: Number(v) })}>
                            <SelectTrigger id="acap" className="h-9"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {[5, 10, 20, 30, 50].map((n) => (
                                <SelectItem key={n} value={String(n)}>{n}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="amin">Only score &ge;</Label>
                          <Select value={String(autoForm.minScore)} onValueChange={(v) => setAutoForm({ ...autoForm, minScore: Number(v) })}>
                            <SelectTrigger id="amin" className="h-9"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {[50, 60, 70, 75, 80, 85, 90].map((n) => (
                                <SelectItem key={n} value={String(n)}>{n}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    )}
                    {detail.autoOutreachEnabled && (
                      <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-400">
                        Today: {detail.outreachSentToday || 0} sent / {detail.maxOutreachPerDay} cap
                        {" \u00b7 "}uses the Outreach tab templates in the client&apos;s name.
                      </p>
                    )}
                    {autoForm.autoOutreachEnabled &&
                      ((autoForm.outreachChannel === "EMAIL" || autoForm.outreachChannel === "BOTH") && !channelReadiness.emailReady || (autoForm.outreachChannel === "WHATSAPP" || autoForm.outreachChannel === "BOTH") && !channelReadiness.waReady) && (
                      <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
                        {autoForm.outreachChannel === "EMAIL" && !channelReadiness.emailReady &&
                          "SMTP email is not configured yet - autopilot will wait. Add SMTP credentials in Settings and sending starts automatically."}
                        {autoForm.outreachChannel === "WHATSAPP" && !channelReadiness.waReady &&
                          "WhatsApp (Evolution API) is not configured yet - autopilot will wait. Add Evolution API credentials in Settings and sending starts automatically."}
                        {autoForm.outreachChannel === "BOTH" && !channelReadiness.emailReady && !channelReadiness.waReady &&
                          "Neither SMTP nor WhatsApp (Evolution API) is configured yet - autopilot will wait. Add credentials in Settings and sending starts automatically."}
                        {autoForm.outreachChannel === "BOTH" && channelReadiness.emailReady && !channelReadiness.waReady &&
                          "WhatsApp (Evolution API) is not configured - autopilot will send emails only. Add Evolution API credentials in Settings to enable WhatsApp too."}
                        {autoForm.outreachChannel === "BOTH" && !channelReadiness.emailReady && channelReadiness.waReady &&
                          "SMTP email is not configured - autopilot will send WhatsApp only. Add SMTP credentials in Settings to enable email too."}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      Safety: never messages prospects marked Not-Interested / Do-Not-Contact, never repeats a prospect, caps reset at midnight IST.
                    </p>
                    <Button onClick={saveAutomation} disabled={savingAuto} className="gap-1.5">
                      {savingAuto ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save autopilot
                    </Button>
                  </div>
                </TabsContent>
              </Tabs>
            </>
          ) : (
            <div className="py-16 text-center">
              <DialogHeader>
                <DialogTitle className="sr-only">Loading client</DialogTitle>
              </DialogHeader>
              <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading client...
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
