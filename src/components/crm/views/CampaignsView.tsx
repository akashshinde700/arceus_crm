"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import {
  AlertTriangle,
  Bot,
  Clock,
  Eye,
  Hourglass,
  Info,
  Layers,
  Loader2,
  Mail,
  Megaphone,
  MessageCircle,
  Pause,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  UserRound,
  Users,
  XCircle,
  Zap,
} from "lucide-react";

import { EmptyState, LeadTypeChips, PageHeader } from "@/components/crm/shared";
import { AudienceModeTabs, ContactPicker, MAX_RECIPIENTS, SENDABLE_STATUSES, type AudienceMode } from "@/components/crm/AudiencePicker";
import {
  GroupList,
  OwnerSelect,
  SenderCard,
  defaultAudience,
  useAudienceSummary,
  useDebouncedValue,
  useLeadGroups,
  type AudienceFilter,
} from "@/components/crm/CampaignAudience";
import { AttachmentPicker, MediaPicker, type EmailAttachment } from "@/components/crm/MediaPicker";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { apiFetch, timeAgo, useApi } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
import { CONTACT_STATUSES, LEAD_SOURCES, SOURCE_LABELS } from "@/lib/types";
import type { Campaign, Settings } from "@/lib/types";
import { cn } from "@/lib/utils";

type Channel = "EMAIL" | "WHATSAPP";
type CampaignAction = "pause" | "resume" | "cancel" | "retry-failed";
type HistoryTab = "all" | "active" | "done" | "groups";

interface CampaignCreateResponse extends Campaign {
  preview: string;
  note: string;
  sender?: string;
}

interface CampaignActionResponse extends Campaign {
  retried?: number;
}

interface AutomationsRunResponse {
  ownerAlerts: number;
  customerNudges: unknown[];
  cooldownReady: number;
  campaignsResumed: number;
}

/* ---------------------------------- meta ---------------------------------- */

const AUDIENCE_STATUSES = CONTACT_STATUSES.filter((s) => s !== "LOST");

const STATUS_LABELS: Record<string, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  CUSTOMER: "Customer",
};

const CAMPAIGN_STATUS_META: Record<string, string> = {
  RUNNING: "border-transparent bg-emerald-100 text-emerald-700 animate-pulse dark:bg-emerald-500/15 dark:text-emerald-300",
  PAUSED: "border-transparent bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  COMPLETED: "",
  CANCELLED: "border-transparent bg-muted text-muted-foreground",
};

const MESSAGE_STATUS_META: Record<string, string> = {
  SENT: "border-transparent bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  FAILED: "border-transparent bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
  SKIPPED: "border-transparent bg-muted text-muted-foreground",
  PENDING: "border-transparent bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
};

const VARIABLE_CHIPS = ["{{name}}", "{{company}}", "{{city}}", "{{machine}}"] as const;

const CHANNELS: { id: Channel; label: string; hint: string; icon: ComponentType<{ className?: string }> }[] = [
  { id: "EMAIL", label: "Email", hint: "Bulk SMTP blast", icon: Mail },
  { id: "WHATSAPP", label: "WhatsApp", hint: "Evolution API", icon: MessageCircle },
];

const TEMPLATE_OPTIONS: { key: string; label: string; subject: string; body: string }[] = [
  {
    key: "catalog",
    label: "Catalog intro",
    subject: "Machinery catalog for {{company}} - Arceus India",
    body: `Hi {{name}},

Thank you for your interest in Arceus India. We manufacture packing, filling and process machinery trusted by 500+ factories across India.

I have attached our latest catalog - it covers machines similar to the {{machine}} you enquired about. If you share your requirement (output per hour, budget), I will send a tailored quotation with delivery timelines.

Looking forward to helping {{company}} scale up.

Warm regards,
Arceus India Sales Team`,
  },
  {
    key: "payment",
    label: "Payment follow-up",
    subject: "Payment reminder - Arceus India invoice",
    body: `Hi {{name}},

Gentle reminder that the invoice for {{machine}} is pending on our side. If the payment has already been made, please share the transaction details and I will update our records immediately.

If you need the invoice copy, bank details or a GST-compliant receipt, just reply - happy to help.

Thanks for your business,
Arceus India Accounts Team`,
  },
  {
    key: "festival",
    label: "Festival greeting",
    subject: "Festive greetings from Arceus India",
    body: `Hi {{name}},

Wishing you and everyone at {{company}} a happy and prosperous festive season!

As a thank-you, we are offering special festive pricing on our packing and filling machinery - including the {{machine}} range. Book before the offer ends and enjoy priority dispatch plus free installation support.

Warm wishes from all of us at Arceus India.`,
  },
];

const ACTION_LABELS: Record<CampaignAction, string> = {
  pause: "Campaign paused",
  resume: "Campaign resumed",
  cancel: "Campaign cancelled",
  "retry-failed": "Failed messages queued for retry",
};

/* --------------------------------- helpers -------------------------------- */

const ICON_BTN =
  "h-9 w-9 px-2 text-xs gap-1 dark:border-emerald-500/30 dark:text-emerald-300 dark:hover:bg-emerald-500/10";

