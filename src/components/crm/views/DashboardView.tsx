"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import {
  Users,
  TrendingUp,
  Target,
  Trophy,
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  StickyNote,
  Phone,
  Mail,
  MessageCircle,
  CalendarDays,
  GitBranch,
  RefreshCw,
  Sparkles,
  Activity as ActivityIcon,
  Building2,
  CalendarClock,
  CalendarCheck,
  Inbox as InboxIcon,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AutopilotHealthPanel } from "@/components/crm/views/AutopilotHealthPanel";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiFetch, dueLabel, formatMoney, timeAgo, useApi } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
import { useToast } from "@/hooks/use-toast";
import {
  FollowUpTypeIcon,
  MemberAvatar,
  SourceBadge,
  STAGE_META,
} from "@/components/crm/shared";
import {
  CONTACT_STATUSES,
  DEAL_STAGES,
  type Activity as ActivityType,
  type DashboardStats,
  type FollowUp,
  type Settings,
  type TeamMember,
} from "@/lib/types";
import { cn } from "@/lib/utils";

/* ---------- local helpers ---------- */

const STATUS_LABELS: Record<string, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  CUSTOMER: "Customer",
  LOST: "Lost",
};

const ACTIVITY_META: Record<
  string,
  { icon: React.ComponentType<{ className?: string }>; cls: string }
