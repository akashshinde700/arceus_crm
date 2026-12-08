"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  CalendarCheck,
  CalendarClock,
  CalendarPlus,
  Check,
  CheckCircle2,
  Contact as ContactIcon,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  User,
  Users,
  Zap,
} from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  CategoryBadge,
  EmptyState,
  FOLLOWUP_TYPE_META,
  FollowUpTypeIcon,
  LeadTypeChips,
  MemberAvatar,
  PageHeader,
  PriorityTag,
  TempBadge,
} from "@/components/crm/shared";
import { type CategoryFilter } from "@/lib/lead-category";
import { useToast } from "@/hooks/use-toast";
import { apiFetch, dueLabel, formatDate, useApi } from "@/lib/crm-client";
import { LeadPicker } from "@/components/crm/LeadPicker";
import { useCrmStore } from "@/lib/store";
import { FOLLOWUP_TYPES, PRIORITIES, type Contact, type Deal, type FollowUp, type TeamMember } from "@/lib/types";
import { cn } from "@/lib/utils";

const NONE = "NONE";

/** Strip a phone to digits; 10-digit numbers starting 6-9 get India's 91 prefix (wa.me). */
function whatsappDigits(phone: string): string {
  const d = phone.replace(/\D/g, "");
  return d.length === 10 && /^[6-9]/.test(d) ? `91${d}` : d;
}

type Bucket = "overdue" | "today" | "upcoming" | "completed";
/** The follow-up buckets plus "leads": the person's own leads to plan for. */
type Tab = Bucket | "leads";
type Scope = "mine" | "everyone";
/** My leads: only those with no pending follow-up, or all of them. */
type LeadFilter = "NONE" | "ALL";
/** A lead with its earliest pending follow-up (GET /api/contacts?next=1). */
type PlannedLead = Contact & {
  followUps?: { id: string; title: string; type: string; dueDate: string; priority: string }[];
};

const LEADS_PAGE = 50;
/** Leads worth a follow-up: everything except Not interested / do-not-contact. */
const WORKABLE_TEMPS = "HOT,WARM,COLD,CUSTOMER";
type NotifState = "default" | "granted" | "denied" | "unsupported";
type DueTone = ReturnType<typeof dueLabel>["tone"];

const BUCKET_META: { value: Bucket; label: string; dot: string }[] = [
  { value: "overdue", label: "Overdue", dot: "bg-rose-500" },
  { value: "today", label: "Today", dot: "bg-amber-500" },
  { value: "upcoming", label: "Upcoming", dot: "bg-emerald-500" },
  { value: "completed", label: "Completed", dot: "bg-slate-400 dark:bg-slate-500" },
];

const TONE_CLS: Record<DueTone, string> = {
  overdue: "text-rose-600 dark:text-rose-400",
  today: "text-amber-600 dark:text-amber-400",
  soon: "text-emerald-600 dark:text-emerald-400",
  later: "text-muted-foreground",
};

const PRIORITY_LABELS: Record<string, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High" };

const SNOOZE_DAYS = [1, 3, 7] as const;

const EMPTY_STATE_COPY: Record<Bucket, { title: string; description: string }> = {
  overdue: {
    title: "All caught up",
    description: "No overdue follow-ups. Great job staying on top of your clients.",
  },
  today: {
    title: "Nothing due today",
    description: "Your schedule is clear for now. Plan ahead or enjoy the calm.",
  },
  upcoming: {
    title: "No upcoming reminders",
    description: "Schedule a follow-up to keep your deals moving forward.",
  },
  completed: {
    title: "Nothing completed yet",
    description: "Follow-ups you complete will show up here as a record of your outreach.",
  },
};

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : "Unknown error";
}

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface FollowUpFormState {
  title: string;
  description: string;
  type: string;
  due: string;
  priority: string;
  contactId: string;
  dealId: string;
  assignedToId: string;
}

/* ---------------- Summary ---------------- */

function MiniCount({
  label,
  count,
  dot,
  tone,
  alert,
}: {
  label: string;
  count: number;
  dot: string;
  tone?: string;
  alert?: boolean;
}) {
  return (
    <Card className={cn("gap-1 p-3 sm:p-4", alert && count > 0 && "border-rose-300 dark:border-rose-500/40")}>
      <div className="flex items-center gap-2">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", dot)} aria-hidden />
        <span className="truncate text-[11px] font-medium text-muted-foreground sm:text-xs">{label}</span>
      </div>
      <p className={cn("text-xl font-semibold tabular-nums sm:text-2xl", count > 0 ? tone : "text-foreground")}>{count}</p>
    </Card>
  );
}

/* ---------------- Row ---------------- */

