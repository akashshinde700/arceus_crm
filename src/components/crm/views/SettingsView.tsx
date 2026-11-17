"use client";

import { useEffect, useState } from "react";
import {
  BellRing,
  Building2,
  CheckCircle2,
  Database,
  Download,
  Info,
  Loader2,
  Mail,
  MessageCircle,
  Save,
  Send,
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
import { useToast } from "@/hooks/use-toast";
import { apiFetch, formatMoney, useApi } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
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

/* ---------------- Small building blocks ---------------- */

function SettingsCard({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="p-4 sm:p-6">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted">
          <Icon className="h-4 w-4 text-muted-foreground" />
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold leading-tight">{title}</h2>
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
    <div className="grid gap-1.5">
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

  const [savingCompany, setSavingCompany] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const [savingGateway, setSavingGateway] = useState(false);
  const [testing, setTesting] = useState(false);
  const [waResult, setWaResult] = useState<WaTestResult | null>(null);
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [smtpTestTo, setSmtpTestTo] = useState("");
  const [exporting, setExporting] = useState(false);

  // Hydrate local form state once settings arrive (and after each save refetch)
  useEffect(() => {
    if (!settings) return;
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

  const testGateway = async () => {
    if (!waUrl.trim() || !waKey.trim() || !waInstance.trim()) {
      setWaResult({ ok: false, error: "Fill in the API URL, API key and instance name first." });
      return;
    }
    setTesting(true);
    setWaResult(null);
    try {
      const res = await apiFetch<WaTestResult>("/api/whatsapp/send", {
        method: "POST",
        body: JSON.stringify({ url: waUrl.trim(), apiKey: waKey.trim(), instance: waInstance.trim() }),
      });
      setWaResult(res);
    } catch (e) {
      setWaResult({ ok: false, error: e instanceof Error ? e.message : "Connection failed." });
    } finally {
      setTesting(false);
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
        <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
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
        <div className="grid items-start gap-4 sm:gap-6 lg:grid-cols-2">
          {/* Company */}
          <SettingsCard icon={Building2} title="Company" description="Your business identity used across the CRM">
            <div className="grid gap-4">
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
            <div className="grid gap-4">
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
              <div className="grid gap-4 sm:grid-cols-3">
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
                    placeholder="App password"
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
                    <Button variant="outline" onClick={testSmtp} disabled={testingSmtp || !smtpHost.trim() || !smtpUser.trim() || !smtpPass}>
                      {testingSmtp ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      Send test
                    </Button>
                  </div>
                </div>
              </div>
              <Alert className={smtpHost && smtpUser && smtpPass ? "border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300" : "border-amber-500/30 bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"}>
                {smtpHost && smtpUser && smtpPass ? <CheckCircle2 className="h-4 w-4" /> : <Info className="h-4 w-4" />}
                <AlertTitle>{smtpHost && smtpUser && smtpPass ? "Real delivery is ON" : "SMTP is optional"}</AlertTitle>
                <AlertDescription>
                  {smtpHost && smtpUser && smtpPass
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
            <div className="grid gap-4">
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
                  placeholder="Your Evolution API key"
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

          {/* Reminders & PWA */}
          <SettingsCard icon={BellRing} title="Reminders & PWA" description="Stay on top of follow-ups, even offline">
            <div className="grid gap-4">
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
            <div className="grid gap-4">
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
