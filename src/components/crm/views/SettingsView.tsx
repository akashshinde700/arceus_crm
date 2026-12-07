"use client";

import { useEffect, useState } from "react";
import {
  BellRing,
  Building2,
  CheckCircle2,
  Clock,
  Database,
  Download,
  Info,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquareReply,
  Play,
  Save,
  Send,
  Sparkles,
  Zap,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/crm/shared";
import { MediaPicker } from "@/components/crm/MediaPicker";
import { useToast } from "@/hooks/use-toast";
import { apiFetch, formatMoney, useApi } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { Contact, DashboardStats, Settings } from "@/lib/types";

/* ---------------- Types & constants ---------------- */

const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED"] as const;

const CURRENCY_LABELS: Record<string, string> = {
  INR: "INR - Indian Rupee",
  USD: "USD - US Dollar",
  EUR: "EUR - Euro",
  GBP: "GBP - British Pound",
  AED: "AED - UAE Dirham",
};

interface WaTestResult {
  ok: boolean;
  state?: string;
  error?: string;
}

interface WaLinkResult {
  ok: boolean;
  state?: string;
  qr?: string;
  pairingCode?: string;
  error?: string;
}

/**
 * Live link status of the saved WhatsApp instance + relink flow (QR or
 * pairing code). Polls the state while a QR is shown until it turns "open".
 */
function WaLinkPanel() {
  const [state, setState] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [linking, setLinking] = useState(false);
  const [link, setLink] = useState<WaLinkResult | null>(null);

  const refresh = async () => {
    try {
      const r = await apiFetch<{ configured: boolean; state: string }>("/api/whatsapp/connection");
      setState(r.state);
      return r.state;
    } catch {
      setState("unknown");
      return "unknown";
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  // While a QR / pairing code is on screen, poll until the phone links it.
  useEffect(() => {
    if (!link?.qr && !link?.pairingCode) return;
    let tries = 0;
    const t = setInterval(async () => {
      tries += 1;
      const s = await refresh();
      if (s === "open" || tries >= 40) {
        clearInterval(t);
        if (s === "open") setLink(null);
      }
    }, 4000);
    return () => clearInterval(t);
  }, [link]);

  const startLink = async () => {
    setLinking(true);
    setLink(null);
    try {
      const res = await fetch("/api/whatsapp/connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone.trim() || undefined }),
        signal: AbortSignal.timeout(60_000),
      });
      const data = (await res.json().catch(() => ({}))) as WaLinkResult;
      setLink(res.ok ? data : { ok: false, error: data.error || `HTTP ${res.status}` });
      if (data.state) setState(data.state);
    } catch (e) {
      setLink({ ok: false, error: e instanceof Error ? e.message : "Relink failed" });
    } finally {
      setLinking(false);
    }
  };

  const open = state === "open";
  const notConfigured = state === "not_configured";

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">WhatsApp link status:</span>
        {state === null ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : open ? (
          <Badge className="border-transparent bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
            Connected
          </Badge>
        ) : (
          <Badge className="border-transparent bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
            {notConfigured ? "Not configured" : `Disconnected (${state})`}
          </Badge>
        )}
        <Button variant="ghost" size="sm" onClick={() => void refresh()}>
          Refresh
        </Button>
      </div>

      {!open && !notConfigured && state !== null && (
        <>
          <p className="text-xs text-muted-foreground">
            Messages and media cannot be sent until the number is linked again. Optionally enter the WhatsApp number
            to also get a pairing code (WhatsApp &gt; Linked devices &gt; Link a device &gt; Link with phone number instead).
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="max-w-[220px]"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="WhatsApp number (optional)"
              inputMode="tel"
            />
            <Button onClick={startLink} disabled={linking}>
              {linking ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
              {link?.qr || link?.pairingCode ? "Get new code" : "Relink WhatsApp"}
            </Button>
          </div>
        </>
      )}

      {link && !link.ok && (
        <p className="text-xs font-medium text-rose-600 dark:text-rose-400" role="alert">
          {link.error || "Relink failed"}
        </p>
      )}
      {link?.pairingCode && (
        <p className="text-sm">
          Pairing code: <span className="font-mono text-lg font-semibold tracking-widest">{link.pairingCode}</span>
        </p>
      )}
      {link?.qr && (
        <div className="space-y-1">
          <img src={link.qr} alt="WhatsApp link QR code" className="h-56 w-56 rounded border bg-white p-2" />
          <p className="text-xs text-muted-foreground">
            Scan from WhatsApp &gt; Linked devices &gt; Link a device. Codes expire in about a minute - click
            &quot;Get new code&quot; if it stops working. This panel updates automatically once linked.
          </p>
        </div>
      )}
    </div>
  );
}

interface AutomationRunResult {
  ownerAlerts: number;
  customerNudges: { whatsapp: boolean; email: boolean; contact: string }[];
  cooldownReady: number;
  touches: { contact: string; whatsapp: boolean; email: boolean }[];
  campaignsResumed?: number;
  enrichment?: { checked: number; enriched: number; enrolled: number } | null;
  errors?: string[];
}

interface AiTestResult {
  ok: boolean;
  provider?: string;
  reply?: string;
  tried?: string[];
  note?: string;
  hint?: string;
  error?: string;
}

/* ---------------- Small building blocks ---------------- */

function SettingsCard({
  icon: Icon,
  title,
  description,
  children,
  className,
  tone,
  badge,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  children: React.ReactNode;
  className?: string;
  tone?: "emerald" | "violet";
  badge?: React.ReactNode;
}) {
  const iconWrapClass =
    tone === "emerald"
      ? "bg-emerald-100 dark:bg-emerald-500/15"
      : tone === "violet"
        ? "bg-violet-100 dark:bg-violet-500/15"
        : "bg-muted";
  const iconClass =
    tone === "emerald"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "violet"
        ? "text-violet-600 dark:text-violet-400"
        : "text-muted-foreground";
  return (
    <Card className={cn("p-4 sm:p-6", className)}>
      <div className="flex items-center gap-3">
        <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", iconWrapClass)}>
          <Icon className={cn("h-4 w-4", iconClass)} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold leading-tight">{title}</h2>
            {badge}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        </div>
      </div>
      <div className="mt-5">{children}</div>
    </Card>
  );
}

function Field({
  label,
  htmlFor,
  children,
  hint,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="grid grid-cols-1 gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function DataCount({ label, value, tone }: { label: string; value: number | undefined; tone?: string }) {
  return (
    <div className="rounded-lg bg-muted/50 px-2.5 py-2">
      <p className="text-[11px] leading-none text-muted-foreground">{label}</p>
      <p className={`mt-1.5 text-sm font-semibold tabular-nums ${tone ?? ""}`}>
        {value === undefined ? "-" : value.toLocaleString("en-IN")}
      </p>
    </div>
  );
}

/* ---------------- Main view ---------------- */

export function SettingsView() {
  const { toast } = useToast();
  const dataVersion = useCrmStore((s) => s.dataVersion);
  const bumpDataVersion = useCrmStore((s) => s.bumpDataVersion);

  const { data: settings, loading, error, refetch } = useApi<Settings>("/api/settings", [dataVersion]);
  const { data: stats } = useApi<DashboardStats>("/api/stats", [dataVersion]);

  const [companyName, setCompanyName] = useState("");
  const [currency, setCurrency] = useState<string>("INR");
  const [emailSignature, setEmailSignature] = useState("");
  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState("587");
  const [smtpSecure, setSmtpSecure] = useState(false);
  const [smtpUser, setSmtpUser] = useState("");
  const [smtpPass, setSmtpPass] = useState("");
  const [waUrl, setWaUrl] = useState("");
  const [waKey, setWaKey] = useState("");
  const [waInstance, setWaInstance] = useState("");

  // Automation engine
  const [autoOutreachEnabled, setAutoOutreachEnabled] = useState(true);
  const [autoOutreachEmailSubject, setAutoOutreachEmailSubject] = useState("");
  const [autoOutreachEmailBody, setAutoOutreachEmailBody] = useState("");
  const [autoOutreachWaBody, setAutoOutreachWaBody] = useState("");
  const [autoOutreachMediaUrl, setAutoOutreachMediaUrl] = useState("");
  const [waDelayMinSec, setWaDelayMinSec] = useState("12");
  const [waDelayMaxSec, setWaDelayMaxSec] = useState("120");
  const [emailDelayMinSec, setEmailDelayMinSec] = useState("3");
  const [emailDelayMaxSec, setEmailDelayMaxSec] = useState("10");
  const [missedFollowUpDays, setMissedFollowUpDays] = useState("10");
  const [followUpNudgeWaBody, setFollowUpNudgeWaBody] = useState("");
  const [followUpNudgeEmailSubject, setFollowUpNudgeEmailSubject] = useState("");
  const [followUpNudgeEmailBody, setFollowUpNudgeEmailBody] = useState("");
  const [notInterestedCooldownDays, setNotInterestedCooldownDays] = useState("10");
  const [indiamartApiKey, setIndiamartApiKey] = useState("");
  const [metaVerifyToken, setMetaVerifyToken] = useState("");
  const [appBaseUrl, setAppBaseUrl] = useState("");

  // Full autopilot (enrichment / touches / digest / AI agents)
  const [autoEnrichEnabled, setAutoEnrichEnabled] = useState(true);
  const [autoEnrichPerTick, setAutoEnrichPerTick] = useState("8");
  const [autoTouchEnabled, setAutoTouchEnabled] = useState(true);
  const [autoTouchDays, setAutoTouchDays] = useState("4");
  const [autoTouchWaBody, setAutoTouchWaBody] = useState("");
  const [autoTouchEmailSubject, setAutoTouchEmailSubject] = useState("");
  const [autoTouchEmailBody, setAutoTouchEmailBody] = useState("");
  const [dailyDigestEnabled, setDailyDigestEnabled] = useState(true);
  const [aiAgentsAutoRun, setAiAgentsAutoRun] = useState(true);
  // reply intent autopilot + auto re-approach
  const [autoIntentEnabled, setAutoIntentEnabled] = useState(true);
  const [autoDealEnabled, setAutoDealEnabled] = useState(true);
  const [autoReapproachEnabled, setAutoReapproachEnabled] = useState(true);
  const [autoReapproachEmailSubject, setAutoReapproachEmailSubject] = useState("");
  const [autoReapproachEmailBody, setAutoReapproachEmailBody] = useState("");
  // quiet send window (autopilot politeness)
  const [sendWindowEnabled, setSendWindowEnabled] = useState(true);
  const [sendWindowStartHour, setSendWindowStartHour] = useState("9");
  const [sendWindowEndHour, setSendWindowEndHour] = useState("21");
  const [enrichPending, setEnrichPending] = useState<number | null>(null);

  // AI lead generation providers
  const [glmApiKey, setGlmApiKey] = useState("");
  const [glmModel, setGlmModel] = useState("");
  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [nvidiaApiKey, setNvidiaApiKey] = useState("");
  const [openrouterApiKey, setOpenrouterApiKey] = useState("");
  const [openrouterModel, setOpenrouterModel] = useState("");
  const [claudeApiKey, setClaudeApiKey] = useState("");
  const [claudeModel, setClaudeModel] = useState("");

  // Auto-reply engine (unified inbox)
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(true);
  const [autoReplyAiEnabled, setAutoReplyAiEnabled] = useState(true);
  const [autoReplyGreeting, setAutoReplyGreeting] = useState("");
  const [autoReplyAwayBody, setAutoReplyAwayBody] = useState("");
  const [businessHoursEnabled, setBusinessHoursEnabled] = useState(false);
  const [businessHoursStart, setBusinessHoursStart] = useState("9");
  const [businessHoursEnd, setBusinessHoursEnd] = useState("19");
  const [autoReplyCooldownMin, setAutoReplyCooldownMin] = useState("30");
  const [aiReplyPersona, setAiReplyPersona] = useState("");
  const [notifyOnAutoReply, setNotifyOnAutoReply] = useState(true);
  const [savingAutoReply, setSavingAutoReply] = useState(false);

  const [savingCompany, setSavingCompany] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const [savingGateway, setSavingGateway] = useState(false);
  const [testing, setTesting] = useState(false);
  const [waResult, setWaResult] = useState<WaTestResult | null>(null);
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [smtpTestTo, setSmtpTestTo] = useState("");
  const [exporting, setExporting] = useState(false);
  const [savingAutomation, setSavingAutomation] = useState(false);
  const [runningAutomations, setRunningAutomations] = useState(false);
  const [savingAi, setSavingAi] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [aiActiveProvider, setAiActiveProvider] = useState<string | null>(null);

  // Hydrate local form state once settings arrive (and after each save refetch)
  useEffect(() => {
    if (!settings) return;
    const t = setTimeout(() => {
      setCompanyName(settings.companyName || "");
      setCurrency(settings.currency || "INR");
      setEmailSignature(settings.emailSignature || "");
      setSmtpHost(settings.smtpHost || "");
      setSmtpPort(String(settings.smtpPort || 587));
      setSmtpSecure(Boolean(settings.smtpSecure));
      setSmtpUser(settings.smtpUser || "");
      setSmtpPass(settings.smtpPass || "");
      setWaUrl(settings.evolutionApiUrl || "");
      setWaKey(settings.evolutionApiKey || "");
      setWaInstance(settings.evolutionInstance || "");
      setAutoOutreachEnabled(Boolean(settings.autoOutreachEnabled));
      setAutoOutreachEmailSubject(settings.autoOutreachEmailSubject || "");
      setAutoOutreachEmailBody(settings.autoOutreachEmailBody || "");
      setAutoOutreachWaBody(settings.autoOutreachWaBody || "");
      setAutoOutreachMediaUrl(settings.autoOutreachMediaUrl || "");
      setWaDelayMinSec(String(settings.waDelayMinSec ?? 12));
      setWaDelayMaxSec(String(settings.waDelayMaxSec ?? 120));
      setEmailDelayMinSec(String(settings.emailDelayMinSec ?? 3));
      setEmailDelayMaxSec(String(settings.emailDelayMaxSec ?? 10));
      setMissedFollowUpDays(String(settings.missedFollowUpDays ?? 10));
      setFollowUpNudgeWaBody(settings.followUpNudgeWaBody || "");
      setFollowUpNudgeEmailSubject(settings.followUpNudgeEmailSubject || "");
      setFollowUpNudgeEmailBody(settings.followUpNudgeEmailBody || "");
      setNotInterestedCooldownDays(String(settings.notInterestedCooldownDays ?? 10));
      setIndiamartApiKey(settings.indiamartApiKey || "");
      setMetaVerifyToken(settings.metaVerifyToken || "");
      setAppBaseUrl(settings.appBaseUrl || "");
      setGlmApiKey(settings.glmApiKey || "");
      setGlmModel(settings.glmModel || "glm-4-flash");
      setGeminiApiKey(settings.geminiApiKey || "");
      setNvidiaApiKey(settings.nvidiaApiKey || "");
      setOpenrouterApiKey(settings.openrouterApiKey || "");
      setOpenrouterModel(settings.openrouterModel || "");
      setClaudeApiKey(settings.claudeApiKey || "");
      setClaudeModel(settings.claudeModel || "claude-3-5-haiku-20241022");
      setAutoReplyEnabled(Boolean(settings.autoReplyEnabled));
      setAutoReplyAiEnabled(Boolean(settings.autoReplyAiEnabled));
      setAutoReplyGreeting(settings.autoReplyGreeting || "");
      setAutoReplyAwayBody(settings.autoReplyAwayBody || "");
      setBusinessHoursEnabled(Boolean(settings.businessHoursEnabled));
      setBusinessHoursStart(String(settings.businessHoursStart ?? 9));
      setBusinessHoursEnd(String(settings.businessHoursEnd ?? 19));
      setAutoReplyCooldownMin(String(settings.autoReplyCooldownMin ?? 30));
      setAiReplyPersona(settings.aiReplyPersona || "");
      setNotifyOnAutoReply(Boolean(settings.notifyOnAutoReply));
      setAutoEnrichEnabled(Boolean(settings.autoEnrichEnabled));
      setAutoEnrichPerTick(String(settings.autoEnrichPerTick ?? 8));
      setAutoTouchEnabled(Boolean(settings.autoTouchEnabled));
      setAutoTouchDays(String(settings.autoTouchDays ?? 4));
      setAutoTouchWaBody(settings.autoTouchWaBody || "");
      setAutoTouchEmailSubject(settings.autoTouchEmailSubject || "");
      setAutoTouchEmailBody(settings.autoTouchEmailBody || "");
      setDailyDigestEnabled(Boolean(settings.dailyDigestEnabled));
      setAiAgentsAutoRun(Boolean(settings.aiAgentsAutoRun));
      setAutoIntentEnabled(Boolean(settings.autoIntentEnabled ?? true));
      setAutoDealEnabled(Boolean(settings.autoDealEnabled ?? true));
      setAutoReapproachEnabled(Boolean(settings.autoReapproachEnabled ?? true));
      setAutoReapproachEmailSubject(settings.autoReapproachEmailSubject || "");
      setAutoReapproachEmailBody(settings.autoReapproachEmailBody || "");
      setSendWindowEnabled(Boolean(settings.sendWindowEnabled ?? true));
      setSendWindowStartHour(String(settings.sendWindowStartHour ?? 9));
      setSendWindowEndHour(String(settings.sendWindowEndHour ?? 21));
    }, 0);
    return () => clearTimeout(t);
  }, [settings]);

  const putSettings = async (patch: Partial<Settings>): Promise<boolean> => {
    try {
      await apiFetch<Settings>("/api/settings", { method: "PUT", body: JSON.stringify(patch) });
      toast({ title: "Settings saved" });
      bumpDataVersion();
      refetch();
      return true;
    } catch (e) {
      toast({ title: "Could not save settings", description: e instanceof Error ? e.message : "Please try again." });
      return false;
    }
  };

  const saveCompany = async () => {
    if (!companyName.trim()) {
      toast({ title: "Company name is required", description: "Enter a name before saving." });
      return;
    }
    setSavingCompany(true);
    await putSettings({ companyName: companyName.trim(), currency });
    setSavingCompany(false);
  };

  const saveEmail = async () => {
    setSavingEmail(true);
    await putSettings({
      emailSignature,
      smtpHost: smtpHost.trim(),
      smtpPort: Math.max(1, Math.min(65535, Number(smtpPort) || 587)),
      smtpSecure,
      smtpUser: smtpUser.trim(),
      smtpPass,
    });
    setSavingEmail(false);
  };

  const testSmtp = async () => {
    setTestingSmtp(true);
    try {
      const res = await apiFetch<{ ok: boolean; response?: string; error?: string }>("/api/emails/test", {
        method: "POST",
        body: JSON.stringify({ to: smtpTestTo.trim() || undefined }),
      });
      if (res.ok) {
        toast({ title: "Test email sent", description: res.response || "SMTP server accepted the message. Check the inbox." });
      } else {
        toast({ title: "SMTP test failed", description: res.error, variant: "destructive" });
      }
    } catch (e) {
      toast({ title: "SMTP test failed", description: e instanceof Error ? e.message : "Connection failed.", variant: "destructive" });
    } finally {
      setTestingSmtp(false);
    }
  };

  const saveGateway = async () => {
    setSavingGateway(true);
    await putSettings({
      evolutionApiUrl: waUrl.trim(),
      evolutionApiKey: waKey,
      evolutionInstance: waInstance.trim(),
    });
    setSavingGateway(false);
  };

  const saveAutomation = async () => {
    // Numbers are parsed on save; if min > max the pair is swapped so ranges stay valid.
    const parsePair = (minRaw: string, maxRaw: string, fallbackMin: number, fallbackMax: number): [number, number] => {
      const min = Math.max(0, Number(minRaw) || fallbackMin);
      const max = Math.max(0, Number(maxRaw) || fallbackMax);
      return min <= max ? [min, max] : [max, min];
    };
    const [waMin, waMax] = parsePair(waDelayMinSec, waDelayMaxSec, 12, 120);
    const [emailMin, emailMax] = parsePair(emailDelayMinSec, emailDelayMaxSec, 3, 10);
    setSavingAutomation(true);
    await putSettings({
      autoOutreachEnabled,
      autoOutreachEmailSubject: autoOutreachEmailSubject.trim(),
      autoOutreachEmailBody,
      autoOutreachWaBody,
      autoOutreachMediaUrl: autoOutreachMediaUrl.trim(),
      waDelayMinSec: waMin,
      waDelayMaxSec: waMax,
      emailDelayMinSec: emailMin,
      emailDelayMaxSec: emailMax,
      missedFollowUpDays: Math.max(1, Number(missedFollowUpDays) || 10),
      followUpNudgeWaBody,
      followUpNudgeEmailSubject: followUpNudgeEmailSubject.trim(),
      followUpNudgeEmailBody,
      notInterestedCooldownDays: Math.max(1, Number(notInterestedCooldownDays) || 10),
      // Full autopilot
      autoEnrichEnabled,
      autoEnrichPerTick: Math.max(1, Math.min(20, Number(autoEnrichPerTick) || 8)),
      autoTouchEnabled,
      autoTouchDays: Math.max(1, Math.min(30, Number(autoTouchDays) || 4)),
      autoTouchWaBody,
      autoTouchEmailSubject: autoTouchEmailSubject.trim(),
      autoTouchEmailBody,
      dailyDigestEnabled,
      aiAgentsAutoRun,
      autoIntentEnabled,
      autoDealEnabled,
      autoReapproachEnabled,
      autoReapproachEmailSubject: autoReapproachEmailSubject.trim(),
      autoReapproachEmailBody,
      sendWindowEnabled,
      sendWindowStartHour: Math.max(0, Math.min(23, Number(sendWindowStartHour) || 9)),
      sendWindowEndHour: Math.max(0, Math.min(23, Number(sendWindowEndHour) || 21)),
      indiamartApiKey: indiamartApiKey.trim(),
      metaVerifyToken: metaVerifyToken.trim(),
      appBaseUrl: appBaseUrl.trim(),
    });
    setSavingAutomation(false);
  };

  const saveAutoReply = async () => {
    setSavingAutoReply(true);
    await putSettings({
      autoReplyEnabled,
      autoReplyAiEnabled,
      autoReplyGreeting,
      autoReplyAwayBody,
      businessHoursEnabled,
      businessHoursStart: Math.max(0, Math.min(23, Number(businessHoursStart) || 9)),
      businessHoursEnd: Math.max(1, Math.min(24, Number(businessHoursEnd) || 19)),
      autoReplyCooldownMin: Math.max(1, Math.min(720, Number(autoReplyCooldownMin) || 30)),
      aiReplyPersona,
      notifyOnAutoReply,
    });
    setSavingAutoReply(false);
  };

  const runAutomationsNow = async () => {
    setRunningAutomations(true);
    try {
      const res = await apiFetch<AutomationRunResult>("/api/automations/run", { method: "POST" });
      const resumed = res.campaignsResumed ?? 0;
      const enriched = res.enrichment?.enriched ?? 0;
      toast({
        title: "Automations run complete",
        description: `${res.ownerAlerts} alert(s), ${res.customerNudges.length} reminder(s), ${res.touches.length} auto touch(es), ${res.cooldownReady} re-approach lead(s), ${enriched} lead(s) enriched, ${resumed} campaign(s) resumed.`,
      });
      bumpDataVersion();
    } catch (e) {
      toast({
        title: "Automation run failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setRunningAutomations(false);
    }
  };

  const runEnrichmentNow = async () => {
    setRunningAutomations(true);
    try {
      const res = await apiFetch<{ checked: number; enriched: number; skipped: number; enrolled: number; note: string }>("/api/enrich", {
        method: "POST",
        body: JSON.stringify({ limit: 8 }),
      });
      toast({ title: `Enrichment pass: ${res.enriched} enriched`, description: res.note });
      bumpDataVersion();
    } catch (e) {
      toast({ title: "Enrichment failed", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setRunningAutomations(false);
    }
  };

  const testGateway = async () => {
    const hasKey = Boolean(waKey.trim() || settings?.configuredSecrets?.evolutionApiKey);
    if (!waUrl.trim() || !hasKey || !waInstance.trim()) {
      setWaResult({ ok: false, error: "Fill in the API URL, API key and instance name first." });
      return;
    }
    setTesting(true);
    setWaResult(null);
    try {
      const res = await apiFetch<WaTestResult>("/api/whatsapp/send", {
        method: "POST",
        body: JSON.stringify({ url: waUrl.trim(), apiKey: waKey.trim() || undefined, instance: waInstance.trim(), useSavedKey: !waKey.trim() }),
      });
      setWaResult(res);
    } catch (e) {
      setWaResult({ ok: false, error: e instanceof Error ? e.message : "Connection failed." });
    } finally {
      setTesting(false);
    }
  };

  const saveAiKeys = async () => {
    setSavingAi(true);
    await putSettings({
      glmApiKey: glmApiKey.trim(),
      glmModel: glmModel.trim() || "glm-4-flash",
      geminiApiKey: geminiApiKey.trim(),
      nvidiaApiKey: nvidiaApiKey.trim(),
      openrouterApiKey: openrouterApiKey.trim(),
      openrouterModel: openrouterModel.trim() || "nvidia/nemotron-3.5-lightning:free",
      claudeApiKey: claudeApiKey.trim(),
      claudeModel: claudeModel.trim() || "claude-3-5-haiku-20241022",
    });
    setSavingAi(false);
  };

  const testAiProviders = async () => {
    setTestingAi(true);
    try {
      // apiFetch throws on non-2xx and would drop the `hint` of the 502 body, so read the probe response directly.
      const res = await fetch("/api/ai/test", { method: "POST", headers: { "Content-Type": "application/json" } });
      const data = (await res.json().catch(() => null)) as AiTestResult | null;
      if (res.ok && data?.ok && data.provider) {
        setAiActiveProvider(data.provider);
        toast({
          title: `AI online via ${data.provider}`,
          description: data.note || data.reply || "The fallback chain is answering.",
        });
      } else {
        setAiActiveProvider(null);
        toast({
          title: "AI test failed",
          description: data?.hint || data?.error || "All providers failed. Save a fallback key above and try again.",
          variant: "destructive",
        });
      }
    } catch (e) {
      setAiActiveProvider(null);
      toast({
        title: "AI test failed",
        description: e instanceof Error ? e.message : "Connection failed.",
        variant: "destructive",
      });
    } finally {
      setTestingAi(false);
    }
  };

  const enableNotifications = async () => {
    try {
      const mod = await import("@/components/crm/pwa");
      const granted = await mod.requestNotificationPermission();
      if (granted) {
        toast({
          title: "Browser notifications enabled",
          description: "Follow-up reminders will pop up even when Arceus CRM is in a background tab.",
        });
      } else {
        toast({
          title: "Notifications not enabled",
          description: "Your browser blocked the request. Allow notifications for this site in its settings.",
        });
      }
    } catch (e) {
      toast({
        title: "Could not enable notifications",
        description: e instanceof Error ? e.message : "Please try again.",
      });
    }
  };

  const exportLeadsCsv = async () => {
    setExporting(true);
    try {
      const contacts = await apiFetch<Contact[]>("/api/contacts");
      const escapeCsv = (v: string | number | null | undefined): string => {
        const s = v === null || v === undefined ? "" : String(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const header = ["name", "email", "phone", "company", "city", "status", "source", "score", "owner"];
      const rows = contacts.map((c) =>
        [
          c.name,
          c.email ?? "",
          c.phone ?? "",
          c.company ?? "",
          c.city ?? "",
          c.status,
          c.source,
          c.score,
          c.assignedTo?.name ?? "",
        ]
          .map(escapeCsv)
          .join(",")
      );
      const csv = [header.join(","), ...rows].join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `pulsecrm-leads-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast({ title: "Export ready", description: `${contacts.length} leads exported to CSV.` });
    } catch (e) {
      toast({ title: "Export failed", description: e instanceof Error ? e.message : "Please try again." });
    } finally {
      setExporting(false);
    }
  };

  const totalWon = stats ? formatMoney(stats.deals.wonValue, currency) : "-";

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="Settings" description="Company profile, WhatsApp gateway and email preferences" />

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-72 rounded-xl" />
          ))}
        </div>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <p className="text-sm font-medium text-destructive">{error}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>
            Try again
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 sm:gap-6 lg:grid-cols-2">
          {/* Company */}
          <SettingsCard icon={Building2} title="Company" description="Your business identity used across the CRM">
            <div className="grid grid-cols-1 gap-4">
              <Field label="Company name" htmlFor="company-name">
                <Input
                  id="company-name"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Arceus India"
                />
              </Field>
              <Field label="Currency" htmlFor="currency" hint="Used for deal values across dashboards and pipelines.">
                <Select value={currency} onValueChange={(v) => setCurrency(v)}>
                  <SelectTrigger id="currency" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {CURRENCY_LABELS[c]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <div className="mt-5 flex justify-end">
              <Button onClick={saveCompany} disabled={savingCompany}>
                {savingCompany ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save changes
              </Button>
            </div>
          </SettingsCard>

          {/* Email sending */}
          <SettingsCard icon={Mail} title="Email sending" description="Signature and optional SMTP delivery">
            <div className="grid grid-cols-1 gap-4">
              <Field label="Email signature" htmlFor="email-signature" hint="Appended to every email sent from Arceus CRM.">
                <Textarea
                  id="email-signature"
                  rows={4}
                  value={emailSignature}
                  onChange={(e) => setEmailSignature(e.target.value)}
                  placeholder={"Best regards,\nSales Team\nArceus India | +91 20 1234 5678"}
                  className="scrollbar-slim"
                />
              </Field>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field label="SMTP host" htmlFor="smtp-host">
                  <Input
                    id="smtp-host"
                    value={smtpHost}
                    onChange={(e) => setSmtpHost(e.target.value)}
                    placeholder="smtp.gmail.com"
                  />
                </Field>
                <Field label="SMTP user" htmlFor="smtp-user">
                  <Input
                    id="smtp-user"
                    value={smtpUser}
                    onChange={(e) => setSmtpUser(e.target.value)}
                    placeholder="you@company.com"
                  />
                </Field>
                <Field label="SMTP password" htmlFor="smtp-pass">
                  <Input
                    id="smtp-pass"
                    type="password"
                    value={smtpPass}
                    onChange={(e) => setSmtpPass(e.target.value)}
                    placeholder={settings?.configuredSecrets?.smtpPass ? "Configured (leave blank to keep)" : "App password"}
                  />
                </Field>
                <Field label="Port" htmlFor="smtp-port" hint="587 = STARTTLS, 465 = SSL/TLS">
                  <Input
                    id="smtp-port"
                    inputMode="numeric"
                    value={smtpPort}
                    onChange={(e) => setSmtpPort(e.target.value.replace(/[^0-9]/g, ""))}
                    placeholder="587"
                  />
                </Field>
                <div className="flex flex-col justify-between gap-2 sm:col-span-2">
                  <div className="flex items-center justify-between rounded-lg border px-3 py-2.5">
                    <div className="min-w-0">
                      <Label htmlFor="smtp-secure" className="text-sm font-medium">SSL / TLS encryption</Label>
                      <p className="text-xs text-muted-foreground">Turn off for STARTTLS on port 587</p>
                    </div>
                    <Switch id="smtp-secure" checked={smtpSecure} onCheckedChange={setSmtpSecure} />
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      value={smtpTestTo}
                      onChange={(e) => setSmtpTestTo(e.target.value)}
                      placeholder="Test email to... (optional)"
                      className="flex-1"
                    />
                    <Button variant="outline" onClick={testSmtp} disabled={testingSmtp || !smtpHost.trim() || !smtpUser.trim() || (!smtpPass && !settings?.configuredSecrets?.smtpPass)}>
                      {testingSmtp ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      Send test
                    </Button>
                  </div>
                </div>
              </div>
              <Alert className={smtpHost && smtpUser && (smtpPass || settings?.configuredSecrets?.smtpPass) ? "border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300" : "border-amber-500/30 bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"}>
                {smtpHost && smtpUser && (smtpPass || settings?.configuredSecrets?.smtpPass) ? <CheckCircle2 className="h-4 w-4" /> : <Info className="h-4 w-4" />}
                <AlertTitle>{smtpHost && smtpUser && (smtpPass || settings?.configuredSecrets?.smtpPass) ? "Real delivery is ON" : "SMTP is optional"}</AlertTitle>
                <AlertDescription>
                  {smtpHost && smtpUser && (smtpPass || settings?.configuredSecrets?.smtpPass)
                    ? "Emails will be delivered for real via SMTP. Failed sends are logged in the outbox with the error."
                    : "Emails are logged in the outbox in demo mode. Fill host, user and password above to deliver real emails."}
                </AlertDescription>
              </Alert>
            </div>
            <div className="mt-5 flex justify-end">
              <Button onClick={saveEmail} disabled={savingEmail}>
                {savingEmail ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save changes
              </Button>
            </div>
          </SettingsCard>

          {/* WhatsApp gateway */}
          <SettingsCard icon={MessageCircle} title="WhatsApp gateway (Evolution API)" description="Connect your self-hosted sending gateway">
            <div className="grid grid-cols-1 gap-4">
              <Field label="API URL" htmlFor="wa-url">
                <Input
                  id="wa-url"
                  value={waUrl}
                  onChange={(e) => setWaUrl(e.target.value)}
                  placeholder="https://your-evolution-api:8080"
                />
              </Field>
              <Field label="API key" htmlFor="wa-key">
                <Input
                  id="wa-key"
                  type="password"
                  value={waKey}
                  onChange={(e) => setWaKey(e.target.value)}
                  placeholder={settings?.configuredSecrets?.evolutionApiKey ? "Configured (leave blank to keep)" : "Your Evolution API key"}
                />
              </Field>
              <Field label="Instance" htmlFor="wa-instance">
                <Input
                  id="wa-instance"
                  value={waInstance}
                  onChange={(e) => setWaInstance(e.target.value)}
                  placeholder="pulsecrm"
                />
              </Field>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="outline" onClick={testGateway} disabled={testing}>
                  {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                  Test connection
                </Button>
                {waResult &&
                  (waResult.ok ? (
                    <Badge className="border-transparent bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                      Connected - state: {waResult.state || "unknown"}
                    </Badge>
                  ) : (
                    <span className="text-xs font-medium text-rose-600 dark:text-rose-400" role="alert">
                      {waResult.error || "Connection failed"}
                    </span>
                  ))}
              </div>
              <WaLinkPanel />
              <p className="text-xs leading-relaxed text-muted-foreground">
                When connected, WhatsApp messages are sent automatically via your self-hosted Evolution API
                (github.com/EvolutionAPI/evolution-api). Otherwise one-tap wa.me deep links are used.
              </p>
            </div>
            <div className="mt-5 flex justify-end">
              <Button onClick={saveGateway} disabled={savingGateway}>
                {savingGateway ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save gateway
              </Button>
            </div>
          </SettingsCard>

          {/* AI lead generation providers */}
          <SettingsCard
            icon={Sparkles}
            tone="violet"
            title="AI Lead Generation - Providers"
            description="Optional free API keys powering AI lead discovery, scoring and drafting"
            badge={
              aiActiveProvider ? (
                <Badge className="border-transparent bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  AI active - {aiActiveProvider}
                </Badge>
              ) : undefined
            }
          >
            <div className="grid grid-cols-1 gap-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field
                  label="GLM API key (Zhipu BigModel)"
                  htmlFor="glm-key"
                  hint="Key from api.z.ai or open.bigmodel.cn - used FIRST for all AI (hunting, scoring, auto-replies)"
                >
                  <Input
                    id="glm-key"
                    type="password"
                    aria-label="GLM API key (Zhipu BigModel)"
                    value={glmApiKey}
                    onChange={(e) => setGlmApiKey(e.target.value)}
                    placeholder={settings?.configuredSecrets?.glmApiKey ? "Configured (leave blank to keep)" : "Paste your BigModel key"}
                  />
                </Field>
                <Field
                  label="GLM model"
                  htmlFor="glm-model"
                  hint="glm-4-flash (free) | glm-4.6 | glm-4-plus ..."
                >
                  <Input
                    id="glm-model"
                    aria-label="GLM model"
                    value={glmModel}
                    onChange={(e) => setGlmModel(e.target.value)}
                    placeholder="glm-4-flash"
                  />
                </Field>
                <Field
                  label="Google Gemini API key"
                  htmlFor="gemini-key"
                  hint="Free key from aistudio.google.com - model gemini-2.0-flash"
                >
                  <Input
                    id="gemini-key"
                    type="password"
                    aria-label="Google Gemini API key"
                    value={geminiApiKey}
                    onChange={(e) => setGeminiApiKey(e.target.value)}
                    placeholder={settings?.configuredSecrets?.geminiApiKey ? "Configured (leave blank to keep)" : "Paste your Gemini key"}
                  />
                </Field>
                <Field
                  label="NVIDIA API key"
                  htmlFor="nvidia-key"
                  hint="Free key from build.nvidia.com - model mistral-large-4.1"
                >
                  <Input
                    id="nvidia-key"
                    type="password"
                    aria-label="NVIDIA API key"
                    value={nvidiaApiKey}
                    onChange={(e) => setNvidiaApiKey(e.target.value)}
                    placeholder={settings?.configuredSecrets?.nvidiaApiKey ? "Configured (leave blank to keep)" : "Paste your NVIDIA key"}
                  />
                </Field>
                <Field
                  label="OpenRouter API key"
                  htmlFor="openrouter-key"
                  hint="Free key from openrouter.ai - runs FREE ':free' models (no credits needed)"
                >
                  <Input
                    id="openrouter-key"
                    type="password"
                    aria-label="OpenRouter API key"
                    value={openrouterApiKey}
                    onChange={(e) => setOpenrouterApiKey(e.target.value)}
                    placeholder={settings?.configuredSecrets?.openrouterApiKey ? "Configured (leave blank to keep)" : "Paste your OpenRouter key (sk-or-v1-...)"}
                  />
                </Field>
                <Field
                  label="OpenRouter model"
                  htmlFor="openrouter-model"
                  hint="Any ':free' model id - e.g. nvidia/nemotron-3.5-lightning:free (default)"
                >
                  <Input
                    id="openrouter-model"
                    aria-label="OpenRouter model"
                    value={openrouterModel}
                    onChange={(e) => setOpenrouterModel(e.target.value)}
                    placeholder="nvidia/nemotron-3.5-lightning:free"
                  />
                </Field>
                <Field
                  label="Claude API key (Anthropic)"
                  htmlFor="claude-key"
                  hint="From console.anthropic.com - used after GLM in the chain"
                >
                  <Input
                    id="claude-key"
                    type="password"
                    aria-label="Claude API key (Anthropic)"
                    value={claudeApiKey}
                    onChange={(e) => setClaudeApiKey(e.target.value)}
                    placeholder={settings?.configuredSecrets?.claudeApiKey ? "Configured (leave blank to keep)" : "Paste your Claude key"}
                  />
                </Field>
                <Field
                  label="Claude model"
                  htmlFor="claude-model"
                  hint="claude-3-5-haiku-20241022 | claude-sonnet-4-20250514 | claude-opus-4-20250514"
                >
                  <Input
                    id="claude-model"
                    aria-label="Claude model"
                    value={claudeModel}
                    onChange={(e) => setClaudeModel(e.target.value)}
                    placeholder="claude-3-5-haiku-20241022"
                  />
                </Field>
              </div>
              <Alert>
                <Info className="h-4 w-4" />
                <AlertTitle>Fallback chain</AlertTitle>
                <AlertDescription>
                  {
                    "AI runs on a fallback chain - YOUR keys first: 1) your GLM key -> 2) your Claude key -> 3) OpenRouter (free models) -> 4) Gemini -> 5) NVIDIA -> 6) Built-in GLM SDK (free, always on). The first provider that answers wins, so a dead or rate-limited key never blocks anything (lead hunting, scoring, auto-replies, drafts). Keys are optional - without them the built-in SDK keeps everything running."
                  }
                </AlertDescription>
              </Alert>
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <Button variant="outline" onClick={testAiProviders} disabled={testingAi}>
                {testingAi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                Test AI providers
              </Button>
              <Button onClick={saveAiKeys} disabled={savingAi}>
                {savingAi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save AI keys
              </Button>
            </div>
          </SettingsCard>

          {/* Automation engine */}
          <SettingsCard
            icon={Zap}
            tone="emerald"
            className="lg:col-span-2"
            title="Automation Engine"
            description="Auto outreach, humanized bulk sending and follow-up nudges - all on autopilot"
          >
            <div className="grid grid-cols-1 gap-5">
              <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                Variables hint: subject/body templates support <code className="font-mono">{"{{name}}"}</code>,{" "}
                <code className="font-mono">{"{{company}}"}</code>, <code className="font-mono">{"{{city}}"}</code> and{" "}
                <code className="font-mono">{"{{machine}}"}</code>.
              </p>

              {/* (a) Auto Outreach */}
              <section className="grid grid-cols-1 gap-4" aria-label="Auto Outreach">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Auto Outreach</h3>
                <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                  <div className="min-w-0">
                    <Label htmlFor="auto-outreach" className="text-sm font-medium">
                      Auto Outreach
                    </Label>
                    <p className="text-xs text-muted-foreground">Every imported lead instantly gets an intro Email + WhatsApp</p>
                  </div>
                  <Switch id="auto-outreach" checked={autoOutreachEnabled} onCheckedChange={setAutoOutreachEnabled} />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Auto email subject" htmlFor="auto-email-subject">
                    <Input
                      id="auto-email-subject"
                      value={autoOutreachEmailSubject}
                      onChange={(e) => setAutoOutreachEmailSubject(e.target.value)}
                      placeholder="Arceus India - Packaging Machinery Catalog for {{company}}"
                    />
                  </Field>
                  <div className="grid grid-cols-1 gap-1.5">
                    <MediaPicker
                      idPrefix="auto-media"
                      label="Catalog / media (upload or URL)"
                      value={autoOutreachMediaUrl}
                      onChange={setAutoOutreachMediaUrl}
                    />
                    <p className="text-xs text-muted-foreground">
                      Attached to every auto-outreach email and WhatsApp message sent to new imported leads.
                    </p>
                  </div>
                </div>
                <Field label="Auto email body" htmlFor="auto-email-body">
                  <Textarea
                    id="auto-email-body"
                    rows={4}
                    value={autoOutreachEmailBody}
                    onChange={(e) => setAutoOutreachEmailBody(e.target.value)}
                    placeholder={"Hi {{name}},\n\nThanks for your interest in Arceus India! ..."}
                    className="scrollbar-slim"
                  />
                </Field>
                <Field label="Auto WhatsApp body" htmlFor="auto-wa-body">
                  <Textarea
                    id="auto-wa-body"
                    rows={3}
                    value={autoOutreachWaBody}
                    onChange={(e) => setAutoOutreachWaBody(e.target.value)}
                    placeholder="Hi {{name}}, thanks for your enquiry to Arceus India! ..."
                    className="scrollbar-slim"
                  />
                </Field>
              </section>

              {/* (b) Humanized Bulk Sending */}
              <section className="grid grid-cols-1 gap-4 border-t pt-5" aria-label="Humanized Bulk Sending">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Humanized Bulk Sending</h3>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <Field label="WhatsApp min (s)" htmlFor="wa-delay-min">
                    <Input
                      id="wa-delay-min"
                      inputMode="numeric"
                      value={waDelayMinSec}
                      onChange={(e) => setWaDelayMinSec(e.target.value.replace(/[^0-9]/g, ""))}
                      placeholder="12"
                    />
                  </Field>
                  <Field label="WhatsApp max (s)" htmlFor="wa-delay-max">
                    <Input
                      id="wa-delay-max"
                      inputMode="numeric"
                      value={waDelayMaxSec}
                      onChange={(e) => setWaDelayMaxSec(e.target.value.replace(/[^0-9]/g, ""))}
                      placeholder="120"
                    />
                  </Field>
                  <Field label="Email min (s)" htmlFor="email-delay-min">
                    <Input
                      id="email-delay-min"
                      inputMode="numeric"
                      value={emailDelayMinSec}
                      onChange={(e) => setEmailDelayMinSec(e.target.value.replace(/[^0-9]/g, ""))}
                      placeholder="3"
                    />
                  </Field>
                  <Field label="Email max (s)" htmlFor="email-delay-max">
                    <Input
                      id="email-delay-max"
                      inputMode="numeric"
                      value={emailDelayMaxSec}
                      onChange={(e) => setEmailDelayMaxSec(e.target.value.replace(/[^0-9]/g, ""))}
                      placeholder="10"
                    />
                  </Field>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Random delay between WhatsApp sends (12-120s recommended) so WhatsApp cannot detect bulk/bot sending.
                  Emails are spread with the same humanized random gap.
                </p>
              </section>

              {/* (c) Follow-up Automation & Imports */}
              <section className="grid grid-cols-1 gap-4 border-t pt-5" aria-label="Follow-up Automation and Imports">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Follow-up Automation &amp; Imports
                </h3>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field
                    label="Missed follow-up reminder (days)"
                    htmlFor="missed-followup-days"
                    hint="If a follow-up stays overdue longer than this, the customer gets an automatic WhatsApp + Email reminder and you get an in-app alert"
                  >
                    <Input
                      id="missed-followup-days"
                      inputMode="numeric"
                      value={missedFollowUpDays}
                      onChange={(e) => setMissedFollowUpDays(e.target.value.replace(/[^0-9]/g, ""))}
                      placeholder="10"
                    />
                  </Field>
                  <Field
                    label="Not-Interested cool-down (days)"
                    htmlFor="cooldown-days"
                    hint="Not-Interested leads go silent immediately and resurface in the re-approach list after this many days"
                  >
                    <Input
                      id="cooldown-days"
                      inputMode="numeric"
                      value={notInterestedCooldownDays}
                      onChange={(e) => setNotInterestedCooldownDays(e.target.value.replace(/[^0-9]/g, ""))}
                      placeholder="10"
                    />
                  </Field>
                </div>
                <Field label="Nudge WhatsApp body" htmlFor="nudge-wa-body">
                  <Textarea
                    id="nudge-wa-body"
                    rows={3}
                    value={followUpNudgeWaBody}
                    onChange={(e) => setFollowUpNudgeWaBody(e.target.value)}
                    placeholder="Hi {{name}}, just checking in - your follow-up with Arceus India is still pending ..."
                    className="scrollbar-slim"
                  />
                </Field>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Nudge email subject" htmlFor="nudge-email-subject">
                    <Input
                      id="nudge-email-subject"
                      value={followUpNudgeEmailSubject}
                      onChange={(e) => setFollowUpNudgeEmailSubject(e.target.value)}
                      placeholder="Following up on your Arceus India requirement"
                    />
                  </Field>
                  <Field label="Nudge email body" htmlFor="nudge-email-body">
                    <Textarea
                      id="nudge-email-body"
                      rows={3}
                      value={followUpNudgeEmailBody}
                      onChange={(e) => setFollowUpNudgeEmailBody(e.target.value)}
                      placeholder={"Hi {{name}},\n\nJust a gentle reminder about our pending discussion..."}
                      className="scrollbar-slim"
                    />
                  </Field>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field
                    label="IndiaMART API key"
                    htmlFor="indiamart-key"
                    hint="IndiaMART Lead Manager API key (crm.indiamart.com -> Settings -> API) used by Lead imports"
                  >
                    <Input
                      id="indiamart-key"
                      type="password"
                      value={indiamartApiKey}
                      onChange={(e) => setIndiamartApiKey(e.target.value)}
                      placeholder="Paste your IndiaMART key"
                    />
                  </Field>
                  <Field
                    label="Meta verify token"
                    htmlFor="meta-verify-token"
                    hint="Meta webhook verify token for real-time Lead Ads"
                  >
                    <Input
                      id="meta-verify-token"
                      value={metaVerifyToken}
                      onChange={(e) => setMetaVerifyToken(e.target.value)}
                      placeholder="your-webhook-verify-token"
                    />
                  </Field>
                  <Field
                    label="CRM public URL (for uploaded media)"
                    htmlFor="app-base-url"
                    hint="e.g. https://crm.arceusindia.com - makes uploaded files openable by the WhatsApp gateway"
                  >
                    <Input
                      id="app-base-url"
                      type="url"
                      value={appBaseUrl}
                      onChange={(e) => setAppBaseUrl(e.target.value)}
                      placeholder="https://crm.arceusindia.com"
                    />
                  </Field>
                </div>
              </section>
              {/* (d) Full Autopilot */}
              <section className="grid grid-cols-1 gap-4 border-t pt-5" aria-label="Full Autopilot">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Full Autopilot - Enrichment, Touches, Digest, AI Agents</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                    <div className="min-w-0">
                      <Label htmlFor="auto-enrich" className="text-sm font-medium">AI auto-enrichment</Label>
                      <p className="text-xs text-muted-foreground">Fills missing email/phone of hunted leads via AI web research, then auto-starts their outreach</p>
                    </div>
                    <Switch id="auto-enrich" checked={autoEnrichEnabled} onCheckedChange={setAutoEnrichEnabled} />
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                    <div className="min-w-0">
                      <Label htmlFor="daily-digest" className="text-sm font-medium">Morning digest (9 AM IST)</Label>
                      <p className="text-xs text-muted-foreground">One notification with yesterday's autopilot numbers</p>
                    </div>
                    <Switch id="daily-digest" checked={dailyDigestEnabled} onCheckedChange={setDailyDigestEnabled} />
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                    <div className="min-w-0">
                      <Label htmlFor="agents-auto" className="text-sm font-medium">AI agents daily run</Label>
                      <p className="text-xs text-muted-foreground">Riya/Arjun/Meera/Dev do their chores right after the digest</p>
                    </div>
                    <Switch id="agents-auto" checked={aiAgentsAutoRun} onCheckedChange={setAiAgentsAutoRun} />
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                    <div className="min-w-0">
                      <Label htmlFor="auto-touch" className="text-sm font-medium">Auto follow-up touch</Label>
                      <p className="text-xs text-muted-foreground">One gentle WhatsApp + Email when outreach got no reply for N days</p>
                    </div>
                    <Switch id="auto-touch" checked={autoTouchEnabled} onCheckedChange={setAutoTouchEnabled} />
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                    <div className="min-w-0">
                      <Label htmlFor="auto-intent" className="text-sm font-medium">Reply intent autopilot</Label>
                      <p className="text-xs text-muted-foreground">AI reads every reply and moves the pipeline itself: "not interested" becomes LOST + cool-down, buying replies become QUALIFIED</p>
                    </div>
                    <Switch id="auto-intent" checked={autoIntentEnabled} onCheckedChange={setAutoIntentEnabled} />
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                    <div className="min-w-0">
                      <Label htmlFor="auto-deal" className="text-sm font-medium">Auto-create pipeline deals</Label>
                      <p className="text-xs text-muted-foreground">A buying-intent reply instantly becomes a Deal in the pipeline</p>
                    </div>
                    <Switch id="auto-deal" checked={autoDealEnabled} onCheckedChange={setAutoDealEnabled} />
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                    <div className="min-w-0">
                      <Label htmlFor="auto-reapproach" className="text-sm font-medium">Auto re-approach after cool-down</Label>
                      <p className="text-xs text-muted-foreground">Not-interested leads get one polite follow-up automatically after the cool-down ends</p>
                    </div>
                    <Switch id="auto-reapproach" checked={autoReapproachEnabled} onCheckedChange={setAutoReapproachEnabled} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <Field label="Enrich leads / pass" htmlFor="enrich-per-tick" hint="Max AI enrichments per minute (1-20)">
                    <Input id="enrich-per-tick" inputMode="numeric" value={autoEnrichPerTick} onChange={(e) => setAutoEnrichPerTick(e.target.value.replace(/[^0-9]/g, ""))} placeholder="8" />
                  </Field>
                  <Field label="Touch after silence (days)" htmlFor="auto-touch-days" hint="Days of silence after outreach before the touch fires (1-30)">
                    <Input id="auto-touch-days" inputMode="numeric" value={autoTouchDays} onChange={(e) => setAutoTouchDays(e.target.value.replace(/[^0-9]/g, ""))} placeholder="4" />
                  </Field>
                  <Field label="Send window start (IST)" htmlFor="send-window-start" hint="Outreach waits outside this window (0-23)">
                    <Input id="send-window-start" inputMode="numeric" value={sendWindowStartHour} disabled={!sendWindowEnabled} onChange={(e) => setSendWindowStartHour(e.target.value.replace(/[^0-9]/g, ""))} placeholder="9" />
                  </Field>
                  <Field label="Send window end (IST)" htmlFor="send-window-end" hint="Sending resumes automatically at this hour (0-23)">
                    <Input id="send-window-end" inputMode="numeric" value={sendWindowEndHour} disabled={!sendWindowEnabled} onChange={(e) => setSendWindowEndHour(e.target.value.replace(/[^0-9]/g, ""))} placeholder="21" />
                  </Field>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-lg border border-teal-200 bg-teal-50/60 px-3 py-2.5 dark:border-teal-500/30 dark:bg-teal-500/10">
                  <div className="min-w-0">
                    <Label htmlFor="send-window" className="text-sm font-medium">Quiet send window</Label>
                    <p className="text-xs text-muted-foreground">Campaigns, nudges and touches only send between the window hours (IST) - protects deliverability and never wakes a prospect at 3 AM</p>
                  </div>
                  <Switch id="send-window" checked={sendWindowEnabled} onCheckedChange={setSendWindowEnabled} />
                </div>
                <Field label="Touch WhatsApp body" htmlFor="touch-wa-body">
                  <Textarea id="touch-wa-body" rows={2} value={autoTouchWaBody} onChange={(e) => setAutoTouchWaBody(e.target.value)} placeholder="Hi {{name}}, just checking in on our earlier conversation..." className="scrollbar-slim" />
                </Field>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Touch email subject" htmlFor="touch-email-subject">
                    <Input id="touch-email-subject" value={autoTouchEmailSubject} onChange={(e) => setAutoTouchEmailSubject(e.target.value)} placeholder="Quick follow-up on your machinery requirement" />
                  </Field>
                  <Field label="Touch email body" htmlFor="touch-email-body">
                    <Textarea id="touch-email-body" rows={2} value={autoTouchEmailBody} onChange={(e) => setAutoTouchEmailBody(e.target.value)} placeholder={"Hi {{name}},\n\nJust floating this back to the top of your inbox..."} className="scrollbar-slim" />
                  </Field>
                  <Field label="Re-approach email subject" htmlFor="reapproach-email-subject">
                    <Input id="reapproach-email-subject" value={autoReapproachEmailSubject} onChange={(e) => setAutoReapproachEmailSubject(e.target.value)} placeholder="Still here if you need us - {{company}}" />
                  </Field>
                  <Field label="Re-approach email body" htmlFor="reapproach-email-body">
                    <Textarea id="reapproach-email-body" rows={2} value={autoReapproachEmailBody} onChange={(e) => setAutoReapproachEmailBody(e.target.value)} placeholder={"Hi {{name}},\n\nA while back we spoke about machinery for {{company}}..."} className="scrollbar-slim" />
                  </Field>
                </div>
              </section>
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <Button variant="outline" onClick={runEnrichmentNow} disabled={runningAutomations}>
                {runningAutomations ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                Enrich leads now
              </Button>
              <Button variant="outline" onClick={runAutomationsNow} disabled={runningAutomations}>
                {runningAutomations ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                Run automations now
              </Button>
              <Button onClick={saveAutomation} disabled={savingAutomation}>
                {savingAutomation ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save automation settings
              </Button>
            </div>
          </SettingsCard>

          {/* Auto Reply engine */}
          <SettingsCard
            icon={MessageSquareReply}
            tone="violet"
            className="lg:col-span-2"
            title="Auto-Reply Engine (AI Receptionist)"
            description="Every incoming WhatsApp / Email is answered instantly - keyword rules first, then AI"
          >
            <div className="grid grid-cols-1 gap-4">
              <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                The engine answers inbound customer messages on the Unified Inbox: keyword rules fire first, then the AI
                receptionist replies using your catalog. Replies go out after a small human-like delay and never twice
                within the cool-down window, so WhatsApp never flags the number. Not-Interested and Do-Not-Contact leads
                are always skipped.
              </p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                  <div className="min-w-0">
                    <Label htmlFor="auto-reply-master" className="text-sm font-medium">
                      Auto-reply master switch
                    </Label>
                    <p className="text-xs text-muted-foreground">Off = no automatic replies anywhere</p>
                  </div>
                  <Switch id="auto-reply-master" checked={autoReplyEnabled} onCheckedChange={setAutoReplyEnabled} />
                </div>
                <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                  <div className="min-w-0">
                    <Label htmlFor="auto-reply-ai" className="text-sm font-medium">
                      AI replies when no rule matches
                    </Label>
                    <p className="text-xs text-muted-foreground">Uses your AI provider chain (GLM / Gemini / NVIDIA / Claude)</p>
                  </div>
                  <Switch id="auto-reply-ai" checked={autoReplyAiEnabled} onCheckedChange={setAutoReplyAiEnabled} />
                </div>
                <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                  <div className="min-w-0">
                    <Label htmlFor="auto-reply-notify" className="text-sm font-medium">
                      Notify me on every auto-reply
                    </Label>
                    <p className="text-xs text-muted-foreground">In-app alert with what was sent and to whom</p>
                  </div>
                  <Switch id="auto-reply-notify" checked={notifyOnAutoReply} onCheckedChange={setNotifyOnAutoReply} />
                </div>
                <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                  <div className="min-w-0">
                    <Label htmlFor="business-hours" className="text-sm font-medium">
                      Business hours &amp; away message
                    </Label>
                    <p className="text-xs text-muted-foreground">Outside hours the away message answers instead</p>
                  </div>
                  <Switch id="business-hours" checked={businessHoursEnabled} onCheckedChange={setBusinessHoursEnabled} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                <Field label="Office opens (hour)" htmlFor="bh-start">
                  <Select
                    value={businessHoursStart}
                    onValueChange={(v) => setBusinessHoursStart(v)}
                  >
                    <SelectTrigger id="bh-start"><SelectValue /></SelectTrigger>
                    <SelectContent className="max-h-72">
                      {Array.from({ length: 24 }, (_, h) => (
                        <SelectItem key={h} value={String(h)}>{String(h).padStart(2, "0")}:00</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Office closes (hour)" htmlFor="bh-end">
                  <Select
                    value={businessHoursEnd}
                    onValueChange={(v) => setBusinessHoursEnd(v)}
                  >
                    <SelectTrigger id="bh-end"><SelectValue /></SelectTrigger>
                    <SelectContent className="max-h-72">
                      {Array.from({ length: 24 }, (_, h) => (
                        <SelectItem key={h + 1} value={String(h + 1)}>{String(h + 1).padStart(2, "0")}:00</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field
                  label="Auto-reply cool-down (min)"
                  htmlFor="auto-reply-cooldown"
                  hint="Minimum gap between two automatic replies on one chat - stops loops"
                >
                  <Input
                    id="auto-reply-cooldown"
                    inputMode="numeric"
                    value={autoReplyCooldownMin}
                    onChange={(e) => setAutoReplyCooldownMin(e.target.value.replace(/[^0-9]/g, ""))}
                    placeholder="30"
                  />
                </Field>
              </div>

              <Field label="First-message greeting" htmlFor="auto-reply-greeting" hint="Sent when a brand-new chat writes in ({{name}} supported)">
                <Textarea
                  id="auto-reply-greeting"
                  rows={2}
                  value={autoReplyGreeting}
                  onChange={(e) => setAutoReplyGreeting(e.target.value)}
                  placeholder="Hi {{name}}! Thanks for messaging us..."
                  className="scrollbar-slim"
                />
              </Field>
              <Field label="Away message (outside office hours)" htmlFor="auto-reply-away">
                <Textarea
                  id="auto-reply-away"
                  rows={2}
                  value={autoReplyAwayBody}
                  onChange={(e) => setAutoReplyAwayBody(e.target.value)}
                  placeholder="Hi {{name}}, our office is closed right now..."
                  className="scrollbar-slim"
                />
              </Field>
              <Field
                label="AI receptionist persona"
                htmlFor="ai-persona"
                hint="How the AI talks when answering customers - language style, tone, limits"
              >
                <Textarea
                  id="ai-persona"
                  rows={3}
                  value={aiReplyPersona}
                  onChange={(e) => setAiReplyPersona(e.target.value)}
                  className="scrollbar-slim"
                />
              </Field>
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Clock className="h-3.5 w-3.5" />
                Webhook setup: point your Evolution API / email bridge to <code className="font-mono">/api/webhooks/whatsapp</code> and{" "}
                <code className="font-mono">/api/webhooks/email</code>. Test replies from Inbox -&gt; simulate customer message.
              </p>
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <Button onClick={saveAutoReply} disabled={savingAutoReply}>
                {savingAutoReply ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save auto-reply settings
              </Button>
            </div>
          </SettingsCard>

          {/* Reminders & PWA */}
          <SettingsCard icon={BellRing} title="Reminders & PWA" description="Stay on top of follow-ups, even offline">
            <div className="grid grid-cols-1 gap-4">
              <p className="text-sm leading-relaxed text-muted-foreground">
                Browser reminders notify you about follow-ups that are due today or overdue, even when Arceus CRM is
                running in a background tab.
              </p>
              <div>
                <Button variant="outline" onClick={enableNotifications}>
                  <BellRing className="h-4 w-4" /> Enable browser notifications
                </Button>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Install Arceus CRM from your browser menu (Install app) to use it like a native app, offline included.
              </p>
            </div>
          </SettingsCard>

          {/* Data */}
          <SettingsCard icon={Database} title="Data" description="What lives in your workspace right now">
            <div className="grid grid-cols-1 gap-4">
              <p className="text-sm leading-relaxed text-muted-foreground">
                Demo data ships preloaded so you can explore every view with realistic numbers. Won deals are worth{" "}
                <span className="font-medium text-foreground">{totalWon}</span>.
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <DataCount label="Leads" value={stats?.contacts.total} />
                <DataCount label="Deals" value={stats?.deals.total} />
                <DataCount label="Follow-ups today" value={stats?.followups.today} />
                <DataCount
                  label="Overdue follow-ups"
                  value={stats?.followups.overdue}
                  tone={(stats?.followups.overdue ?? 0) > 0 ? "text-rose-600 dark:text-rose-400" : undefined}
                />
                <DataCount label="Emails this week" value={stats?.outreach.emailsThisWeek} />
                <DataCount label="WhatsApp this week" value={stats?.outreach.whatsappThisWeek} />
              </div>
              <div>
                <Button variant="outline" onClick={exportLeadsCsv} disabled={exporting}>
                  {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  Export leads (CSV)
                </Button>
              </div>
            </div>
          </SettingsCard>
        </div>
      )}
    </div>
  );
}