function StatusChip({
  status,
  selected,
  onToggle,
}: {
  status: string;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={selected}
      aria-label={`${selected ? "Remove" : "Include"} ${STATUS_LABELS[status] ?? status} leads in audience`}
      className={cn(
        "rounded-md border px-2 py-1.5 text-xs font-medium transition-colors",
        selected
          ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300"
          : "border-border text-muted-foreground hover:bg-accent hover:text-foreground"
      )}
    >
      {STATUS_LABELS[status] ?? status}
    </button>
  );
}

function CampaignRow({
  campaign,
  busy,
  onView,
  onAction,
  onCancelRequest,
}: {
  campaign: Campaign;
  busy: boolean;
  onView: () => void;
  onAction: (action: CampaignAction) => void;
  onCancelRequest: () => void;
}) {
  const Icon = campaign.channel === "WHATSAPP" ? MessageCircle : Mail;
  const pct = campaign.total > 0 ? Math.round((campaign.sent / campaign.total) * 100) : 0;
  const queued = campaign.status === "RUNNING" && Boolean(campaign.waitingFor);
  // older campaigns (before own-number sending) carry neither field: no label
  const sender =
    campaign.channel !== "WHATSAPP" || campaign.system
      ? null
      : campaign.waInstance
        ? "From own WhatsApp number"
        : campaign.createdById
          ? "From company WhatsApp number"
          : null;

  return (
    <li className="flex items-start gap-3 p-3 sm:p-4">
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
          campaign.channel === "WHATSAPP"
            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
            : "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
        )}
      >
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="max-w-full truncate text-sm font-medium">{campaign.name}</span>
          {campaign.system && (
            <Badge
              variant="outline"
              className="border-transparent bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300"
            >
              <Bot className="h-3 w-3" />
              Auto
            </Badge>
          )}
          {queued ? (
            <Badge variant="outline" className="border-transparent bg-sky-100 font-medium text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
              <Hourglass className="h-3 w-3" />
              QUEUED
            </Badge>
          ) : (
            <Badge variant="outline" className={cn("font-medium", CAMPAIGN_STATUS_META[campaign.status])}>
              {campaign.status}
            </Badge>
          )}
        </div>

        {(campaign.audienceLabel || campaign.createdBy || sender) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
            {campaign.audienceLabel && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <Layers className="h-3 w-3 shrink-0 text-emerald-600" />
                <span className="truncate">{campaign.audienceLabel}</span>
              </span>
            )}
            {campaign.createdBy && (
              <span className="inline-flex items-center gap-1">
                <UserRound className="h-3 w-3 shrink-0" />
                by {campaign.createdBy.name}
              </span>
            )}
            {sender && <span>{sender}</span>}
          </div>
        )}
        {queued && (
          <p className="text-[11px] font-medium text-sky-700 dark:text-sky-300">
            Waiting - starts by itself after &ldquo;{campaign.waitingFor!.name}&rdquo; finishes (one campaign at a time per WhatsApp number).
          </p>
        )}

        <div className="flex items-center gap-2">
          <Progress
            value={pct}
            className="h-1.5 flex-1 [&>[data-slot=progress-indicator]]:bg-emerald-500"
            aria-label={`${campaign.sent} of ${campaign.total} messages sent`}
          />
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {campaign.sent}/{campaign.total}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
          <span className="font-medium text-emerald-600 dark:text-emerald-400">{campaign.sent} sent</span>
          <span className="font-medium text-rose-600 dark:text-rose-400">{campaign.failed} failed</span>
          <span className="text-muted-foreground">{campaign.skipped} skipped</span>
          {campaign.replies > 0 && (
            <span className="font-medium text-violet-600 dark:text-violet-400">{campaign.replies} repl{campaign.replies === 1 ? "y" : "ies"}</span>
          )}
          <span className="text-muted-foreground" aria-hidden="true">
            ·
          </span>
          <span className="text-muted-foreground">{timeAgo(campaign.createdAt)}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {campaign.status === "RUNNING" && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={ICON_BTN}
              aria-label={`Pause campaign ${campaign.name}`}
              onClick={() => onAction("pause")}
              disabled={busy}
            >
              <Pause className="h-3 w-3" />
              Pause
            </Button>
          )}
          {campaign.status === "PAUSED" && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={ICON_BTN}
              aria-label={`Resume campaign ${campaign.name}`}
              onClick={() => onAction("resume")}
              disabled={busy}
            >
              <Play className="h-3 w-3" />
              Resume
            </Button>
          )}
          {(campaign.status === "RUNNING" || campaign.status === "PAUSED") && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 border-rose-200 px-2 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-500/10"
              aria-label={`Cancel campaign ${campaign.name}`}
              onClick={onCancelRequest}
              disabled={busy}
            >
              <XCircle className="h-3 w-3" />
              Cancel
            </Button>
          )}
          {campaign.failed > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 border-amber-300 px-2 text-xs text-amber-700 hover:bg-amber-50 hover:text-amber-800 dark:border-amber-500/30 dark:text-amber-400 dark:hover:bg-amber-500/10"
              aria-label={`Retry ${campaign.failed} failed messages`}
              onClick={() => onAction("retry-failed")}
              disabled={busy}
            >
              <RotateCcw className="h-3 w-3" />
              Retry failed ({campaign.failed})
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={ICON_BTN}
            aria-label={`View details of campaign ${campaign.name}`}
            onClick={onView}
          >
            <Eye className="h-3 w-3" />
            Details
          </Button>
        </div>
      </div>
    </li>
  );
}

