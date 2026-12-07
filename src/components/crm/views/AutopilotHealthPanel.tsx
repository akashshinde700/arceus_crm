"use client";

import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  HeartPulse,
  Clock,
  Radar,
  Send,
  Sparkles,
  AlertTriangle,
  ShieldCheck,
  Zap,
  PauseCircle,
  PlayCircle,
  Inbox,
  CalendarClock,
  Flame,
  Ban,
  PackageX,
  Settings2,
  ChevronRight,
  KanbanSquare,
  CopyX,
  DatabaseBackup,
  UsersRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { apiFetch } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
import type { ViewId } from "@/lib/types";
import { cn } from "@/lib/utils";

/** "in 4h", "in 12m" style label for a future timestamp. */
function timeUntil(iso: string): string {
  const mins = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  if (mins <= 0) return "any moment";
  if (mins < 60) return `in ${mins}m`;
  if (mins < 24 * 60) return `in ${Math.round(mins / 60)}h`;
  return `in ${Math.round(mins / (24 * 60))}d`;
}

/**
 * Live Autopilot Health panel for the Dashboard.
 * Polls /api/autopilot/health every 30s and answers the owner's one question:
 * "autopilot theek chal raha hai?" - engine heartbeat, quiet send window,
 * live hunts, queue depth, enrichment backlog, failures, auto-pauses.
 */

interface HealthClient {
  id: string;
  name: string;
  autoHuntEnabled: boolean;
  autoOutreachEnabled: boolean;
  nextHuntAt: string | null;
  outreachRemainingToday: number;
}

interface HealthData {
  heartbeat: { lastTickAt: number | null; ageSec: number | null; alive: boolean };
  paused: boolean;
  lastBackupDate: string | null;
  sendWindow: { enabled: boolean; label: string; open: boolean; currentIstHour: number };
  hunts: { runningHunterRuns: number; runningClientHunts: number; scheduledHunters: number };
  queue: { runningCampaigns: number; pendingMessages: number };
  enrichment: { enabled: boolean; pending: number; enrichedTotal: number; running: boolean } | null;
  failures24h: { hunterRuns: number; messages: number };
  pausedHunters: { id: string; name: string; consecutiveFailures: number }[];
  strugglingClients: { id: string; name: string; consecutiveHuntFailures: number; autoHuntEnabled: boolean }[];
  review: {
    unreadChats: number;
    overdueFollowUps: number;
    suppressed7d: number;
    deadEndLeads: number;
    hotReplies24h: number;
    staleDeals: number;
    duplicates7d: number;
    hunted7d: number;
  };
  clients: HealthClient[];
}

