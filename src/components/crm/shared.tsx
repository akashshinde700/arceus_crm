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
  Flame,
  Sun,
  Snowflake,
  BadgeCheck,
  Ban,
  Sparkles,
  Target,
  PhoneCall,
  FileText,
  Landmark,
  PackageCheck,
  Hourglass,
  CircleDashed,
} from "lucide-react";
import { leadTemp, type LeadTemp } from "@/lib/lead-temp";
import { CATEGORY_LABEL, LEAD_CATEGORIES, NO_CATEGORY, leadCategory, type CategoryFilter } from "@/lib/lead-category";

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

/* ---------------- Lead temperature (hot / warm / cold / customer / not interested) ---------------- */
export const TEMP_META: Record<
  LeadTemp,
  { label: string; hint: string; icon: React.ComponentType<{ className?: string }>; badge: string; stripe: string; row: string; card: string }
> = {
  HOT: {
    label: "Hot",
    hint: "Qualified or score 70+ - call first",
    icon: Flame,
    badge: "bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300",
    stripe: "shadow-[inset_4px_0_0_#f97316]",
    row: "",
    card: "border-l-4 border-l-orange-500",
  },
  WARM: {
    label: "Warm",
    hint: "Contacted - follow up",
    icon: Sun,
    badge: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
    stripe: "shadow-[inset_4px_0_0_#f59e0b]",
    row: "",
    card: "border-l-4 border-l-amber-500",
  },
  COLD: {
    label: "Cold",
    hint: "New - not contacted yet",
    icon: Snowflake,
    badge: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
    stripe: "shadow-[inset_4px_0_0_#0ea5e9]",
    row: "",
    card: "border-l-4 border-l-sky-500",
  },
  CUSTOMER: {
    label: "Customer",
    hint: "Already bought",
    icon: BadgeCheck,
    badge: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
    stripe: "shadow-[inset_4px_0_0_#10b981]",
    row: "",
    card: "border-l-4 border-l-emerald-500",
  },
  DEAD: {
    label: "Not interested",
    hint: "No WhatsApp / email - messaging is blocked",
    icon: Ban,
    badge: "bg-rose-600 text-white dark:bg-rose-500 dark:text-white",
    stripe: "shadow-[inset_4px_0_0_#e11d48]",
    row: "bg-rose-50/70 hover:bg-rose-100/70 dark:bg-rose-500/10 dark:hover:bg-rose-500/15",
    card: "border-l-4 border-l-rose-600 bg-rose-50/70 dark:bg-rose-500/10",
  },
};

export function TempBadge({
  contact,
  temp,
  className,
}: {
  contact?: { status: string; score?: number | null; doNotContact?: boolean | null };
  temp?: LeadTemp;
  className?: string;
}) {
  const t = temp ?? (contact ? leadTemp(contact) : "COLD");
  const meta = TEMP_META[t];
  const Icon = meta.icon;
  return (
    <Badge
      variant="outline"
      title={meta.hint}
      className={cn("gap-1 border-transparent font-semibold", meta.badge, className)}
    >
      <Icon className="h-3 w-3" />
      {meta.label}
    </Badge>
  );
}

/* ---------------- Lead type (Fresh AI ... Long term planning) - see lib/lead-category ---------------- */
export const CATEGORY_META: Record<
  CategoryFilter,
  { label: string; icon: React.ComponentType<{ className?: string }>; badge: string; dot: string; stripe: string; card: string }