/* --------------------------------- main view ------------------------------- */

export function CampaignsView() {
  const { toast } = useToast();
  const dataVersion = useCrmStore((s) => s.dataVersion);
  const bumpDataVersion = useCrmStore((s) => s.bumpDataVersion);
  const campaignPresetIds = useCrmStore((s) => s.campaignPresetIds);
  const clearCampaignPreset = useCrmStore((s) => s.clearCampaignPreset);

  // (counts come from the server - no need to load 500 leads into this page)
  const campaignsApi = useApi<Campaign[]>("/api/campaigns?limit=30", [dataVersion]);
  const settingsApi = useApi<Settings>("/api/settings");

  const { data: campaignsData, loading: campaignsLoading, error: campaignsError, refetch: refetchCampaigns } =
    campaignsApi;

  const campaigns = useMemo(
    () =>
      [...(campaignsData ?? [])].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
    [campaignsData]
  );

  const settings = settingsApi.data;
  const waMin = settings?.waDelayMinSec ?? 12;
  const waMax = settings?.waDelayMaxSec ?? 120;
  const emMin = settings?.emailDelayMinSec ?? 3;
  const emMax = settings?.emailDelayMaxSec ?? 10;
  // the API never returns the key itself, only whether one is saved
  const evolutionConnected = Boolean(
    settings?.evolutionApiUrl &&
      (settings.evolutionApiKey || settings.configuredSecrets?.evolutionApiKey) &&
      settings.evolutionInstance
  );

  // Create-campaign form state
  const [channel, setChannel] = useState<Channel>("EMAIL");
  const [name, setName] = useState("");
  const [statuses, setStatuses] = useState<string[]>([...AUDIENCE_STATUSES]);
  const [source, setSource] = useState("all");
  const [tag, setTag] = useState("");
  const [audienceMode, setAudienceMode] = useState<AudienceMode>("filter");
  const isAdmin = useCrmStore((s) => s.isAdmin);
  // whose leads / lead types / group of 400 (all + filter modes)
  const [audience, setAudience] = useState<AudienceFilter>(() => defaultAudience(isAdmin));
  const [senderReady, setSenderReady] = useState(false);
  const onSender = useCallback((ready: boolean) => setSenderReady(ready), []);
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const [attachments, setAttachments] = useState<EmailAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  // History state
  const [historyTab, setHistoryTab] = useState<HistoryTab>("all");
  const [liveUpdates, setLiveUpdates] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Campaign | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Campaign | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Automations
  const [runningAutomations, setRunningAutomations] = useState(false);

  // the role is known a moment after first paint: admins start on All leads, callers on their own
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- isAdmin arrives from the auth store after first paint; this effect re-bases the audience scope exactly once per role flip (documented "sync store -> local form" pattern). Rewriting to render-phase adjustment would change re-render semantics of the campaign builder without UI-level tests to catch regressions.
    setAudience((a) => {
      const scope = defaultAudience(isAdmin).scope;
      if (!isAdmin && a.scope === "me") return a;
      if (isAdmin && a.scope !== "me") return a;
      return { ...a, scope, groupNo: null };
    });
  }, [isAdmin]);

  // Leads picked on the Leads page arrive as a "Select contacts" audience.
  useEffect(() => {
    if (!campaignPresetIds) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- consumed exactly once per preset from the zustand store (Leads page -> campaign preset); must stay in an effect so clearCampaignPreset() (external store write) is not dispatched during render.
    setAudienceMode("selected");
    setPickedIds(campaignPresetIds);
    clearCampaignPreset();
  }, [campaignPresetIds, clearCampaignPreset]);

  /* ---------------------------- audience estimate --------------------------- */

  // Counted on the server over ALL leads (the browser only holds the newest page)
  const listMode = audienceMode !== "selected";
  const debouncedTag = useDebouncedValue(tag.trim());
  const filterExtra = useMemo((): Record<string, string> => {
    if (audienceMode !== "filter") return { status: SENDABLE_STATUSES.join(",") };
    return { status: statuses.join(","), source: source !== "all" ? source : "", tag: debouncedTag };
  }, [audienceMode, statuses, source, debouncedTag]);
  // Filter mode with no status ticked = nobody (no request)
  const noStatus = audienceMode === "filter" && statuses.length === 0;
  const summary = useAudienceSummary(channel, listMode && !noStatus ? audience : null, filterExtra);
  const groupsApi = useLeadGroups(channel, audience.scope, audience.categories, listMode && !noStatus, [dataVersion], filterExtra);
  const groups = listMode && !noStatus ? groupsApi.data : null;
  const serverCount = summary.total;
  const audienceCount = audienceMode === "selected" ? pickedIds.length : serverCount ?? 0;
  const counting = listMode && serverCount === null;

  // more leads than one campaign may carry: start on the suggested group
  // (only from groups of the scope + channel on screen, not a stale answer)
  useEffect(() => {
    if (!groups || audience.groupNo !== null || groups.totals.ready <= MAX_RECIPIENTS || groups.next === null) return;
    if (groups.channel !== channel || (groups.scope !== audience.scope && audience.scope !== "me")) return;
    const next = groups.next;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- suggestion arrives from the groups API payload (async); effect applies it only while groupNo is null so it fires at most once per fetched payload.
    setAudience((a) => (a.groupNo === null ? { ...a, groupNo: next } : a));
  }, [groups, audience.groupNo, audience.scope, channel]);

  // "By group" tab: every group of the scope (all lead types) with its campaigns
  const overview = useLeadGroups(channel, audience.scope, [], historyTab === "groups", [dataVersion]);

  /** "Use" on a group in the By group tab: point the New campaign form at it. */
  function sendToGroup(no: number) {
    if (audienceMode === "selected") setAudienceMode("all");
    setAudience((a) => ({ ...a, groupNo: no }));
    document.getElementById("campaign-composer")?.scrollIntoView({ behavior: "smooth", block: "start" });
    toast({ title: `Group ${no} selected`, description: "Write the message in New campaign and send." });
  }

  const tagSettled = audienceMode !== "filter" || debouncedTag === tag.trim();
  const canSend =
    audienceCount > 0 &&
    audienceCount <= MAX_RECIPIENTS &&
    !counting &&
    tagSettled &&
    body.trim().length > 0 &&
    (channel === "EMAIL" ? subject.trim().length > 0 : senderReady) &&
    !sending;

  const anyRunning = useMemo(() => campaigns.some((c) => c.status === "RUNNING"), [campaigns]);

  const filteredCampaigns = useMemo(() => {
    if (historyTab === "active") {
      return campaigns.filter((c) => c.status === "RUNNING" || c.status === "PAUSED");
    }
    if (historyTab === "done") {
      return campaigns.filter((c) => c.status === "COMPLETED" || c.status === "CANCELLED");
    }
    return campaigns;
  }, [campaigns, historyTab]);

  /* -------------------------------- auto-poll ------------------------------- */

  useEffect(() => {
    if (!liveUpdates || !anyRunning) return;
    const timer = setInterval(() => refetchCampaigns(), 5000);
    return () => clearInterval(timer);
  }, [liveUpdates, anyRunning, refetchCampaigns]);

  /* -------------------------------- handlers -------------------------------- */

  function toggleStatus(s: string) {
    setStatuses((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  }

  function insertVariable(v: string) {
    const el = bodyRef.current;
    if (!el) {
      setBody((prev) => `${prev}${v}`);
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    setBody(body.slice(0, start) + v + body.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + v.length;
      el.setSelectionRange(pos, pos);
    });
  }

  function applyTemplate(key: string) {
    const tpl = TEMPLATE_OPTIONS.find((t) => t.key === key);
    if (!tpl) return;
    setSubject(tpl.subject);
    setBody(tpl.body);
  }

  async function handleSend() {
    if (!canSend) return;
    setSending(true);
    try {
      const resp = await apiFetch<CampaignCreateResponse>("/api/campaigns", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim() || undefined,
          channel,
          subject: channel === "EMAIL" ? subject.trim() : undefined,
          body: body.trim(),
          mediaUrl: mediaUrl.trim() || undefined,
          attachments: channel === "EMAIL" && attachments.length ? attachments : undefined,
          // same rules the on-screen count used; the server re-checks suppression
          audience:
            audienceMode === "selected"
              ? { contactIds: pickedIds }
              : {
                  scope: audience.scope,
                  categories: audience.categories,
                  groupNo: audience.groupNo ?? undefined,
                  ...(audienceMode === "all"
                    ? { statuses: SENDABLE_STATUSES }
                    : { statuses, sources: source !== "all" ? [source] : undefined, tag: tag.trim() || undefined }),
                },
        }),
      });
      toast({
        title: resp.waitingFor ? `Campaign queued - ${resp.total} leads` : `Campaign started - ${resp.total} leads`,
        description: resp.note,
      });
      setName("");
      setSubject("");
      setBody("");
      setMediaUrl("");
      setAttachments([]);
      setTag("");
      setPickedIds([]);
      await refetchCampaigns();
      if (audienceMode !== "selected") {
        // that group is done: suggest the next one from fresh numbers
        await groupsApi.refetch();
        setAudience((a) => ({ ...a, groupNo: null }));
      }
      bumpDataVersion();
    } catch (e) {
      toast({
        variant: "destructive",
        title: "Campaign failed to start",
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setSending(false);
    }
  }

  async function handleAction(id: string, action: CampaignAction) {
    setBusyId(id);
    try {
      const updated = await apiFetch<CampaignActionResponse>(`/api/campaigns/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      });
      toast({
        title: ACTION_LABELS[action],
        description:
          action === "retry-failed"
            ? `${updated.retried ?? updated.failed} message(s) will be sent again with humanized delays.`
            : `${updated.name} is now ${updated.status.toLowerCase()}.`,
      });
      setCancelTarget(null);
      await refetchCampaigns();
      bumpDataVersion();
      if (detailId === id) {
        const fresh = await apiFetch<Campaign>(`/api/campaigns/${id}`);
        setDetail(fresh);
      }
    } catch (e) {
      toast({
        variant: "destructive",
        title: "Action failed",
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function openDetails(id: string) {
    setDetailId(id);
    setDetail(null);
    setDetailLoading(true);
    try {
      const data = await apiFetch<Campaign>(`/api/campaigns/${id}`);
      setDetail(data);
    } catch (e) {
      setDetailId(null);
      toast({
        variant: "destructive",
        title: "Failed to load campaign details",
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleRunAutomations() {
    setRunningAutomations(true);
    try {
      const resp = await apiFetch<AutomationsRunResponse>("/api/automations/run", { method: "POST" });
      toast({
        title: "Automations run complete",
        description: `${resp.ownerAlerts} owner alert(s) · ${resp.customerNudges.length} customer nudge(s) · ${resp.cooldownReady} cooldown-ready lead(s) · ${resp.campaignsResumed} campaign(s) resumed.`,
      });
      await refetchCampaigns();
      bumpDataVersion();
    } catch (e) {
      toast({
        variant: "destructive",
        title: "Automation run failed",
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setRunningAutomations(false);
    }
  }

  const detailPending = detail
    ? Math.max(0, detail.total - detail.sent - detail.failed - detail.skipped)
    : 0;

  /* ---------------------------------- render -------------------------------- */

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader
        title="Bulk Campaigns"
        description="Blast Email or WhatsApp to a filtered audience - humanized random delays between every send keep Meta and spam filters happy"
        actions={
          isAdmin && <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-emerald-300 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:border-emerald-500/30 dark:text-emerald-300 dark:hover:bg-emerald-500/10"
            aria-label="Run the automation engine now"
            onClick={handleRunAutomations}
            disabled={runningAutomations}
          >
            {runningAutomations ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
            Run automations now
          </Button>
        }
      />

      {/* Info strip */}
      {settingsApi.loading ? (
        <Skeleton className="h-7 w-80 max-w-full" />
      ) : (
        <div className="flex flex-wrap items-center gap-2" aria-label="Bulk sending info">
          <Badge variant="outline" className="h-auto max-w-full gap-1.5 whitespace-normal py-1 font-normal text-muted-foreground">
            <Clock className="h-3 w-3 text-emerald-600" />
            Humanized delays · WhatsApp {waMin}-{waMax}s · Email {emMin}-{emMax}s
          </Badge>
          <Badge variant="outline" className="h-auto max-w-full gap-1.5 whitespace-normal py-1 font-normal text-muted-foreground">
            <ShieldAlert className="h-3 w-3 text-emerald-600" />
            Not-Interested leads always excluded
          </Badge>
          <Badge variant="outline" className="h-auto max-w-full gap-1.5 whitespace-normal py-1 font-normal text-muted-foreground">
            <Bot className="h-3 w-3 text-emerald-600" />
            Auto-outreach engine: {settings?.autoOutreachEnabled ? "ON" : "OFF"}
          </Badge>
          <Badge variant="outline" className="h-auto max-w-full gap-1.5 whitespace-normal py-1 font-normal text-muted-foreground">
            <Users className="h-3 w-3 text-emerald-600" />
            Max 500 leads per campaign
          </Badge>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-5">
        {/* ------------------------------ LEFT: create ------------------------------ */}
        <Card id="campaign-composer" className="scroll-mt-4 gap-4 p-4 sm:gap-5 sm:p-6 lg:col-span-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-emerald-600" />
              New campaign
            </CardTitle>
            <CardDescription className="mt-1">
              Every message is personalized per lead and sent with random human-like pauses.
            </CardDescription>
          </div>

          {/* Channel */}
          <div className="space-y-1.5">
            <Label>Channel</Label>
            <div className="grid grid-cols-2 gap-2">
              {CHANNELS.map((ch) => {
                const Icon = ch.icon;
                const selected = channel === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setChannel(ch.id)}
                    aria-pressed={selected}
                    aria-label={`Send campaign via ${ch.label}`}
                    className={cn(
                      "flex flex-col items-center gap-1 rounded-lg border px-3 py-3 text-sm font-medium transition-colors",
                      selected
                        ? "border-transparent bg-emerald-600 text-white shadow-sm"
                        : "border-border text-muted-foreground hover:bg-accent hover:text-foreground"
                    )}
                  >
                    <Icon className="h-5 w-5" />
                    {ch.label}
                    <span
                      className={cn(
                        "text-[11px] font-normal",
                        selected ? "text-emerald-100" : "text-muted-foreground/70"
                      )}
                    >
                      {ch.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sending number (WhatsApp goes out from the starter's own number) */}
          {channel === "WHATSAPP" && (
            <div className="space-y-1.5">
              <Label>Sends from</Label>
              <SenderCard onReady={onSender} />
            </div>
          )}

          {/* Name */}
          <div className="space-y-1.5">
            <Label htmlFor="campaign-name">Campaign name (optional)</Label>
            <Input
              id="campaign-name"
              placeholder='e.g. "Diwali offer blast"'
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
            />
          </div>

          <Separator />

          {/* Audience */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label>Audience</Label>
              <AudienceModeTabs value={audienceMode} onChange={setAudienceMode} />
              <Badge
                variant="outline"
                className="border-transparent bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
              >
                <Users className="h-3 w-3" />
                {counting ? "Counting..." : `Will send to ${audienceCount} leads`}
              </Badge>
            </div>
            {audienceMode === "selected" && (
              <ContactPicker channel={channel} selectedIds={pickedIds} onChange={setPickedIds} />
            )}
            {listMode && (
              <>
                <OwnerSelect
                  id="campaign-owner"
                  channel={channel}
                  value={audience.scope}
                  onChange={(scope) => setAudience({ ...audience, scope, groupNo: null })}
                />
                <div className="space-y-1.5">
                  <Label>Lead type</Label>
                  <LeadTypeChips
                    value={audience.categories}
                    onChange={(categories) => setAudience({ ...audience, categories })}
                    counts={summary.byCategory}
                    sending
                    label="Lead type"
                  />
                </div>
              </>
            )}
            {audienceMode === "filter" && (
            <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {AUDIENCE_STATUSES.map((s) => (
                <StatusChip key={s} status={s} selected={statuses.includes(s)} onToggle={() => toggleStatus(s)} />
              ))}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="campaign-source">Lead source</Label>
                <Select value={source} onValueChange={setSource}>
                  <SelectTrigger
                    id="campaign-source"
                    className="w-full"
                    aria-label="Filter audience by lead source"
                  >
                    <SelectValue placeholder="All sources" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All sources</SelectItem>
                    {LEAD_SOURCES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {SOURCE_LABELS[s] ?? s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="campaign-tag">Tag filter (optional)</Label>
                <Input
                  id="campaign-tag"
                  placeholder="e.g. hot, packing"
                  value={tag}
                  onChange={(e) => setTag(e.target.value)}
                  autoComplete="off"
                  aria-label="Filter audience by tag (substring match)"
                />
              </div>
            </div>
            </>
            )}
            {listMode && (
              <div className="space-y-1.5">
                <Label className="flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-emerald-600" />
                  Group (400 leads each)
                </Label>
                <GroupList
                  data={groups}
                  loading={groupsApi.loading}
                  value={audience.groupNo}
                  onPick={(groupNo) => setAudience({ ...audience, groupNo })}
                  wholeCount={groups ? groups.totals.ready : null}
                />
              </div>
            )}
            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
              Not-Interested leads are always excluded automatically.
            </p>
            {!counting && audienceCount === 0 && (
              <p className="flex items-start gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                No leads in this audience - adjust the filters or pick contacts.
              </p>
            )}
            {audienceCount > MAX_RECIPIENTS && (
              <p className="flex items-start gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {audienceCount} leads exceed the {MAX_RECIPIENTS}-per-campaign limit (protects your WhatsApp number from a ban) -{" "}
                {listMode ? "pick a group of 400 above, or narrow the lead type." : "select fewer contacts."}
              </p>
            )}
          </div>

          <Separator />

          {/* Message */}
          <div className="space-y-3">
            {channel === "EMAIL" && (
              <div className="space-y-1.5">
                <Label htmlFor="campaign-subject">Subject</Label>
                <Input
                  id="campaign-subject"
                  placeholder="e.g. Machinery catalog for {{company}}"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  autoComplete="off"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Label htmlFor="campaign-body">Message</Label>
                <span className="text-xs text-muted-foreground">
                  variables are rendered per recipient (name = first name)
                </span>
              </div>
              <Textarea
                id="campaign-body"
                ref={bodyRef}
                className="min-h-[150px] resize-y"
                placeholder={
                  channel === "EMAIL"
                    ? "Hi {{name}}, sharing our latest catalog for {{company}}..."
                    : "Hi {{name}}, can I share our latest machinery catalog?"
                }
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-muted-foreground">Insert:</span>
                {VARIABLE_CHIPS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => insertVariable(v)}
                    aria-label={`Insert variable ${v} into message`}
                    className="rounded-full border bg-muted/60 px-2 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 dark:hover:border-emerald-500/40 dark:hover:bg-emerald-500/10 dark:hover:text-emerald-300"
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <span className="hidden text-xs text-muted-foreground sm:inline">Templates:</span>
              {TEMPLATE_OPTIONS.map((t) => (
                <Button
                  key={t.key}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  aria-label={`Fill message with ${t.label} template`}
                  onClick={() => applyTemplate(t.key)}
                >
                  <Sparkles className="h-3 w-3 text-emerald-600" />
                  {t.label}
                </Button>
              ))}
            </div>

            {channel === "WHATSAPP" ? (
              <MediaPicker idPrefix="campaign-media" label="Attach media (optional)" value={mediaUrl} onChange={setMediaUrl} />
            ) : (
              <div className="space-y-2">
                <Label htmlFor="campaign-media">Media URL (optional)</Label>
                <Input
                  id="campaign-media"
                  type="url"
                  placeholder="https://arceusindia.com/catalog.pdf"
                  value={mediaUrl}
                  onChange={(e) => setMediaUrl(e.target.value)}
                  autoComplete="off"
                />
                <AttachmentPicker idPrefix="campaign-att" value={attachments} onChange={setAttachments} />
                <p className="text-xs text-muted-foreground">
                  Attachments (multiple files allowed) are attached to every email; the media URL is added as a downloadable link.
                </p>
              </div>
            )}
          </div>

          {/* Delay info */}
          <Alert>
            <Info className="h-4 w-4 text-emerald-600" />
            <AlertTitle>Humanized anti-block sending</AlertTitle>
            <AlertDescription>
              {channel === "WHATSAPP"
                ? `Random ${waMin}-${waMax} seconds between every WhatsApp message - Meta cannot detect a bot pattern.`
                : `Random ${emMin}-${emMax}s between emails - spam filters stay calm and your domain stays warm.`}
            </AlertDescription>
          </Alert>
          {channel === "WHATSAPP" && settings && !evolutionConnected && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              WhatsApp sending needs the Evolution API configured in Settings first - without it WhatsApp
              messages will fail. Email campaigns are unaffected.
            </div>
          )}

          {/* Send */}
          <Button
            type="button"
            className="h-11 w-full bg-emerald-600 text-base font-medium text-white hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-700"
            aria-label={`Send campaign to ${audienceCount} leads`}
            onClick={handleSend}
            disabled={!canSend}
          >
            {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
            {sending ? "Starting campaign..." : `Send campaign to ${audienceCount} leads`}
          </Button>
        </Card>

        {/* ------------------------------ RIGHT: history ----------------------------- */}
        <Card className="gap-4 p-4 sm:gap-5 sm:p-6 lg:col-span-3">
          <div className="space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Megaphone className="h-4 w-4 text-teal-600" />
                  Campaign history
                </CardTitle>
                <CardDescription className="mt-1">
                  Latest 30 campaigns, newest first. Auto-refreshes every 5s while something is sending.
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  id="campaigns-live"
                  checked={liveUpdates}
                  onCheckedChange={setLiveUpdates}
                  aria-label="Toggle live campaign updates"
                />
                <Label htmlFor="campaigns-live" className="text-xs text-muted-foreground">
                  Live updates
                </Label>
              </div>
            </div>
            <Tabs value={historyTab} onValueChange={(v) => setHistoryTab(v as HistoryTab)}>
              <TabsList aria-label="Filter campaigns by status">
                <TabsTrigger value="all" className="px-3 text-xs">
                  All
                </TabsTrigger>
                <TabsTrigger value="active" className="px-3 text-xs">
                  Active
                </TabsTrigger>
                <TabsTrigger value="done" className="px-3 text-xs">
                  Done
                </TabsTrigger>
                <TabsTrigger value="groups" className="gap-1 px-3 text-xs">
                  <Layers className="h-3 w-3" />
                  By group
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          <div>
            {historyTab === "groups" ? (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  {overview.data
                    ? `${overview.data.scopeLabel}: ${overview.data.totals.groups} groups, ${overview.data.totals.leads.toLocaleString("en-IN")} leads (${overview.data.totals.ready.toLocaleString("en-IN")} reachable on ${channel === "WHATSAPP" ? "WhatsApp" : "Email"}). `
                    : ""}
                  Every lead sits in one group of 400, oldest leads first. New leads fill a group that has room. Each group shows the {channel === "WHATSAPP" ? "WhatsApp" : "Email"} campaigns it got - when and by whom.
                </p>
                <GroupList data={overview.data} loading={overview.loading} onUse={sendToGroup} />
              </div>
            ) : (
            <>
            {campaignsError && <p className="pb-2 text-sm text-rose-600">{campaignsError}</p>}
            {campaignsLoading ? (
              <div className="space-y-3">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-24 w-full" />
                ))}
              </div>
            ) : filteredCampaigns.length === 0 ? (
              <EmptyState
                icon={Megaphone}
                title="No campaigns yet"
                description="Create your first bulk campaign on the left - each lead gets a personalized, human-paced message."
              />
            ) : (
              <ul className="scrollbar-slim max-h-[70vh] divide-y overflow-y-auto rounded-lg border">
                {filteredCampaigns.map((c) => (
                  <CampaignRow
                    key={c.id}
                    campaign={c}
                    busy={busyId === c.id}
                    onView={() => openDetails(c.id)}
                    onAction={(action) => handleAction(c.id, action)}
                    onCancelRequest={() => setCancelTarget(c)}
                  />
                ))}
              </ul>
            )}
            </>
            )}
          </div>
        </Card>
      </div>

      {/* Cancel confirm dialog */}
      <Dialog open={!!cancelTarget} onOpenChange={(open) => !open && setCancelTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Cancel campaign?</DialogTitle>
            <DialogDescription>
              {cancelTarget?.name}: pending messages will be marked as skipped. Messages already sent are kept.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              aria-label="Keep the campaign running"
              onClick={() => setCancelTarget(null)}
            >
              Keep running
            </Button>
            <Button
              type="button"
              variant="destructive"
              aria-label="Confirm cancelling the campaign"
              onClick={() => cancelTarget && handleAction(cancelTarget.id, "cancel")}
              disabled={busyId === cancelTarget?.id}
            >
              {busyId === cancelTarget?.id ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <XCircle className="h-4 w-4" />
              )}
              Cancel campaign
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Details dialog */}
      <Dialog
        open={!!detailId}
        onOpenChange={(open) => {
          if (!open) {
            setDetailId(null);
            setDetail(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <span className="max-w-full truncate">{detail?.name ?? "Campaign details"}</span>
              {detail && (
                <>
                  <Badge
                    variant="outline"
                    className={cn(
                      "border-transparent font-medium",
                      detail.channel === "WHATSAPP"
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                        : "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                    )}
                  >
                    {detail.channel === "WHATSAPP" ? "WhatsApp" : "Email"}
                  </Badge>
                  <Badge variant="outline" className={cn("font-medium", CAMPAIGN_STATUS_META[detail.status])}>
                    {detail.status}
                  </Badge>
                </>
              )}
            </DialogTitle>
            <DialogDescription>
              {detail
                ? `${detail.channel === "WHATSAPP" ? "WhatsApp" : "Email"} campaign · started ${timeAgo(detail.createdAt)}${detail.completedAt ? ` · finished ${timeAgo(detail.completedAt)}` : ""}`
                : "Loading campaign..."}
            </DialogDescription>
          </DialogHeader>

          {detailLoading || !detail ? (
            <div className="space-y-3">
              <Skeleton className="h-5 w-56" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-48 w-full" />
            </div>
          ) : (
            <div className="space-y-4">
              {/* counters */}
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">Total {detail.total}</Badge>
                <Badge
                  variant="outline"
                  className="border-transparent bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                >
                  Sent {detail.sent}
                </Badge>
                <Badge
                  variant="outline"
                  className="border-transparent bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                >
                  Failed {detail.failed}
                </Badge>
                <Badge variant="outline" className="border-transparent bg-muted text-muted-foreground">
                  Skipped {detail.skipped}
                </Badge>
                <Badge
                  variant="outline"
                  className="border-transparent bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300"
                >
                  Pending {detailPending}
                </Badge>
              </div>

              <Separator />

              {/* message preview */}
              <div className="space-y-1.5">
                {detail.subject && (
                  <p className="text-sm font-medium">
                    <span className="text-muted-foreground">Subject: </span>
                    {detail.subject}
                  </p>
                )}
                <div className="scrollbar-slim max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border bg-accent/40 p-3 text-sm leading-relaxed">
                  {detail.body}
                </div>
                {detail.mediaUrl && (
                  <p className="truncate text-xs text-muted-foreground" title={detail.mediaUrl}>
                    Media: {detail.mediaUrl}
                  </p>
                )}
              </div>

              <Separator />

              {/* recipients */}
              <div className="space-y-1.5">
                <Label>Recipients ({detail.total})</Label>
                <div className="scrollbar-slim max-h-96 overflow-auto rounded-lg border">
                  <table className="w-full min-w-[520px] text-left text-sm">
                    <thead className="sticky top-0 z-10 bg-card">
                      <tr className="border-b bg-muted/50">
                        <th className="px-3 py-2 font-medium">Lead</th>
                        <th className="px-3 py-2 font-medium">To</th>
                        <th className="px-3 py-2 font-medium">Status</th>
                        <th className="px-3 py-2 font-medium">Sent</th>
                        <th className="px-3 py-2 font-medium">Error</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detail.messages ?? []).map((m) => (
                        <tr key={m.id} className="border-b last:border-b-0">
                          <td className="max-w-[150px] truncate px-3 py-2 font-medium" title={m.contact?.company ? `${m.contact.name} - ${m.contact.company}` : m.contact?.name || m.toName || "Unknown"}>
                            {m.contact?.name || m.toName || "Unknown"}
                          </td>
                          <td className="max-w-[170px] truncate px-3 py-2 text-muted-foreground" title={m.to}>
                            {m.to}
                          </td>
                          <td className="px-3 py-2">
                            <Badge
                              variant="outline"
                              className={cn("border-transparent font-medium", MESSAGE_STATUS_META[m.status])}
                            >
                              {m.status}
                            </Badge>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">
                            {m.sentAt ? timeAgo(m.sentAt) : "-"}
                          </td>
                          <td className="max-w-[160px] truncate px-3 py-2 text-xs text-rose-600 dark:text-rose-400" title={m.error ?? undefined}>
                            {m.error || "-"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default CampaignsView;