> = {
  NOTE: { icon: StickyNote, cls: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400" },
  CALL: { icon: Phone, cls: "bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-400" },
  EMAIL: { icon: Mail, cls: "bg-orange-50 text-orange-600 dark:bg-orange-500/10 dark:text-orange-400" },
  WHATSAPP: { icon: MessageCircle, cls: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400" },
  MEETING: { icon: CalendarDays, cls: "bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-400" },
  STAGE_CHANGE: { icon: GitBranch, cls: "bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-400" },
  STATUS_CHANGE: { icon: RefreshCw, cls: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400" },
  CREATED: { icon: Sparkles, cls: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400" },
};

const DUE_TONE_CLS: Record<string, string> = {
  overdue: "text-rose-600 dark:text-rose-400",
  today: "text-amber-600 dark:text-amber-400",
  soon: "text-teal-600 dark:text-teal-400",
  later: "text-muted-foreground",
};

/** Card shell with strict p-4 sm:p-6 padding (avoids Card's built-in py-6 cascade). */
function Panel({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "rounded-xl border bg-card text-card-foreground shadow-sm p-4 sm:p-6",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

function SectionTitle({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-4">
      <h2 className="text-sm font-semibold tracking-tight sm:text-base">{title}</h2>
      {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
    </div>
  );
}

function StatCard({
  label,
  value,
  icon: Icon,
  iconCls,
  delta,
  sub,
  children,
}: {
  label: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  iconCls: string;
  delta?: string;
  sub?: string;
  children?: React.ReactNode;
}) {
  return (
    <Panel className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground sm:text-sm">{label}</p>
        <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full", iconCls)}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <div>
        <p className="text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">{value}</p>
        {delta && <p className="mt-1 text-xs text-muted-foreground">{delta}</p>}
      </div>
      {children}
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </Panel>
  );
}

function StageBadge({ stage }: { stage: string }) {
  const meta = STAGE_META[stage];
  if (!meta) return <span className="text-xs text-muted-foreground">{stage}</span>;
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium", meta.soft)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
      {meta.label}
    </span>
  );
}

/** Big tappable tile for the simple dashboard's quick actions. */
function QuickAction({
  icon: Icon,
  iconCls,
  label,
  hint,
  badge,
  badgeCls,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  iconCls: string;
  label: string;
  hint: string;
  badge?: string;
  badgeCls?: string;
  onClick: () => void;
}) {
  return (
    <Button
      variant="outline"
      className="h-auto w-full justify-start gap-3 p-3 sm:p-4"
      onClick={onClick}
    >
      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full", iconCls)}>
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-sm font-medium">{label}</span>
        <span className="block truncate text-xs text-muted-foreground">{hint}</span>
      </span>
      {badge && (
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
            badgeCls ?? "bg-muted text-muted-foreground"
          )}
        >
          {badge}
        </span>
      )}
    </Button>
  );
}

/* ---------- main view ---------- */

export function DashboardView() {
  const { toast } = useToast();
  const currentUserId = useCrmStore((s) => s.currentUserId);
  const dataVersion = useCrmStore((s) => s.dataVersion);
  const bumpDataVersion = useCrmStore((s) => s.bumpDataVersion);
  const openContact = useCrmStore((s) => s.openContact);
  const setView = useCrmStore((s) => s.setView);

  // "today" = this browser's calendar day, sent to /api/stats (like the
  // Follow-ups page does) so dashboard and Follow-ups agree on what is
  // overdue / due today, even outside India's time zone.
  const [tz] = useState(() => new Date().getTimezoneOffset());
  const stats = useApi<DashboardStats>(`/api/stats?tz=${tz}`, [dataVersion]);
  const team = useApi<TeamMember[]>("/api/team", [dataVersion]);
  const settings = useApi<Settings>("/api/settings", [dataVersion]);

  const [greeting, setGreeting] = useState("Welcome back");
  const [completingId, setCompletingId] = useState<string | null>(null);
  const dueRef = useRef<HTMLDivElement>(null);

  // "Simple view" (default) shows only today's focus and the key numbers.
  // "Full dashboard" keeps charts, pipeline, activity and reports.
  const [mode, setMode] = useState<"simple" | "full">("simple");
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        if (window.localStorage.getItem("arceus.dashboard.mode") === "full") setMode("full");
      } catch {
        /* private mode - default to simple */
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);
  function switchMode(next: "simple" | "full") {
    setMode(next);
    try {
      window.localStorage.setItem("arceus.dashboard.mode", next);
    } catch {
      /* private mode - just skip persistence */
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      const h = new Date().getHours();
      setGreeting(h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening");
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const currentUser = useMemo(() => {
    const members = team.data ?? [];
    return members.find((m) => m.id === currentUserId) ?? members[0] ?? null;
  }, [team.data, currentUserId]);

  const firstName = currentUser?.name?.split(" ")[0] ?? "";
  const companyName = settings.data?.companyName?.trim() || "Arceus India";

  const openDealCount = useMemo(() => {
    if (!stats.data) return 0;
    return Object.entries(stats.data.deals.byStage)
      .filter(([stage]) => stage !== "WON" && stage !== "LOST")
      .reduce((sum, [, n]) => sum + n, 0);
  }, [stats.data]);

  const forecastPct = useMemo(() => {
    if (!stats.data || stats.data.deals.openValue <= 0) return 0;
    return Math.min(100, Math.round((stats.data.deals.weightedValue / stats.data.deals.openValue) * 100));
  }, [stats.data]);

  const stageEntries = useMemo(() => {
    const byStage = stats.data?.deals.byStage ?? {};
    const rows = DEAL_STAGES.map((stage) => ({ stage, count: byStage[stage] ?? 0 }));
    const max = Math.max(1, ...rows.map((r) => r.count));
    return { rows, max };
  }, [stats.data]);

  const sourceTotal = useMemo(
    () => (stats.data?.sourceBreakdown ?? []).reduce((sum, r) => sum + r.count, 0),
    [stats.data]
  );

  const s = stats.data;
  const loading = stats.loading;
  const dueSoon = (s?.followups.dueSoon ?? []).slice(0, 6);
  const focusList = (s?.followups.dueSoon ?? []).slice(0, 8);
  const weekData = s?.weekSeries ?? [];
  const thisWeekLeads = weekData.length > 0 ? weekData[weekData.length - 1].leads : 0;

  async function completeFollowUp(fu: FollowUp) {
    setCompletingId(fu.id);
    try {
      await apiFetch(`/api/followups/${fu.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "COMPLETED", userId: currentUserId }),
      });
      toast({ title: "Follow-up completed", description: fu.title });
      bumpDataVersion();
      await stats.refetch();
    } catch (e) {
      toast({
        title: "Could not complete follow-up",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setCompletingId(null);
    }
  }

  function scrollToDue() {
    dueRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Greeting header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            {greeting}
            {firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
            <Building2 className="h-3.5 w-3.5" />
            {companyName} - here is how your team is doing
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            onClick={() => switchMode(mode === "simple" ? "full" : "simple")}
            title={
              mode === "simple"
                ? "Charts, pipeline, activity - the complete dashboard"
                : "Only today's focus and the key numbers"
            }
          >
            {mode === "simple" ? "Full dashboard" : "Simple view"}
          </Button>
          {currentUser && (
            <>
              <MemberAvatar name={currentUser.name} color={currentUser.color} size="lg" />
              <div className="hidden sm:block">
                <p className="text-sm font-medium">{currentUser.name}</p>
                <p className="text-xs text-muted-foreground">{currentUser.role}</p>
              </div>
            </>
          )}
        </div>
      </div>

      {stats.error && (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>Could not load the dashboard</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>{stats.error}</span>
            <Button size="sm" variant="outline" onClick={() => stats.refetch()}>
              <RotateCcw className="h-3.5 w-3.5" /> Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {/* Follow-up alert strip */}
      {s && (s.followups.overdue > 0 || s.followups.today > 0) && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="flex flex-wrap items-center gap-3"
        >
          {s.followups.overdue > 0 && (
            <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 dark:border-rose-500/30 dark:bg-rose-500/10">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300">
                  <AlertTriangle className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-rose-700 dark:text-rose-300">
                    {s.followups.overdue} overdue follow-up{s.followups.overdue === 1 ? "" : "s"}
                  </p>
                  <p className="text-xs text-rose-600/80 dark:text-rose-300/80">
                    Clear them before they stall the pipeline.
                  </p>
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="border-rose-300 text-rose-700 hover:bg-rose-100 hover:text-rose-800 dark:border-rose-500/40 dark:text-rose-300 dark:hover:bg-rose-500/20 dark:hover:text-rose-200"
                onClick={scrollToDue}
              >
                Review
              </Button>
            </div>
          )}
          {s.followups.today > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-700 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30">
              <CalendarCheck className="h-3.5 w-3.5" />
              {s.followups.today} due today
            </span>
          )}
        </motion.div>
      )}

      {/* SIMPLE VIEW - quick actions, key numbers, today's focus */}
      {mode === "simple" && (
        <div className="space-y-4 sm:space-y-6">
          {/* Quick actions - the 4 daily destinations */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <QuickAction
              icon={CalendarCheck}
              iconCls="bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400"
              label="Follow-ups"
              hint="Today's calls & tasks"
              badge={
                s && s.followups.overdue > 0
                  ? `${s.followups.overdue} overdue`
                  : s && s.followups.today > 0
                    ? `${s.followups.today} today`
                    : undefined
              }
              badgeCls={
                s && s.followups.overdue > 0
                  ? "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                  : "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
              }
              onClick={() => setView("followups")}
            />
            <QuickAction
              icon={Users}
              iconCls="bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400"
              label="Leads"
              hint="All clients & enquiries"
              onClick={() => setView("leads")}
            />
            <QuickAction
              icon={InboxIcon}
              iconCls="bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-400"
              label="Inbox"
              hint="Client chats"
              onClick={() => setView("inbox")}
            />
            <QuickAction
              icon={MessageCircle}
              iconCls="bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400"
              label="WhatsApp"
              hint="Send updates"
              onClick={() => setView("whatsapp")}
            />
          </div>

          {/* Key numbers - just three */}
          <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-3">
            {loading || !s ? (
              Array.from({ length: 3 }).map((_, i) => (
                <Panel key={i} className="flex flex-col gap-3">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-8 w-28" />
                  <Skeleton className="h-3 w-36" />
                </Panel>
              ))
            ) : (
              <>
                <StatCard
                  label="Total Leads"
                  value={String(s.contacts.total)}
                  icon={Users}
                  iconCls="bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400"
                  delta={`${thisWeekLeads} added this week`}
                />
                <StatCard
                  label="Open Pipeline"
                  value={formatMoney(s.deals.openValue)}
                  icon={TrendingUp}
                  iconCls="bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-400"
                  delta={`${openDealCount} open deal${openDealCount === 1 ? "" : "s"}`}
                />
                <StatCard
                  label="Won Revenue"
                  value={formatMoney(s.deals.wonValue)}
                  icon={Trophy}
                  iconCls="bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-400"
                  delta={`${s.conversionRate}% conversion rate`}
                />
              </>
            )}
          </div>

          {/* Today's focus - the only list a busy day needs */}
          <Panel>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold tracking-tight sm:text-base">Today&apos;s focus</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {s && s.followups.overdue > 0
                    ? `${s.followups.overdue} overdue - ${s.followups.today} due today`
                    : "Follow-ups that need action"}
                </p>
              </div>
              <Button size="sm" variant="outline" className="h-8" onClick={() => setView("followups")}>
                Open Follow-ups
              </Button>
            </div>
            {loading || !s ? (
              <div className="space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <Skeleton className="h-7 w-7 rounded-lg" />
                    <div className="flex-1 space-y-1.5">
                      <Skeleton className="h-3.5 w-3/4" />
                      <Skeleton className="h-3 w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            ) : focusList.length === 0 ? (
              <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
                You are all caught up - nothing due right now.
              </p>
            ) : (
              <ul className="-mr-2 max-h-[340px] space-y-1 overflow-y-auto pr-2 scrollbar-slim">
                {focusList.map((fu) => {
                  const due = dueLabel(fu.dueDate);
                  return (
                    <li
                      key={fu.id}
                      className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-accent/60"
                    >
                      <FollowUpTypeIcon type={fu.type} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{fu.title}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {fu.contact?.name ?? fu.deal?.title ?? "No linked record"}
                        </p>
                      </div>
                      <span className={cn("shrink-0 text-xs font-medium tabular-nums", DUE_TONE_CLS[due.tone])}>
                        {due.text}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0 text-muted-foreground hover:text-emerald-600"
                        aria-label={`Mark follow-up "${fu.title}" as complete`}
                        disabled={completingId === fu.id}
                        onClick={() => completeFollowUp(fu)}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <p className="text-center text-xs text-muted-foreground">
            Simple view shows only today&apos;s work.{" "}
            <button
              type="button"
              className="font-medium text-primary underline underline-offset-2"
              onClick={() => switchMode("full")}
            >
              See the full dashboard
            </button>{" "}
            for charts, pipeline and reports.
          </p>
        </div>
      )}

      {/* FULL DASHBOARD - charts, pipeline, sources, activity, deals */}
      {mode === "full" && (
        <>
      {/* Autopilot health - engine heartbeat, quiet hours, hunts, queue */}
      <AutopilotHealthPanel />

      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
        {loading || !s ? (
          Array.from({ length: 4 }).map((_, i) => (
            <Panel key={i} className="flex flex-col gap-3">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-8 w-28" />
              <Skeleton className="h-3 w-36" />
            </Panel>
          ))
        ) : (
          <>
            <StatCard
              label="Total Leads"
              value={String(s.contacts.total)}
              icon={Users}
              iconCls="bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400"
              delta={`+${thisWeekLeads} added this week`}
            >
              <p className="flex flex-wrap gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                {CONTACT_STATUSES.map((st) => `${s.contacts.byStatus[st] ?? 0} ${STATUS_LABELS[st]}`)
                  .filter((txt) => !txt.startsWith("0 "))
                  .map((txt, i) => (
                    <span key={i} className="whitespace-nowrap">
                      {i > 0 && <span className="mr-1.5 text-muted-foreground/50">·</span>}
                      {txt}
                    </span>
                  ))}
                {CONTACT_STATUSES.every((st) => (s.contacts.byStatus[st] ?? 0) === 0) && <span>No leads yet</span>}
              </p>
            </StatCard>
            <StatCard
              label="Open Pipeline"
              value={formatMoney(s.deals.openValue)}
              icon={TrendingUp}
              iconCls="bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-400"
              delta={`${openDealCount} open deal${openDealCount === 1 ? "" : "s"}`}
            />
            <StatCard
              label="Weighted Forecast"
              value={formatMoney(s.deals.weightedValue)}
              icon={Target}
              iconCls="bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400"
              delta={`${forecastPct}% of open pipeline`}
            >
              <Progress value={forecastPct} className="h-1.5" />
            </StatCard>
            <StatCard
              label="Won Revenue"
              value={formatMoney(s.deals.wonValue)}
              icon={Trophy}
              iconCls="bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-400"
              delta={`${s.conversionRate}% conversion rate`}
              sub={`${s.deals.byStage.WON ?? 0} won · ${s.deals.byStage.LOST ?? 0} lost`}
            />
          </>
        )}
      </div>

      {/* Chart + Due soon */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-3">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="lg:col-span-2"
        >
          <Panel>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold tracking-tight sm:text-base">Leads this quarter</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">New leads vs activities, last 8 weeks</p>
              </div>
              <div className="flex items-center gap-4 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" /> Leads
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-teal-500" /> Activities
                </span>
              </div>
            </div>
            {loading || !s ? (
              <Skeleton className="h-[260px] w-full" />
            ) : (
              <div
                className="h-[260px] w-full"
                role="img"
                aria-label="Bar chart of leads and activities over the last 8 weeks"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weekData} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="currentColor" className="text-border" />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
                    <Tooltip
                      cursor={{ fill: "rgba(16, 185, 129, 0.08)" }}
                      contentStyle={{ borderRadius: 10, fontSize: 12 }}
                    />
                    <Bar dataKey="leads" name="Leads" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={26} />
                    <Bar dataKey="activities" name="Activities" fill="#14b8a6" radius={[4, 4, 0, 0]} maxBarSize={26} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Panel>
        </motion.div>

        <div ref={dueRef} className="scroll-mt-20">
          <Panel className="flex h-full flex-col">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold tracking-tight sm:text-base">Due soon</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">Follow-ups that need action</p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <CalendarClock className="h-3.5 w-3.5" />
                {s?.followups.upcoming ?? 0} upcoming
              </span>
            </div>
            {loading || !s ? (
              <div className="space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <Skeleton className="h-7 w-7 rounded-lg" />
                    <div className="flex-1 space-y-1.5">
                      <Skeleton className="h-3.5 w-3/4" />
                      <Skeleton className="h-3 w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            ) : dueSoon.length === 0 ? (
              <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
                You are all caught up - nothing due right now.
              </p>
            ) : (
              <ul className="-mr-2 max-h-[264px] space-y-1 overflow-y-auto pr-2 scrollbar-slim">
                {dueSoon.map((fu) => {
                  const due = dueLabel(fu.dueDate);
                  return (
                    <li
                      key={fu.id}
                      className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-accent/60"
                    >
                      <FollowUpTypeIcon type={fu.type} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{fu.title}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {fu.contact?.name ?? fu.deal?.title ?? "No linked record"}
                        </p>
                      </div>
                      <span className={cn("shrink-0 text-xs font-medium tabular-nums", DUE_TONE_CLS[due.tone])}>
                        {due.text}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0 text-muted-foreground hover:text-emerald-600"
                        aria-label={`Mark follow-up "${fu.title}" as complete`}
                        disabled={completingId === fu.id}
                        onClick={() => completeFollowUp(fu)}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      {/* Pipeline / Sources / Activity */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-3">
        <Panel>
          <SectionTitle title="Pipeline by stage" description="Deals per pipeline stage" />
          {loading || !s ? (
            <div className="space-y-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-6 w-full" />
              ))}
            </div>
          ) : (
            <ul className="space-y-3.5">
              {stageEntries.rows.map(({ stage, count }) => (
                <li key={stage}>
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                    <span className="inline-flex items-center gap-2">
                      <span className={cn("h-2 w-2 rounded-full", STAGE_META[stage]?.dot ?? "bg-muted-foreground")} />
                      {STAGE_META[stage]?.label ?? stage}
                    </span>
                    <span className="text-xs font-medium tabular-nums text-muted-foreground">
                      {count} deal{count === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn("h-full rounded-full transition-all", STAGE_META[stage]?.dot ?? "bg-muted-foreground")}
                      style={{ width: `${Math.round((count / stageEntries.max) * 100)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel>
          <SectionTitle title="Lead sources" description="Where your leads come from" />
          {loading || !s ? (
            <div className="space-y-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-8 w-full" />
              ))}
            </div>
          ) : s.sourceBreakdown.length === 0 ? (
            <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
              No leads captured yet.
            </p>
          ) : (
            <ul className="space-y-3.5">
              {s.sourceBreakdown.map(({ source, count }) => {
                const pct = sourceTotal > 0 ? Math.round((count / sourceTotal) * 100) : 0;
                return (
                  <li key={source}>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <SourceBadge source={source} />
                      <span className="text-xs font-medium tabular-nums text-muted-foreground">
                        {count} · {pct}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel>
          <SectionTitle title="Recent activity" description="Latest team touchpoints" />
          {loading || !s ? (
            <div className="space-y-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton className="h-8 w-8 rounded-lg" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-3.5 w-full" />
                    <Skeleton className="h-3 w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : s.recentActivities.length === 0 ? (
            <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
              No activity recorded yet.
            </p>
          ) : (
            <ul className="-mr-2 max-h-[340px] space-y-1 overflow-y-auto pr-2 scrollbar-slim">
              {s.recentActivities.slice(0, 8).map((a: ActivityType) => {
                const meta = ACTIVITY_META[a.type] ?? { icon: ActivityIcon, cls: "bg-muted text-muted-foreground" };
                const Icon = meta.icon;
                return (
                  <li
                    key={a.id}
                    className="flex items-start gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-accent/60"
                  >
                    <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", meta.cls)}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-sm">{a.content}</p>
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <MemberAvatar name={a.user?.name} color={a.user?.color} size="xs" />
                        <span className="truncate">{a.user?.name ?? "System"}</span>
                        <span aria-hidden="true">·</span>
                        <span className="shrink-0">{timeAgo(a.createdAt)}</span>
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      {/* Top open deals */}
      <Panel>
        <SectionTitle title="Top open deals" description="Largest opportunities still in play" />
        {loading || !s ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : s.topDeals.length === 0 ? (
          <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
            No open deals yet - add deals from a lead profile to see them here.
          </p>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Deal</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead className="text-right">Value</TableHead>
                    <TableHead>Probability</TableHead>
                    <TableHead>Stage</TableHead>
                    <TableHead className="text-right">Owner</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {s.topDeals.map((d) => (
                    <TableRow
                      key={d.id}
                      className={cn(d.contactId && "cursor-pointer")}
                      onClick={() => {
                        if (d.contactId) openContact(d.contactId);
                      }}
                    >
                      <TableCell className="font-medium">{d.title}</TableCell>
                      <TableCell className="text-muted-foreground">{d.contact?.company ?? "-"}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {formatMoney(d.value, d.currency)}
                      </TableCell>
                      <TableCell>
                        <span className="inline-flex items-center gap-2">
                          <span className="h-1.5 w-12 overflow-hidden rounded-full bg-muted">
                            <span className="block h-full rounded-full bg-teal-500" style={{ width: `${d.probability}%` }} />
                          </span>
                          <span className="text-xs tabular-nums text-muted-foreground">{d.probability}%</span>
                        </span>
                      </TableCell>
                      <TableCell>
                        <StageBadge stage={d.stage} />
                      </TableCell>
                      <TableCell className="text-right">
                        <span className="inline-flex justify-end">
                          <MemberAvatar name={d.assignedTo?.name} color={d.assignedTo?.color} size="sm" />
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {/* Mobile cards */}
            <ul className="space-y-3 md:hidden">
              {s.topDeals.map((d) => (
                <li
                  key={d.id}
                  className={cn(
                    "rounded-xl border p-4",
                    d.contactId && "cursor-pointer transition-colors hover:bg-accent/60"
                  )}
                  onClick={() => {
                    if (d.contactId) openContact(d.contactId);
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium">{d.title}</p>
                    <StageBadge stage={d.stage} />
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">{d.contact?.company ?? "No company"}</p>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold tabular-nums">{formatMoney(d.value, d.currency)}</p>
                    <span className="text-xs text-muted-foreground">{d.probability}% likely</span>
                    <MemberAvatar name={d.assignedTo?.name} color={d.assignedTo?.color} size="sm" />
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
        </>
      )}
    </div>
  );
}
