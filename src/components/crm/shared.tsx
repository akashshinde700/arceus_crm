"use client";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { initials } from "@/lib/crm-client";
import {
  Mail,
  MessageCircle,
  Phone,
  CalendarDays,
  ListTodo,
  MapPin,
  Globe,
  Users,
  Star,
  Import,
  Inbox,
  Factory,
  Store,
  Tent,
  Radar,
  Bird,
} from "lucide-react";

/* ---------------- Avatars ---------------- */
export function MemberAvatar({
  name,
  color,
  size = "md",
  className,
}: {
  name?: string | null;
  color?: string | null;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}) {
  const sizeCls = {
    xs: "h-5 w-5 text-[9px]",
    sm: "h-6 w-6 text-[10px]",
    md: "h-8 w-8 text-xs",
    lg: "h-11 w-11 text-sm",
  }[size];
  if (!name) return null;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white shadow-sm ring-1 ring-black/5",
        sizeCls,
        className
      )}
      style={{ backgroundColor: color || "#10b981" }}
      title={name}
    >
      {initials(name)}
    </span>
  );
}

export function ContactAvatar({ name, className }: { name: string; className?: string }) {
  const palette = ["#10b981", "#f59e0b", "#8b5cf6", "#ec4899", "#14b8a6", "#f97316", "#84cc16", "#06b6d4"];
  const idx = name.split("").reduce((a, c) => a + c.charCodeAt(0), 0) % palette.length;
  return <MemberAvatar name={name} color={palette[idx]} className={className} />;
}

/* ---------------- Badges ---------------- */
const CONTACT_STATUS_META: Record<string, { label: string; cls: string }> = {
  NEW: { label: "New", cls: "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300" },
  CONTACTED: { label: "Contacted", cls: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" },
  QUALIFIED: { label: "Qualified", cls: "bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300" },
  CUSTOMER: { label: "Customer", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" },
  LOST: { label: "Lost", cls: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300" },
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const meta = CONTACT_STATUS_META[status] || { label: status, cls: "bg-muted text-muted-foreground" };
  return (
    <Badge variant="outline" className={cn("border-transparent font-medium", meta.cls, className)}>
      {meta.label}
    </Badge>
  );
}

export const STAGE_META: Record<string, { label: string; dot: string; soft: string }> = {
  NEW_ENQUIRY: { label: "New Enquiry", dot: "bg-violet-500", soft: "bg-violet-50 dark:bg-violet-500/10" },
  REQUIREMENT: { label: "Requirement", dot: "bg-cyan-500", soft: "bg-cyan-50 dark:bg-cyan-500/10" },
  QUOTATION: { label: "Quotation", dot: "bg-amber-500", soft: "bg-amber-50 dark:bg-amber-500/10" },
  NEGOTIATION: { label: "Negotiation", dot: "bg-orange-500", soft: "bg-orange-50 dark:bg-orange-500/10" },
  PO_ADVANCE: { label: "PO + Advance", dot: "bg-fuchsia-500", soft: "bg-fuchsia-50 dark:bg-fuchsia-500/10" },
  MANUFACTURING: { label: "Manufacturing", dot: "bg-lime-600", soft: "bg-lime-50 dark:bg-lime-500/10" },
  DISPATCH_INSTALL: { label: "Dispatch & Install", dot: "bg-purple-500", soft: "bg-purple-50 dark:bg-purple-500/10" },
  WON: { label: "Won", dot: "bg-emerald-500", soft: "bg-emerald-50 dark:bg-emerald-500/10" },
  LOST: { label: "Lost", dot: "bg-rose-500", soft: "bg-rose-50 dark:bg-rose-500/10" },
};

const SOURCE_META: Record<string, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  MANUAL: { label: "Manual", icon: Users },
  GOOGLE_MAPS: { label: "Google Maps", icon: MapPin },
  INDIA_MART: { label: "IndiaMART", icon: Store },
  TRADE_FAIR: { label: "Trade Fair", icon: Tent },
  REFERRAL: { label: "Referral", icon: Users },
  WEBSITE: { label: "Website", icon: Globe },
  WHATSAPP: { label: "WhatsApp", icon: MessageCircle },
  CAMPAIGN: { label: "Campaign", icon: Mail },
  IMPORT: { label: "Imported", icon: Import },
  SCRAPER: { label: "Web Scraper", icon: Radar },
  AI_HUNTER: { label: "AI Hunter", icon: Bird },
};

export function SourceBadge({ source, className }: { source: string; className?: string }) {
  const meta = SOURCE_META[source] || SOURCE_META.MANUAL;
  const Icon = meta.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs text-muted-foreground", className)}>
      <Icon className="h-3 w-3" />
      {meta.label}
    </span>
  );
}

export const FOLLOWUP_TYPE_META: Record<string, { label: string; icon: React.ComponentType<{ className?: string }>; cls: string }> = {
  CALL: { label: "Call", icon: Phone, cls: "text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-500/10" },
  EMAIL: { label: "Email", icon: Mail, cls: "text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/10" },
  WHATSAPP: { label: "WhatsApp", icon: MessageCircle, cls: "text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10" },
  MEETING: { label: "Meeting", icon: CalendarDays, cls: "text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-500/10" },
  SITE_VISIT: { label: "Site Visit", icon: Factory, cls: "text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-500/10" },
  TASK: { label: "Task", icon: ListTodo, cls: "text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-500/10" },
};

export function FollowUpTypeIcon({ type, className }: { type: string; className?: string }) {
  const meta = FOLLOWUP_TYPE_META[type] || FOLLOWUP_TYPE_META.TASK;
  const Icon = meta.icon;
  return (
    <span className={cn("inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg", meta.cls, className)} title={meta.label}>
      <Icon className="h-3.5 w-3.5" />
    </span>
  );
}

const PRIORITY_META: Record<string, string> = {
  HIGH: "text-rose-600 dark:text-rose-400",
  MEDIUM: "text-amber-600 dark:text-amber-400",
  LOW: "text-slate-500 dark:text-slate-400",
};

export function PriorityTag({ priority, className }: { priority: string; className?: string }) {
  return <span className={cn("text-xs font-medium", PRIORITY_META[priority] || PRIORITY_META.LOW, className)}>{priority}</span>;
}

export function Stars({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)} title={`${value}/5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={cn("h-3 w-3", i <= value ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30")} />
      ))}
    </span>
  );
}

export function ScoreBar({ score, className }: { score: number; className?: string }) {
  const color = score >= 75 ? "bg-emerald-500" : score >= 50 ? "bg-amber-500" : "bg-rose-400";
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="h-1.5 w-14 overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full transition-all", color)} style={{ width: `${score}%` }} />
      </div>
      <span className="text-xs text-muted-foreground tabular-nums">{score}</span>
    </div>
  );
}

/* ---------------- Layout helpers ---------------- */
export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-12 text-center", className)}>
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
        <Icon className="h-5 w-5 text-muted-foreground" />
      </div>
      <div>
        <p className="text-sm font-medium">{title}</p>
        {description && <p className="mt-1 max-w-sm text-xs text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3", className)}>
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