function FollowUpRow({
  fu,
  onToggle,
  onSnooze,
  onEdit,
  onDelete,
}: {
  fu: FollowUp;
  onToggle: (fu: FollowUp) => void;
  onSnooze: (fu: FollowUp, days: number) => void;
  onEdit: (fu: FollowUp) => void;
  onDelete: (fu: FollowUp) => void;
}) {
  const openContact = useCrmStore((s) => s.openContact);
  const completed = fu.status === "COMPLETED";
  const label = dueLabel(fu.dueDate);
  const contact = fu.contact;

  return (
    <Card
      className={cn(
        "flex-row items-center gap-3 p-3",
        !completed && label.tone === "overdue" && "border-l-4 border-l-rose-500",
        !completed && label.tone === "today" && "border-l-4 border-l-amber-400"
      )}
    >
      <Button
        variant="ghost"
        size="icon"
        className="h-10 w-10 shrink-0 rounded-full p-0"
        aria-label={completed ? `Mark ${fu.title} as pending` : `Mark ${fu.title} as completed`}
        onClick={() => onToggle(fu)}
      >
        {completed ? (
          <CheckCircle2 className="h-5 w-5 fill-emerald-500 text-emerald-500" />
        ) : (
          <Check className="h-4 w-4 text-muted-foreground" />
        )}
      </Button>
      <FollowUpTypeIcon type={fu.type} className="hidden sm:inline-flex" />
      <div className="min-w-0 flex-1">
        <p className={cn("truncate text-sm font-medium", completed && "text-muted-foreground line-through")}>
          {fu.title}
        </p>
        {fu.description && <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{fu.description}</p>}
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          {contact ? (
            <button
              type="button"
              onClick={() => openContact(contact.id)}
              className="inline-flex max-w-[220px] items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium transition hover:bg-accent"
              title="Open contact"
            >
              <span className="truncate">
                {contact.name}
                {contact.company ? ` - ${contact.company}` : ""}
              </span>
            </button>
          ) : (
            <span className="text-xs italic text-muted-foreground">No contact</span>
          )}
          {contact && <CategoryBadge contact={contact} className="px-1.5 py-0 text-[10px]" />}
          {fu.deal && (
            <span className="max-w-[180px] truncate rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {fu.deal.title}
            </span>
          )}
          <PriorityTag priority={fu.priority} />
          <span className={cn("text-xs font-medium", completed ? "text-muted-foreground" : TONE_CLS[label.tone])}>
            {label.text}
          </span>
          {fu.status === "PENDING" && label.tone === "overdue" && fu.customerNudgedAt && (
            <Badge
              className="border-transparent bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
              title="Customer was automatically reminded on WhatsApp/Email by the automation engine"
            >
              <Zap />
              Auto-reminder sent
            </Badge>
          )}
          {fu.status === "PENDING" && label.tone === "overdue" && fu.ownerAlertedAt && (
            <Badge
              className="border-transparent bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
              title="Owner was alerted in-app about this overdue follow-up"
            >
              <ShieldAlert />
              Overdue alert
            </Badge>
          )}
          <MemberAvatar name={fu.assignedTo?.name} color={fu.assignedTo?.color} size="xs" />
        </div>
      </div>
      {!completed && fu.type === "CALL" && contact?.phone && (
        <a
          href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-emerald-600 transition-colors hover:bg-emerald-50 active:bg-emerald-100 dark:text-emerald-400 dark:hover:bg-emerald-500/10"
          aria-label={`Call ${contact.name} now`}
          title={`Call ${contact.name}`}
        >
          <Phone className="h-4.5 w-4.5" />
        </a>
      )}
      {!completed && fu.type === "WHATSAPP" && contact?.phone && (
        <a
          href={`https://wa.me/${whatsappDigits(contact.phone)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-emerald-600 transition-colors hover:bg-emerald-50 active:bg-emerald-100 dark:text-emerald-400 dark:hover:bg-emerald-500/10"
          aria-label={`WhatsApp ${contact.name} now`}
          title={`WhatsApp ${contact.name}`}
        >
          <MessageCircle className="h-4.5 w-4.5" />
        </a>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label="Follow-up actions">
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {fu.status === "PENDING" && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <CalendarClock /> Snooze
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-36">
                {SNOOZE_DAYS.map((d) => (
                  <DropdownMenuItem key={d} onSelect={() => onSnooze(fu, d)}>
                    +{d} day{d > 1 ? "s" : ""}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          <DropdownMenuItem onSelect={() => onEdit(fu)}>
            <Pencil /> Edit
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => onDelete(fu)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </Card>
  );
}

/* ---------------- Lead row (My leads) ---------------- */

function LeadRow({ lead, showOwner }: { lead: PlannedLead; showOwner: boolean }) {
  const openContact = useCrmStore((s) => s.openContact);
  const openFollowUpFor = useCrmStore((s) => s.openFollowUpFor);
  const next = lead.followUps?.[0] ?? null;
  const label = next ? dueLabel(next.dueDate) : null;
  const details = [lead.company, lead.city, lead.phone].filter(Boolean).join(" - ");

  return (
    <Card className={cn("flex-row items-center gap-1.5 p-3 sm:gap-3", !next && "border-l-4 border-l-amber-400")}>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => openContact(lead.id)}
          className="block max-w-full truncate text-left text-sm font-medium hover:underline"
          title="Open lead"
        >
          {lead.name}
        </button>
        {details && <p className="mt-0.5 truncate text-xs text-muted-foreground">{details}</p>}
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <TempBadge contact={lead} className="px-1.5 py-0 text-[10px]" />
          <CategoryBadge contact={lead} className="px-1.5 py-0 text-[10px]" />
          {next && label ? (
            <span
              className={cn("inline-flex min-w-0 items-center gap-1 text-xs font-medium", TONE_CLS[label.tone])}
              title={next.title}
            >
              <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="truncate">
                Next: {FOLLOWUP_TYPE_META[next.type]?.label ?? "Follow-up"} - {label.text}
              </span>
              {next.title.includes("(AI)") && (
                <span
                  className="rounded bg-violet-100 px-1 text-[10px] font-semibold text-violet-700 dark:bg-violet-500/15 dark:text-violet-300"
                  title="Suggested by the AI team - it is assigned to you"
                >
                  AI
                </span>
              )}
            </span>
          ) : (
            <span className="text-xs font-medium text-amber-600 dark:text-amber-400">No follow-up planned</span>
          )}
          {showOwner && <MemberAvatar name={lead.assignedTo?.name} color={lead.assignedTo?.color} size="xs" />}
        </div>
      </div>
      {lead.phone && (
        <a
          href={`tel:${lead.phone.replace(/[^\d+]/g, "")}`}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-emerald-600 transition-colors hover:bg-emerald-50 active:bg-emerald-100 dark:text-emerald-400 dark:hover:bg-emerald-500/10"
          aria-label={`Call ${lead.name}`}
          title={`Call ${lead.name}`}
        >
          <Phone className="h-4.5 w-4.5" />
        </a>
      )}
      {lead.phone && (
        <a
          href={`https://wa.me/${whatsappDigits(lead.phone)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-emerald-600 transition-colors hover:bg-emerald-50 active:bg-emerald-100 dark:text-emerald-400 dark:hover:bg-emerald-500/10"
          aria-label={`WhatsApp ${lead.name}`}
          title={`WhatsApp ${lead.name}`}
        >
          <MessageCircle className="h-4.5 w-4.5" />
        </a>
      )}
      <Button
        size="sm"
        variant={next ? "outline" : "default"}
        className="h-9 shrink-0 gap-1.5"
        aria-label={`Schedule follow-up for ${lead.name}`}
        title="Schedule a follow-up"
        onClick={() => openFollowUpFor([{ id: lead.id, name: lead.name, status: lead.status, doNotContact: lead.doNotContact }])}
      >
        <CalendarPlus className="h-4 w-4" />
        <span className="hidden sm:inline">Follow-up</span>
      </Button>
    </Card>
  );
}

/* ---------------- Loading ---------------- */

function ListSkeleton() {
  return (
    <div className="space-y-2">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-16 w-full rounded-xl" />
      ))}
    </div>
  );
}