function MiniStat({
  icon: Icon,
  label,
  value,
  tone = "neutral",
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  tone?: "neutral" | "good" | "warn" | "bad";
}) {
  const toneCls =
    tone === "good"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "warn"
        ? "text-amber-600 dark:text-amber-400"
        : tone === "bad"
          ? "text-rose-600 dark:text-rose-400"
          : "text-foreground";
  return (
    <div className="flex items-center gap-2.5 rounded-lg border bg-background/60 px-3 py-2">
      <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <p className={cn("text-sm font-semibold leading-tight tabular-nums", toneCls)}>{value}</p>
        <p className="truncate text-[11px] text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}

export function AutopilotHealthPanel() {
  const { toast } = useToast();
  const setView = useCrmStore((s) => s.setView);
  const isAdmin = useCrmStore((s) => s.isAdmin);
  const [health, setHealth] = useState<HealthData | null>(null);
  const [ticking, setTicking] = useState(false);
  const [togglingPause, setTogglingPause] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<HealthData>("/api/autopilot/health");
      setHealth(res);
    } catch {
      // panel is non-critical - silently keep the last snapshot
    }
  }, []);

  useEffect(() => {
    const t0 = setTimeout(() => {
      void load();
    }, 0);
    const t = setInterval(() => {
      void load();
    }, 30_000);
    return () => {
      clearTimeout(t0);
      clearInterval(t);
    };
  }, [load]);

  async function forceTick() {
    setTicking(true);
    try {
      await apiFetch("/api/clients/autopilot", { method: "POST", body: JSON.stringify({}) });
      toast({ title: "Autopilot tick executed", description: "Hunts + outreach enrollment ran one cycle right now." });
      await load();
    } catch (e) {
      toast({
        title: "Tick failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setTicking(false);
    }
  }

  async function toggleAutopilot() {
    if (!health) return;
    setTogglingPause(true);
    const nextPaused = !health.paused;
    try {
      await apiFetch("/api/autopilot/control", { method: "POST", body: JSON.stringify({ paused: nextPaused }) });
      toast({
        title: nextPaused ? "Autopilot paused" : "Autopilot resumed",
        description: nextPaused
          ? "Hunting, enrichment aur outreach ruk gaye. Customer auto-replies chalte rahenge."
          : "Full engine 60 second ke andar wapas start ho jayega.",
      });
      await load();
    } catch (e) {
      toast({
        title: "Could not toggle autopilot",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setTogglingPause(false);
    }
  }

  if (!health) {
    return (
      <div className="rounded-xl border bg-card text-card-foreground shadow-sm p-4 sm:p-6">
        <div className="mb-3 flex items-center gap-2">
          <HeartPulse className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold sm:text-base">Autopilot Health</h2>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      </div>
    );
  }

  const warnings: string[] = [];
  if (!health.heartbeat.alive) warnings.push(`Engine heartbeat ${health.heartbeat.ageSec != null ? `${health.heartbeat.ageSec}s` : "never"} - restart the server if this stays red.`);
  for (const h of health.pausedHunters) warnings.push(`Hunter "${h.name}" auto-paused after ${h.consecutiveFailures} failed runs.`);
  for (const c of health.strugglingClients) warnings.push(`Client "${c.name}" had ${c.consecutiveHuntFailures} consecutive hunt failures.`);
  if (health.failures24h.messages > 10) warnings.push(`${health.failures24h.messages} messages failed to send in the last 24h - check Settings (SMTP/WhatsApp).`);
  if (health.sendWindow.enabled && !health.sendWindow.open) warnings.push(`Send window closed (${health.sendWindow.label}) - scheduled messages wait inside the window.`);

  const activeClients = health.clients.filter((c) => c.autoHuntEnabled || c.autoOutreachEnabled).length;
  const nextHuntMin = health.clients
    .map((c) => (c.nextHuntAt && c.autoHuntEnabled ? new Date(c.nextHuntAt).getTime() : null))
    .filter((t): t is number => t !== null && t > Date.now());
  const nextHuntIn = nextHuntMin.length
    ? timeUntil(new Date(Math.min(...nextHuntMin)).toISOString())
    : null;

  /* Review queue - everything that could use the occasional human glance,
     one tap away. Only non-zero items render; zero = nothing to review. */
  const allReviewItems: { icon: React.ComponentType<{ className?: string }>; label: string; count: number; view: ViewId; tone: "hot" | "warn" | "info" }[] = [
    { icon: Flame, label: "hot replies to answer", count: health.review.hotReplies24h, view: "inbox", tone: "hot" },
    { icon: Inbox, label: "unread chats", count: health.review.unreadChats, view: "inbox", tone: "info" },
    { icon: CalendarClock, label: "overdue follow-ups", count: health.review.overdueFollowUps, view: "followups", tone: "warn" },
    { icon: PauseCircle, label: "auto-paused hunters", count: health.pausedHunters.length, view: "aihunter", tone: "warn" },
    { icon: KanbanSquare, label: "stale deals (7d+)", count: health.review.staleDeals, view: "pipeline", tone: "warn" },
    { icon: CopyX, label: "duplicates auto-flagged (7d)", count: health.review.duplicates7d, view: "leads", tone: "info" },
    { icon: Ban, label: "do-not-contact (7d)", count: health.review.suppressed7d, view: "leads", tone: "info" },
    { icon: PackageX, label: "dead-end leads", count: health.review.deadEndLeads, view: "leads", tone: "info" },
    { icon: Settings2, label: "failed sends (24h)", count: health.failures24h.messages, view: "settings", tone: health.failures24h.messages > 10 ? "warn" : "info" },
  ];
  const reviewItems = allReviewItems.filter((i) => i.count > 0);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="rounded-xl border bg-card text-card-foreground shadow-sm p-4 sm:p-6"
    >
      {/* header row */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <HeartPulse className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold sm:text-base">Autopilot Health</h2>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium",
              health.heartbeat.alive
                ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30"
                : "bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/30"
            )}
          >
            <span className={cn("h-1.5 w-1.5 rounded-full", health.heartbeat.alive ? "animate-pulse bg-emerald-500" : "bg-rose-500")} />
            {health.heartbeat.alive ? "Engine running" : "Engine stopped"}
          </span>
          {health.paused && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30">
              <PauseCircle className="h-3 w-3" /> MASTER PAUSE
            </span>
          )}
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium",
              !health.sendWindow.enabled || health.sendWindow.open
                ? "bg-teal-50 text-teal-700 ring-1 ring-teal-200 dark:bg-teal-500/10 dark:text-teal-300 dark:ring-teal-500/30"
                : "bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30"
            )}
          >
            <Clock className="h-3 w-3" />
            {health.sendWindow.open ? `Sending ${health.sendWindow.label}` : `Quiet hours (${health.sendWindow.label})`}
          </span>
        </div>
        {isAdmin && (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={health.paused ? "default" : "outline"}
            onClick={toggleAutopilot}
            disabled={togglingPause}
            className={health.paused ? "bg-emerald-600 hover:bg-emerald-700 text-white" : undefined}
          >
            {health.paused ? <PlayCircle className="h-3.5 w-3.5" /> : <PauseCircle className="h-3.5 w-3.5" />}
            {health.paused ? "Resume autopilot" : "Pause autopilot"}
          </Button>
          <Button size="sm" variant="outline" onClick={forceTick} disabled={ticking}>
            <Zap className={cn("h-3.5 w-3.5", ticking && "animate-pulse")} />
            {ticking ? "Running..." : "Force tick"}
          </Button>
        </div>
        )}
      </div>

      {/* master pause banner */}
      {health.paused && (
        <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <p className="flex items-start gap-2">
            <PauseCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              <strong>Autopilot paused.</strong> Hunting, enrichment aur outreach engines idle hain - koi naya message nahi jayega. Customer auto-replies aur self-healing (reaper + auto-revive) chalte rahenge. Resume dabaate hi 60 second ke andar poora engine wapas shuru ho jayega.
            </span>
          </p>
        </div>
      )}

      {/* mini stats */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <MiniStat
          icon={Radar}
          label="Hunts live now"
          value={String(health.hunts.runningHunterRuns + health.hunts.runningClientHunts)}
          tone={health.hunts.runningHunterRuns + health.hunts.runningClientHunts > 0 ? "good" : "neutral"}
        />
        <MiniStat icon={Radar} label="Scheduled hunters" value={String(health.hunts.scheduledHunters)} />
        <MiniStat icon={Send} label="Messages queued" value={String(health.queue.pendingMessages)} tone={health.queue.pendingMessages > 0 ? "good" : "neutral"} />
        <MiniStat
          icon={Sparkles}
          label="Leads to enrich"
          value={String(health.enrichment?.pending ?? 0)}
          tone={(health.enrichment?.pending ?? 0) > 0 ? "neutral" : "good"}
        />
        <MiniStat
          icon={ShieldCheck}
          label="Failures (24h)"
          value={String(health.failures24h.hunterRuns + health.failures24h.messages)}
          tone={health.failures24h.hunterRuns + health.failures24h.messages > 0 ? "warn" : "good"}
        />
        <MiniStat
          icon={PauseCircle}
          label="Auto-paused"
          value={String(health.pausedHunters.length)}
          tone={health.pausedHunters.length > 0 ? "warn" : "good"}
        />
      </div>

      {/* footer line */}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <UsersRound className="h-3 w-3" />
          {activeClients} client{activeClients === 1 ? "" : "s"} on autopilot
          {nextHuntIn ? ` - next hunt ${nextHuntIn}` : ""}
        </span>
        {health.enrichment && <span>Enrichment {health.enrichment.enabled ? "ON" : "OFF"} ({health.enrichment.enrichedTotal} enriched total)</span>}
        {health.queue.runningCampaigns > 0 && <span>{health.queue.runningCampaigns} campaign(s) sending with human delays</span>}
        <span className="inline-flex items-center gap-1">
          <DatabaseBackup className="h-3 w-3" />
          {health.lastBackupDate
            ? `DB backup: ${health.lastBackupDate === new Date().toLocaleDateString("en-CA") ? "today" : health.lastBackupDate}`
            : "DB backup: first one tonight"}
        </span>
        {health.review.hunted7d > 0 && <span>{health.review.hunted7d} hunter leads (7d)</span>}
      </div>

      {/* review queue - the occasional review, one glance + one tap */}
      {reviewItems.length > 0 && (
        <div className="mt-3 rounded-lg border bg-background/60 p-3">
          <div className="mb-2 flex items-center gap-1.5">
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
            <p className="text-xs font-semibold text-muted-foreground">NEEDS YOUR ATTENTION</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {reviewItems.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => setView(item.view)}
                className={cn(
                  "group inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ring-1 transition-colors hover:brightness-95",
                  item.tone === "hot"
                    ? "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/30"
                    : item.tone === "warn"
                      ? "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30"
                      : "bg-teal-50 text-teal-700 ring-teal-200 dark:bg-teal-500/10 dark:text-teal-300 dark:ring-teal-500/30"
                )}
              >
                <item.icon className="h-3.5 w-3.5" />
                <span className="tabular-nums font-semibold">{item.count}</span>
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* warnings */}
      {warnings.length > 0 && (
        <div className="mt-3 space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-500/30 dark:bg-amber-500/10">
          {warnings.map((w, i) => (
            <p key={i} className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {w}
            </p>
          ))}
        </div>
      )}
    </motion.div>
  );
}