> = {
  FRESH_AI: { label: CATEGORY_LABEL.FRESH_AI, icon: Sparkles, badge: "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300", dot: "bg-violet-500", stripe: "shadow-[inset_4px_0_0_#8b5cf6]", card: "border-l-4 border-l-violet-500" },
  GOOGLE_AI: { label: CATEGORY_LABEL.GOOGLE_AI, icon: Globe, badge: "bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300", dot: "bg-blue-500", stripe: "shadow-[inset_4px_0_0_#3b82f6]", card: "border-l-4 border-l-blue-500" },
  PLANT_VISIT: { label: CATEGORY_LABEL.PLANT_VISIT, icon: Factory, badge: "bg-cyan-100 text-cyan-800 dark:bg-cyan-500/15 dark:text-cyan-300", dot: "bg-cyan-500", stripe: "shadow-[inset_4px_0_0_#06b6d4]", card: "border-l-4 border-l-cyan-500" },
  POTENTIAL: { label: CATEGORY_LABEL.POTENTIAL, icon: Target, badge: "bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-500/15 dark:text-fuchsia-300", dot: "bg-fuchsia-500", stripe: "shadow-[inset_4px_0_0_#d946ef]", card: "border-l-4 border-l-fuchsia-500" },
  FOLLOW_UP: { label: CATEGORY_LABEL.FOLLOW_UP, icon: PhoneCall, badge: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300", dot: "bg-amber-500", stripe: "shadow-[inset_4px_0_0_#f59e0b]", card: "border-l-4 border-l-amber-500" },
  QUOTATION: { label: CATEGORY_LABEL.QUOTATION, icon: FileText, badge: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300", dot: "bg-indigo-500", stripe: "shadow-[inset_4px_0_0_#6366f1]", card: "border-l-4 border-l-indigo-500" },
  LOAN_PROCESS: { label: CATEGORY_LABEL.LOAN_PROCESS, icon: Landmark, badge: "bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300", dot: "bg-teal-500", stripe: "shadow-[inset_4px_0_0_#14b8a6]", card: "border-l-4 border-l-teal-500" },
  ORDER_PLACED: { label: CATEGORY_LABEL.ORDER_PLACED, icon: PackageCheck, badge: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300", dot: "bg-emerald-500", stripe: "shadow-[inset_4px_0_0_#10b981]", card: "border-l-4 border-l-emerald-500" },
  LOST: { label: CATEGORY_LABEL.LOST, icon: Ban, badge: "bg-rose-600 text-white dark:bg-rose-500 dark:text-white", dot: "bg-rose-600", stripe: "shadow-[inset_4px_0_0_#e11d48]", card: "border-l-4 border-l-rose-600" },
  LONG_TERM: { label: CATEGORY_LABEL.LONG_TERM, icon: Hourglass, badge: "bg-slate-200 text-slate-700 dark:bg-slate-500/20 dark:text-slate-300", dot: "bg-slate-500", stripe: "shadow-[inset_4px_0_0_#64748b]", card: "border-l-4 border-l-slate-500" },
  NONE: { label: "Not set", icon: CircleDashed, badge: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/40", stripe: "", card: "" },
};

/** Every lead-type filter value in display order ("Not set" last). */
export const CATEGORY_FILTERS: CategoryFilter[] = [...LEAD_CATEGORIES, NO_CATEGORY];

export function CategoryBadge({
  contact,
  category,
  className,
}: {
  contact?: { status: string; category?: string | null };
  category?: CategoryFilter | null;
  className?: string;
}) {
  const c: CategoryFilter = category ?? (contact ? leadCategory(contact) : null) ?? NO_CATEGORY;
  const meta = CATEGORY_META[c];
  const Icon = meta.icon;
  return (
    <Badge
      variant="outline"
      title={c === "LOST" ? "Lost - Not interested, WhatsApp / email blocked" : `Lead type: ${meta.label}`}
      className={cn("gap-1 border-transparent font-semibold", meta.badge, className)}
    >
      <Icon className="h-3 w-3" />
      {meta.label}
    </Badge>
  );
}

/** Multi-select lead-type filter chips (Leads, Follow-ups, bulk sends). */

export function LeadTypeChips({
  value,
  onChange,
  counts,
  sending = false,
  hide,
  label = "Lead type",
}: {
  value: CategoryFilter[];
  onChange: (next: CategoryFilter[]) => void;
  /** per type count (key = type or NONE) */
  counts?: Record<string, number>;
  /** bulk-send context: Lost leads can never be messaged */
  sending?: boolean;
  /** types left out of this list (e.g. Lost where it can never match) */
  hide?: CategoryFilter[];
  label?: string;
}) {
  const toggle = (c: CategoryFilter) => onChange(value.includes(c) ? value.filter((x) => x !== c) : [...value, c]);
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      <button
        type="button"
        aria-pressed={value.length === 0}
        onClick={() => onChange([])}
        className={cn(
          "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
          value.length === 0 ? "border-foreground/30 bg-accent ring-1 ring-foreground/10" : "bg-card hover:bg-accent/60"
        )}
      >
        All types
      </button>
      {CATEGORY_FILTERS.filter((c) => !hide?.includes(c)).map((c) => {
        const meta = CATEGORY_META[c];
        const on = value.includes(c);
        const blocked = sending && c === "LOST";
        return (
          <button
            key={c}
            type="button"
            aria-pressed={on}
            disabled={blocked}
            title={blocked ? "Lost (Not interested) leads are never messaged" : undefined}
            onClick={() => toggle(c)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
              on ? "border-foreground/30 bg-accent ring-1 ring-foreground/10" : "bg-card hover:bg-accent/60",
              blocked && "cursor-not-allowed opacity-50 hover:bg-card"
            )}
          >
            <span className={cn("h-2 w-2 shrink-0 rounded-full", meta.dot)} aria-hidden />
            {meta.label}
            {counts && <span className="tabular-nums text-muted-foreground">{(counts[c] ?? 0).toLocaleString("en-IN")}</span>}
          </button>
        );
      })}
    </div>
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