/* ---------------- View ---------------- */

export function FollowUpsView() {
  const { toast } = useToast();
  const currentUserId = useCrmStore((s) => s.currentUserId);
  const isAdmin = useCrmStore((s) => s.isAdmin);
  const bumpDataVersion = useCrmStore((s) => s.bumpDataVersion);
  const dataVersion = useCrmStore((s) => s.dataVersion);

  // Until the user picks a tab, open the first one that has work in it
  // (Overdue, then Today, then Upcoming; with nothing pending, My leads)
  // instead of an empty "Overdue".
  const [chosenTab, setTab] = useState<Tab | null>(null);
  // Whose follow-ups: "mine" = assigned to me (the daily work list),
  // "everyone" = the whole team's list (admins can narrow to one member).
  // Remembered per browser so each visit starts where the user left off.
  const [scope, setScopeRaw] = useState<Scope>("mine");
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        if (window.localStorage.getItem("arceus.followups.scope") === "everyone") setScopeRaw("everyone");
      } catch {
        /* private mode - keep "mine" */
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const setScope = (next: Scope) => {
    setScopeRaw(next);
    try {
      window.localStorage.setItem("arceus.followups.scope", next);
    } catch {
      /* private mode - just skip persistence */
    }
  };
  // Admin-only refinement: within "everyone", narrow to a single member.
  const [owner, setOwner] = useState("ALL");
  // lead type of the follow-up's lead (Fresh AI ... Long term planning)
  const [types, setTypes] = useState<CategoryFilter[]>([]);
  // My leads tab: which leads, the search box (debounced) and how many rows
  const [leadFilter, setLeadFilter] = useState<LeadFilter>("NONE");
  const [leadSearchInput, setLeadSearchInput] = useState("");
  const [leadSearch, setLeadSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setLeadSearch(leadSearchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [leadSearchInput]);
  // "Show more" grows the page for one exact query; any filter change starts over
  const [shownLeads, setShownLeads] = useState({ key: "", limit: LEADS_PAGE });
  const [notif, setNotif] = useState<NotifState>("default");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<FollowUp | null>(null);
  const [saving, setSaving] = useState(false);
  // did the user pick the assignee themselves (incl. "Unassigned")?
  const [assigneeTouched, setAssigneeTouched] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<FollowUp | null>(null);
  const [form, setForm] = useState<FollowUpFormState>({
    title: "",
    description: "",
    type: "CALL",
    due: "",
    priority: "MEDIUM",
    contactId: NONE,
    dealId: NONE,
    assignedToId: NONE,
  });

  const teamApi = useApi<TeamMember[]>("/api/team", [dataVersion]);
  // "today" on the server = today in this browser's time zone
  const [tz] = useState(() => new Date().getTimezoneOffset());
  const effectiveOwner = scope === "mine" && currentUserId ? currentUserId : owner;
  const ownerQuery = effectiveOwner === "ALL" ? "" : `&assignedTo=${encodeURIComponent(effectiveOwner)}`;
  const allUrl = `/api/followups?tz=${tz}${ownerQuery}`;
  const allApi = useApi<FollowUp[]>(allUrl, [dataVersion]);
  // Tab counts + chip counts come from one endpoint (see lib/followup-counts)
  // computed over ALL pending follow-ups - the browser-side counting over the
  // 300-row-capped list drifted once teams had more than 300 follow-ups.
  const typeQueryForCounts = types.length ? `&category=${types.join(",")}` : "";
  const countsApi = useApi<{
    overdue: number;
    today: number;
    upcoming: number;
    completed: number;
    byCategory: Record<string, number>;
  }>(`/api/followups/counts?tz=${tz}${ownerQuery}${typeQueryForCounts}`, [dataVersion, effectiveOwner, types.join(",")]);
  const dealOptionsUrl = dialogOpen
    ? form.contactId !== NONE
      ? `/api/deals?contactId=${encodeURIComponent(form.contactId)}`
      : "/api/deals"
    : null;
  const dealOptionsApi = useApi<Deal[]>(dealOptionsUrl, [dataVersion]);

  const team = teamApi.data ?? [];
  const dealOptions = dealOptionsApi.data ?? [];

  /* ----- notification permission ----- */

  useEffect(() => {
    if (typeof window === "undefined") return;
    const t = setTimeout(() => {
      setNotif("Notification" in window ? Notification.permission : "unsupported");
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const enableReminders = async () => {
    const { requestNotificationPermission } = await import("@/components/crm/pwa");
    const ok = await requestNotificationPermission();
    setNotif(ok ? "granted" : "Notification" in window ? Notification.permission : "unsupported");
    toast({
      title: ok ? "Reminders enabled" : "Reminders not enabled",
      description: ok
        ? "You will be notified when follow-ups are due."
        : "Notification permission was not granted.",
    });
  };

  /* ----- auto reminders: check every 60s for follow-ups due within 15 min ----- */

  const pendingRef = useRef<FollowUp[]>([]);
  useEffect(() => {
    pendingRef.current = allApi.data ?? [];
  }, [allApi.data]);
  const notifiedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const tick = () => {
      if (typeof window === "undefined") return;
      if (!("Notification" in window) || Notification.permission !== "granted") return;
      const now = Date.now();
      for (const fu of pendingRef.current) {
        if (fu.status !== "PENDING" || notifiedRef.current.has(fu.id)) continue;
        const due = new Date(fu.dueDate).getTime();
        if (due < now - 60000 || due > now + 15 * 60000) continue;
        notifiedRef.current.add(fu.id);
        void import("@/components/crm/pwa")
          .then(({ pushReminderNotification }) => {
            pushReminderNotification(fu.title, `Due now - ${fu.contact?.name ?? fu.deal?.title ?? "no contact linked"}`);
          })
          .catch(() => {});
      }
    };
    tick();
    const timer = setInterval(tick, 60000);
    return () => clearInterval(timer);
  }, []);

  /* ----- counts from the single source of truth (/api/followups/counts) ----- */

  // per lead type: open follow-ups (the chips) - always owner-wide, never
  // narrowed by the active type filter (the tabs are, the chips are not)
  const typeCounts = countsApi.data?.byCategory ?? {};
  // the tab counts follow the Mine/Everyone scope and the type filter
  const counts: Record<Bucket, number> = {
    overdue: countsApi.data?.overdue ?? 0,
    today: countsApi.data?.today ?? 0,
    upcoming: countsApi.data?.upcoming ?? 0,
    completed: countsApi.data?.completed ?? 0,
  };

  // nothing pending at all -> open My leads: planning the next step is the work
  const autoTab: Tab = counts.overdue > 0 ? "overdue" : counts.today > 0 ? "today" : counts.upcoming > 0 ? "upcoming" : "leads";
  const tab: Tab = chosenTab ?? (countsApi.data ? autoTab : "today");
  const leadsTab = tab === "leads";
  const bucket: Bucket = tab === "leads" ? "today" : tab;
  // Until the counts arrive the opening tab is not known yet: load nothing
  // (skeleton) instead of briefly showing an empty "today" list.
  const bucketKnown = chosenTab !== null || countsApi.data !== null || countsApi.error !== null;
  const typeQuery = types.length ? `&category=${types.join(",")}` : "";
  const listUrl = bucketKnown && !leadsTab ? `/api/followups?bucket=${bucket}&tz=${tz}${ownerQuery}${typeQuery}` : null;
  const listApi = useApi<FollowUp[]>(listUrl, [dataVersion]);

  /* ----- My leads: the person's own leads, to plan the next step ----- */

  // Members always get their own leads here; admins follow Mine / Everyone
  // (and the owner pick) exactly like the follow-up tabs.
  const leadsOwner = isAdmin ? effectiveOwner : "me";
  const leadsOwnerQuery = leadsOwner === "ALL" ? "" : `&assignedTo=${encodeURIComponent(leadsOwner)}`;
  const leadsAreMine = !isAdmin || (currentUserId !== null && leadsOwner === currentUserId);
  const leadsOwnerName = leadsOwner === "ALL" || leadsAreMine ? null : (team.find((m) => m.id === leadsOwner)?.name ?? null);
  // Not-interested leads are never listed here, so the Lost type is left out
  const leadTypes = types.filter((t) => t !== "LOST");
  const leadTypeQuery = leadTypes.length ? `&category=${leadTypes.join(",")}` : "";
  const leadsQuery = `followUp=${leadFilter}&temp=${WORKABLE_TEMPS}${leadsOwnerQuery}${leadTypeQuery}`;
  // the tab badge, the two filter counts and the type chip counts
  const leadsSummaryApi = useApi<{
    total: number;
    byCategory: Record<string, number>;
    byFollowUp?: { NONE: number; PENDING: number };
  }>(`/api/contacts?summary=1&${leadsQuery}`, [dataVersion]);
  const leadsKey = `${leadsQuery}|${leadSearch}`;
  const leadLimit = shownLeads.key === leadsKey ? shownLeads.limit : LEADS_PAGE;
  const leadsApi = useApi<PlannedLead[]>(
    leadsTab
      ? `/api/contacts?next=1&sort=temp&${leadsQuery}&limit=${leadLimit}${leadSearch ? `&search=${encodeURIComponent(leadSearch)}` : ""}`
      : null,
    [dataVersion]
  );
  const leadRows = leadsApi.data ?? [];
  const leadsWithout = leadsSummaryApi.data?.byFollowUp?.NONE ?? 0;
  const leadsWith = leadsSummaryApi.data?.byFollowUp?.PENDING ?? 0;
  const canShowMoreLeads = leadRows.length >= leadLimit && leadLimit < 1000;
  const showMoreLeads = () => setShownLeads({ key: leadsKey, limit: Math.min(leadLimit + LEADS_PAGE, 1000) });
  const activeError = leadsTab ? leadsApi.error : listApi.error;

  /* ----- group overdue/today by due date ----- */

  const groups = useMemo(() => {
    const items = listApi.data ?? [];
    if (bucket !== "overdue" && bucket !== "today") {
      return [{ key: "all", label: "", items }];
    }
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const map = new Map<string, { key: string; label: string; items: FollowUp[] }>();
    for (const fu of items) {
      const due = new Date(fu.dueDate);
      const dayStart = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime();
      const dayDiff = Math.round((dayStart - startOfToday) / 86400000);
      const label = dayDiff === 0 ? "Today" : dayDiff < 0 ? `Overdue - ${-dayDiff}d` : formatDate(fu.dueDate);
      const key = String(dayStart);
      const group = map.get(key) ?? { key, label, items: [] };
      group.items.push(fu);
      map.set(key, group);
    }
    return Array.from(map.values());
  }, [bucket, listApi.data]);

  /* ----- row actions ----- */

  const toggle = async (fu: FollowUp) => {
    const status = fu.status === "COMPLETED" ? "PENDING" : "COMPLETED";
    try {
      await apiFetch<FollowUp>(`/api/followups/${fu.id}`, { method: "PATCH", body: JSON.stringify({ status }) });
      toast({ title: status === "COMPLETED" ? "Follow-up completed" : "Follow-up reopened" });
      bumpDataVersion();
    } catch (e) {
      toast({ title: "Update failed", description: errMsg(e) });
    }
  };

  const snooze = async (fu: FollowUp, days: number) => {
    try {
      const nextDue = new Date(Date.now() + days * 86400000).toISOString();
      await apiFetch<FollowUp>(`/api/followups/${fu.id}`, {
        method: "PATCH",
        body: JSON.stringify({ dueDate: nextDue, status: "PENDING" }),
      });
      toast({ title: `Snoozed ${days} day${days > 1 ? "s" : ""}`, description: fu.title });
      bumpDataVersion();
    } catch (e) {
      toast({ title: "Could not snooze", description: errMsg(e) });
    }
  };

  /* ----- dialog actions ----- */

  const openNew = () => {
    setEditing(null);
    setForm({
      title: "",
      description: "",
      type: "CALL",
      due: toLocalInput(new Date(Date.now() + 3600000).toISOString()),
      priority: "MEDIUM",
      contactId: NONE,
      dealId: NONE,
      assignedToId: currentUserId ?? NONE,
    });
    setAssigneeTouched(false);
    setDialogOpen(true);
  };

  // A new follow-up opened before the signed-in user was known (page still
  // loading) starts as "Unassigned"; unless the user picks that on purpose it
  // is theirs - it used to be saved unassigned and vanish from "Mine".
  const formAssignee =
    form.assignedToId === NONE && !editing && !assigneeTouched && currentUserId ? currentUserId : form.assignedToId;

  const openEdit = (fu: FollowUp) => {
    setEditing(fu);
    setAssigneeTouched(false);
    setForm({
      title: fu.title,
      description: fu.description ?? "",
      type: fu.type,
      due: toLocalInput(fu.dueDate),
      priority: fu.priority,
      contactId: fu.contactId ?? NONE,
      dealId: fu.dealId ?? NONE,
      assignedToId: fu.assignedToId ?? NONE,
    });
    setDialogOpen(true);
  };

  const saveFollowUp = async () => {
    if (!form.title.trim()) {
      toast({ title: "Title is required" });
      return;
    }
    const dueDate = new Date(form.due);
    if (!form.due || Number.isNaN(dueDate.getTime())) {
      toast({ title: "A valid due date is required" });
      return;
    }
    setSaving(true);
    const payload = {
      title: form.title.trim(),
      description: form.description || null,
      type: form.type,
      dueDate: dueDate.toISOString(),
      priority: form.priority,
      contactId: form.contactId === NONE ? null : form.contactId,
      dealId: form.dealId === NONE ? null : form.dealId,
      assignedToId: formAssignee === NONE ? null : formAssignee,
      userId: currentUserId,
    };
    try {
      if (editing) {
        await apiFetch<FollowUp>(`/api/followups/${editing.id}`, { method: "PATCH", body: JSON.stringify(payload) });
        toast({ title: "Follow-up updated" });
      } else {
        await apiFetch<FollowUp>("/api/followups", { method: "POST", body: JSON.stringify(payload) });
        toast({ title: "Follow-up created" });
      }
      setDialogOpen(false);
      setEditing(null);
      bumpDataVersion();
    } catch (e) {
      toast({ title: "Failed to save follow-up", description: errMsg(e) });
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    setDeleteTarget(null);
    try {
      await apiFetch<{ ok: boolean }>(`/api/followups/${id}`, { method: "DELETE" });
      toast({ title: "Follow-up deleted" });
      bumpDataVersion();
    } catch (e) {
      toast({ title: "Delete failed", description: errMsg(e) });
    }
  };

  /* ----- render ----- */

  return (
    <div className="space-y-6">
      <PageHeader
        title="Follow-ups"
        description="Never miss a client callback, email or WhatsApp reminder"
        actions={
          <>
            {notif === "granted" ? (
              <Button variant="outline" className="h-9" aria-label="Reminders are enabled">
                <Bell className="text-emerald-600 dark:text-emerald-400" /> Reminders on
              </Button>
            ) : (
              <Button
                variant="outline"
                className="h-9"
                onClick={() => void enableReminders()}
                disabled={notif === "unsupported"}
              >
                <Bell /> Enable reminders
              </Button>
            )}
            <Button onClick={openNew} className="h-9">
              <Plus /> New Follow-up
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <MiniCount label="Overdue" count={counts.overdue} dot="bg-rose-500" tone="text-rose-600 dark:text-rose-400" alert />
        <MiniCount label="Due today" count={counts.today} dot="bg-amber-500" tone="text-amber-600 dark:text-amber-400" />
        <MiniCount label="Upcoming" count={counts.upcoming} dot="bg-emerald-500" tone="text-emerald-600 dark:text-emerald-400" />
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <TabsList className="h-auto w-full flex-wrap justify-start">
          {BUCKET_META.map((b) => (
            <TabsTrigger
              key={b.value}
              value={b.value}
              className={cn("gap-1.5", b.value === "overdue" && counts.overdue > 0 && "text-rose-600 dark:text-rose-400")}
            >
              <span className={cn("h-1.5 w-1.5 rounded-full", b.dot)} aria-hidden />
              {b.label}
              <span className="rounded-full bg-muted px-1.5 text-[10px] font-semibold tabular-nums text-muted-foreground">
                {counts[b.value]}
              </span>
            </TabsTrigger>
          ))}
          {/* the leads themselves - plan the next step for each one from here */}
          <TabsTrigger value="leads" className="gap-1.5" title="Leads with no follow-up planned">
            <ContactIcon className="h-3.5 w-3.5" aria-hidden />
            {leadsAreMine ? "My leads" : "Leads"}
            <span
              className={cn(
                "rounded-full px-1.5 text-[10px] font-semibold tabular-nums",
                leadsWithout > 0
                  ? "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                  : "bg-muted text-muted-foreground"
              )}
            >
              {leadsWithout.toLocaleString("en-IN")}
            </span>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        {/* Whose follow-ups - the one switch that keeps everyone's data clear
            (on My leads only admins can look past their own leads) */}
        {(!leadsTab || isAdmin) && (
          <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label="Whose follow-ups to show">
            <Button
              variant={scope === "mine" ? "secondary" : "ghost"}
              size="sm"
              className="h-8 gap-1.5"
              aria-pressed={scope === "mine"}
              onClick={() => setScope("mine")}
            >
              <User className="h-3.5 w-3.5" /> Mine
            </Button>
            <Button
              variant={scope === "everyone" ? "secondary" : "ghost"}
              size="sm"
              className="h-8 gap-1.5"
              aria-pressed={scope === "everyone"}
              onClick={() => setScope("everyone")}
            >
              <Users className="h-3.5 w-3.5" /> Everyone
            </Button>
          </div>
        )}
        <span className="text-xs text-muted-foreground">
          {leadsTab
            ? leadsAreMine
              ? "Your leads, Hot first. The AI team only adds reminders to leads with nothing planned."
              : leadsOwnerName
                ? `${leadsOwnerName}'s leads, Hot first.`
                : scope === "everyone"
                  ? "Everyone's leads, Hot first. Pick a person to narrow down."
                  : "All leads, Hot first."
            : scope === "mine"
              ? "Follow-ups assigned to you - your daily work list."
              : isAdmin
                ? "The whole team's follow-ups. Pick a person to narrow down."
                : "The whole team's follow-ups."}
        </span>
        {scope === "everyone" && isAdmin && (
          <Select value={owner} onValueChange={setOwner}>
            <SelectTrigger className="h-9 w-[150px] sm:w-[180px]" aria-label="Filter follow-ups by owner">
              <SelectValue placeholder="All owners" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All owners</SelectItem>
              {team.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <span className="text-xs text-muted-foreground sm:ml-auto">
          {leadsTab
            ? leadSearch
              ? `${leadRows.length}${canShowMoreLeads ? "+" : ""} found`
              : `${leadRows.length.toLocaleString("en-IN")} of ${(leadsSummaryApi.data?.total ?? 0).toLocaleString("en-IN")} leads`
            : `${listApi.data?.length ?? 0} in ${BUCKET_META.find((b) => b.value === bucket)?.label.toLowerCase()}`}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">Lead type:</span>
        <LeadTypeChips
          value={leadsTab ? leadTypes : types}
          onChange={setTypes}
          counts={leadsTab ? (leadsSummaryApi.data?.byCategory ?? {}) : typeCounts}
          hide={leadsTab ? ["LOST"] : undefined}
          label={leadsTab ? "Filter leads by lead type" : "Filter follow-ups by lead type"}
        />
      </div>

      {leadsTab && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label="Which leads to show">
            <Button
              variant={leadFilter === "NONE" ? "secondary" : "ghost"}
              size="sm"
              className="h-8 gap-1.5"
              aria-pressed={leadFilter === "NONE"}
              onClick={() => setLeadFilter("NONE")}
            >
              <CalendarPlus className="h-3.5 w-3.5" /> Needs follow-up
              <span className="tabular-nums text-muted-foreground">{leadsWithout.toLocaleString("en-IN")}</span>
            </Button>
            <Button
              variant={leadFilter === "ALL" ? "secondary" : "ghost"}
              size="sm"
              className="h-8 gap-1.5"
              aria-pressed={leadFilter === "ALL"}
              onClick={() => setLeadFilter("ALL")}
            >
              All
              <span className="tabular-nums text-muted-foreground">{(leadsWithout + leadsWith).toLocaleString("en-IN")}</span>
            </Button>
          </div>
          <div className="relative w-full sm:ml-auto sm:w-64">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              type="search"
              value={leadSearchInput}
              onChange={(e) => setLeadSearchInput(e.target.value)}
              placeholder="Search name, phone, company..."
              className="h-9 pl-8"
              aria-label="Find a lead"
            />
          </div>
        </div>
      )}

      {activeError && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
          <span>{activeError}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void (leadsTab ? leadsApi.refetch() : listApi.refetch())}
            className="ml-auto"
          >
            <RefreshCw /> Retry
          </Button>
        </div>
      )}

      {leadsTab ? (
        leadsApi.loading && !leadsApi.data ? (
          <ListSkeleton />
        ) : leadRows.length === 0 ? (
          leadsApi.error ? null : (
            <EmptyState
              icon={leadSearch ? Search : CalendarCheck}
              title={
                leadSearch
                  ? `No leads match "${leadSearch}"`
                  : leadFilter === "NONE" && leadsWith > 0
                    ? "Every lead has a next step"
                    : "No leads here yet"
              }
              description={
                leadSearch
                  ? "Try a name, phone number, company or city."
                  : leadFilter === "NONE" && leadsWith > 0
                    ? "Each lead has a follow-up planned. New leads show up here until they get one."
                    : leadTypes.length > 0
                      ? "No leads of the chosen lead type."
                      : leadsAreMine
                        ? "Leads assigned to you show up here."
                        : "No leads match these filters."
              }
            />
          )
        ) : (
          <div className="max-h-[65vh] space-y-2 overflow-y-auto pr-1 scrollbar-slim">
            {leadRows.map((lead) => (
              <LeadRow key={lead.id} lead={lead} showOwner={!leadsAreMine} />
            ))}
            {canShowMoreLeads && (
              <Button variant="outline" className="w-full" onClick={showMoreLeads} disabled={leadsApi.loading}>
                {leadsApi.loading ? "Loading..." : "Show more"}
              </Button>
            )}
          </div>
        )
      ) : !bucketKnown || (listApi.loading && !listApi.data) ? (
        <ListSkeleton />
      ) : (listApi.data ?? []).length === 0 ? (
        <EmptyState
          icon={CalendarCheck}
          title={EMPTY_STATE_COPY[bucket].title}
          description={EMPTY_STATE_COPY[bucket].description}
          action={
            bucket !== "completed" ? (
              <Button size="sm" variant="outline" onClick={openNew}>
                <Plus /> New Follow-up
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="max-h-[65vh] space-y-4 overflow-y-auto pr-1 scrollbar-slim">
          {groups.map((group) => (
            <div key={group.key} className="space-y-2">
              {group.label && (
                <div className="sticky top-0 z-10 -mx-1 bg-background/95 px-1 py-1 backdrop-blur-sm">
                  <span className="text-xs font-semibold text-muted-foreground">{group.label}</span>
                </div>
              )}
              <div className="space-y-2">
                {group.items.map((fu) => (
                  <FollowUpRow key={fu.id} fu={fu} onToggle={toggle} onSnooze={snooze} onEdit={openEdit} onDelete={setDeleteTarget} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* New / Edit dialog */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditing(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit follow-up" : "New follow-up"}</DialogTitle>
            <DialogDescription>
              {editing ? "Update the reminder details below." : "Schedule a callback, email, WhatsApp or task reminder."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-4">
            <div className="grid grid-cols-1 gap-2">
              <Label htmlFor="fu-title">Title *</Label>
              <Input
                id="fu-title"
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="e.g. Follow up on proposal"
              />
            </div>
            <div className="grid grid-cols-1 gap-2">
              <Label htmlFor="fu-description">Description</Label>
              <Textarea
                id="fu-description"
                rows={2}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Context for the reminder..."
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="grid grid-cols-1 gap-2">
                <Label htmlFor="fu-type">Type</Label>
                <Select value={form.type} onValueChange={(v) => setForm((f) => ({ ...f, type: v }))}>
                  <SelectTrigger id="fu-type" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FOLLOWUP_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {FOLLOWUP_TYPE_META[t]?.label ?? t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-1 gap-2">
                <Label htmlFor="fu-priority">Priority</Label>
                <Select value={form.priority} onValueChange={(v) => setForm((f) => ({ ...f, priority: v }))}>
                  <SelectTrigger id="fu-priority" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p}>
                        {PRIORITY_LABELS[p] ?? p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2">
              <Label htmlFor="fu-due">Due date &amp; time *</Label>
              <Input
                id="fu-due"
                type="datetime-local"
                value={form.due}
                onChange={(e) => setForm((f) => ({ ...f, due: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-1 gap-2">
              <Label htmlFor="fu-contact">Lead</Label>
              <LeadPicker
                id="fu-contact"
                value={form.contactId}
                noneValue={NONE}
                noneLabel="No lead"
                current={editing?.contact ?? null}
                onChange={(id, lead) =>
                  setForm((f) => ({
                    ...f,
                    contactId: id,
                    dealId: NONE,
                    // a new follow-up goes to the lead's owner by default
                    assignedToId: !editing && lead?.assignedToId ? lead.assignedToId : f.assignedToId,
                    title: !editing && !f.title.trim() && lead ? `${FOLLOWUP_TYPE_META[f.type]?.label ?? "Follow up"}: ${lead.name}` : f.title,
                  }))
                }
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="grid grid-cols-1 gap-2">
                <Label htmlFor="fu-deal">Deal (optional)</Label>
                <Select value={form.dealId} onValueChange={(v) => setForm((f) => ({ ...f, dealId: v }))}>
                  <SelectTrigger id="fu-deal" className="w-full">
                    <SelectValue placeholder="No deal" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>No deal</SelectItem>
                    {dealOptions.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-1 gap-2">
                <Label htmlFor="fu-assignee">Assign to</Label>
                <Select
                  value={formAssignee}
                  onValueChange={(v) => {
                    setAssigneeTouched(true);
                    setForm((f) => ({ ...f, assignedToId: v }));
                  }}
                >
                  <SelectTrigger id="fu-assignee" className="w-full">
                    <SelectValue placeholder="Unassigned" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Unassigned</SelectItem>
                    {team.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void saveFollowUp()} disabled={saving}>
              {saving ? "Saving..." : editing ? "Save changes" : "Create follow-up"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete follow-up?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove &ldquo;{deleteTarget?.title}&rdquo;. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-600 text-white hover:bg-rose-600/90"
              onClick={() => void confirmDelete()}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
