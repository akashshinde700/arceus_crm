"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { ThemeProvider, useTheme } from "next-themes";
import { useCrmStore } from "@/lib/store";
import { useApi, apiFetch, dueLabel, timeAgo } from "@/lib/crm-client";
import { useToast } from "@/hooks/use-toast";
import { pushReminderNotification } from "@/components/crm/pwa";
import { PwaProvider } from "@/components/crm/pwa";
import { ContactDetailDrawer } from "@/components/crm/ContactDetailDrawer";
import { ScheduleFollowUpDialog } from "@/components/crm/ScheduleFollowUpDialog";
import { HelpGuideDialog } from "@/components/crm/HelpGuideDialog";
import { FollowUpTypeIcon, MemberAvatar } from "@/components/crm/shared";
import { UserMenu } from "@/components/crm/UserMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Notification } from "@/lib/types";
import type { ViewId } from "@/lib/types";
import {
  LayoutDashboard,
  Users,
  Building2,
  KanbanSquare,
  CalendarCheck,
  Mail,
  MessageCircle,
  Inbox as InboxIcon,
  Megaphone,
  Bot,
  Bird,
  UsersRound,
  Settings,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Bell,
  Moon,
  Sun,
  HeartPulse,
  CheckCircle2,
  Zap,
  ShieldAlert,
  UserPlus,
  RefreshCw,
  CircleHelp,
} from "lucide-react";

// Lazy-loaded views (each is a named export)
const DashboardView = dynamic(() => import("@/components/crm/views/DashboardView").then((m) => m.DashboardView), { loading: () => <ViewSkeleton /> });
const LeadsView = dynamic(() => import("@/components/crm/views/LeadsView").then((m) => m.LeadsView), { loading: () => <ViewSkeleton /> });
const PipelineView = dynamic(() => import("@/components/crm/views/PipelineView").then((m) => m.PipelineView), { loading: () => <ViewSkeleton /> });
const FollowUpsView = dynamic(() => import("@/components/crm/views/FollowUpsView").then((m) => m.FollowUpsView), { loading: () => <ViewSkeleton /> });
const EmailCenterView = dynamic(() => import("@/components/crm/views/EmailCenterView").then((m) => m.EmailCenterView), { loading: () => <ViewSkeleton /> });
const WhatsAppCenterView = dynamic(() => import("@/components/crm/views/WhatsAppCenterView").then((m) => m.WhatsAppCenterView), { loading: () => <ViewSkeleton /> });
const TeamView = dynamic(() => import("@/components/crm/views/TeamView").then((m) => m.TeamView), { loading: () => <ViewSkeleton /> });
const SettingsView = dynamic(() => import("@/components/crm/views/SettingsView").then((m) => m.SettingsView), { loading: () => <ViewSkeleton /> });
const CampaignsView = dynamic(() => import("@/components/crm/views/CampaignsView").then((m) => m.CampaignsView), { loading: () => <ViewSkeleton /> });
const AiTeamView = dynamic(() => import("@/components/crm/views/AiTeamView").then((m) => m.AiTeamView), { loading: () => <ViewSkeleton /> });
const AiHunterView = dynamic(() => import("@/components/crm/views/AiHunterView").then((m) => m.AiHunterView), { loading: () => <ViewSkeleton /> });
const ClientsView = dynamic(() => import("@/components/crm/views/ClientsView").then((m) => m.ClientsView), { loading: () => <ViewSkeleton /> });
const InboxView = dynamic(() => import("@/components/crm/views/InboxView").then((m) => m.InboxView), { loading: () => <ViewSkeleton /> });

function ViewSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-56" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-xl" />
    </div>
  );
}

const NAV: { group: string; items: { id: ViewId; label: string; icon: React.ComponentType<{ className?: string }> }[] }[] = [
  {
    group: "Overview",
    items: [{ id: "dashboard", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    group: "Sales",
    items: [
      { id: "leads", label: "Leads", icon: Users },
      { id: "pipeline", label: "Pipeline", icon: KanbanSquare },
      { id: "followups", label: "Follow-ups", icon: CalendarCheck },
    ],
  },
  {
    group: "Client Lead-Gen",
    items: [
      { id: "clients", label: "Clients", icon: Building2 },
    ],
  },
  {
    group: "Outreach",
    items: [
      { id: "inbox", label: "Inbox", icon: InboxIcon },
      { id: "email", label: "Email", icon: Mail },
      { id: "whatsapp", label: "WhatsApp", icon: MessageCircle },
      { id: "campaigns", label: "Bulk Campaigns", icon: Megaphone },
    ],
  },
  {
    group: "Intelligence",
    items: [
      { id: "aihunter", label: "AI Hunter", icon: Bird },
      { id: "aiteam", label: "AI Team", icon: Bot },
    ],
  },
  {
    group: "Manage",
    items: [
      { id: "team", label: "Team", icon: UsersRound },
      { id: "settings", label: "Settings", icon: Settings },
    ],
  },
];

/** Sections only an admin may open (the API enforces the same rule). */
const ADMIN_ONLY_VIEWS = new Set<ViewId>(["aihunter", "aiteam", "clients", "settings"]);

const VIEW_TITLES: Record<ViewId, string> = {
  dashboard: "Dashboard",
  leads: "Leads",
  clients: "Clients",
  pipeline: "Pipeline",
  followups: "Follow-ups",
  inbox: "Unified Inbox",
  email: "Email Outreach",
  whatsapp: "WhatsApp Outreach",
  campaigns: "Bulk Campaigns",
  aiteam: "AI Team",
  aihunter: "AI Hunter",
  team: "Team",
  settings: "Settings",
};

interface TeamMemberLite {
  id: string;
  name: string;
  email: string;
  role: string;
  color: string;
  active: boolean;
}

interface FollowUpLite {
  id: string;
  title: string;
  type: string;
  dueDate: string;
  status: string;
  priority: string;
  contact?: { id: string; name: string; company?: string | null } | null;
}

export function CrmApp() {
  const view = useCrmStore((s) => s.view);
  const setView = useCrmStore((s) => s.setView);
  const sidebarOpen = useCrmStore((s) => s.sidebarOpen);
  const setSidebarOpen = useCrmStore((s) => s.setSidebarOpen);
  const sidebarCollapsed = useCrmStore((s) => s.sidebarCollapsed);
  const toggleSidebarCollapsed = useCrmStore((s) => s.toggleSidebarCollapsed);
  const currentUserId = useCrmStore((s) => s.currentUserId);
  const setCurrentUserId = useCrmStore((s) => s.setCurrentUserId);
  const dataVersion = useCrmStore((s) => s.dataVersion);

  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const notifiedRef = useRef<Set<string>>(new Set());
  const { toast } = useToast();

  // First visit: show the short "How to use" guide once. It can always be
  // reopened with the ? button in the top bar.
  useEffect(() => {
    const t = setTimeout(() => {
      let seen = false;
      try {
        seen = window.localStorage.getItem("arceus.guide.seen") === "1";
      } catch {
        seen = false;
      }
      if (!seen) setHelpOpen(true);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // Deep links: /?view=leads is used by PWA app shortcuts and installed launches
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("view");
    if (requested && requested in VIEW_TITLES) {
      setView(requested as ViewId);
    }
  }, []);

  // Keep ?view= in the URL so refresh / share / shortcut launch preserves the view
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("view") !== view) {
      url.searchParams.set("view", view);
      window.history.replaceState(null, "", url.toString());
    }
  }, [view]);

  const { data: team } = useApi<TeamMemberLite[]>("/api/team", [dataVersion]);
  const { data: dueFollowups, refetch: refetchDue } = useApi<FollowUpLite[]>("/api/followups?status=PENDING", [dataVersion]);
  // Unified inbox unread badge (polled every 30s alongside notifications)
  const { data: inboxMeta, refetch: refetchInboxMeta } = useApi<{ unreadTotal: number; open: number }>("/api/conversations?meta=1", [dataVersion]);
  useEffect(() => {
    const t = setInterval(() => refetchInboxMeta(), 30000);
    return () => clearInterval(t);
  }, [refetchInboxMeta]);
  const inboxUnread = inboxMeta?.unreadTotal || 0;

  // Automation alerts (missed follow-ups, cool-downs, forwarded leads)
  const { data: notifData, refetch: refetchNotifs } = useApi<{ items: Notification[]; unread: number }>("/api/notifications", [notifOpen, dataVersion]);
  useEffect(() => {
    const t = setInterval(() => refetchNotifs(), 30000);
    return () => clearInterval(t);
  }, [refetchNotifs]);

  const notifications = notifData?.items || [];
  const unreadNotifs = notifData?.unread || 0;

  // Authentication bootstrap: find out who is signed in from the session
  // cookie. When the server enforces auth and we have no session, the
  // middleware has usually already redirected to /login - this covers the
  // SPA case (e.g. after the cookie expired in a long-lived tab).
  const [authUserId, setAuthUserId] = useState<string | null | undefined>(undefined);
  const [authOpen, setAuthOpen] = useState(true);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth", { cache: "no-store" });
        const data = (await res.json()) as { authRequired?: boolean; authenticated?: boolean; userId?: string | null };
        if (cancelled) return;
        setAuthOpen(Boolean(data.authRequired));
        if (data.authRequired && !data.authenticated) {
          // full page load, not a client transition - drop all in-memory CRM state
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.assign("/login");
          return;
        }
        setAuthUserId(data.userId ?? null);
      } catch {
        if (!cancelled) setAuthUserId(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Set current user once team loads. With login enabled the user always
  // comes from the session (never a teammate); only the open dev mode
  // falls back to the first member.
  useEffect(() => {
    if (team && team.length > 0 && !currentUserId && !authOpen) {
      setCurrentUserId(team[0].id);
    }
  }, [team, currentUserId, setCurrentUserId, authOpen]);

  useEffect(() => {
    if (authUserId && team) setCurrentUserId(authUserId);
  }, [authUserId, team, setCurrentUserId]);

  const me = team?.find((m) => m.id === currentUserId) || (authOpen ? undefined : team?.[0]);

  // Admin = open dev mode, the owner's API-secret login (no user id), or a
  // member with role ADMIN or MANAGER. Unknown while auth/team are loading -> not admin.
  // The API enforces the same rule; this only hides what would 403.
  const isAdmin = !authOpen || authUserId === null || me?.role === "ADMIN" || me?.role === "MANAGER";
  const setIsAdmin = useCrmStore((s) => s.setIsAdmin);
  useEffect(() => {
    setIsAdmin(isAdmin);
  }, [isAdmin, setIsAdmin]);

  const pending = useMemo(() => (dueFollowups || []).filter((f) => f.status === "PENDING"), [dueFollowups]);
  const overdue = useMemo(() => pending.filter((f) => new Date(f.dueDate) < new Date()), [pending]);
  const reminderList = useMemo(() => pending.filter((f) => new Date(f.dueDate).getTime() - Date.now() < 15 * 60 * 1000).slice(0, 5), [pending]);

  // Reminder loop: browser notification for follow-ups due within 15 minutes
  useEffect(() => {
    const check = () => {
      for (const f of reminderList) {
        if (notifiedRef.current.has(f.id)) continue;
        notifiedRef.current.add(f.id);
        pushReminderNotification(
          "Follow-up reminder",
          `${f.title}${f.contact ? ` - ${f.contact.name}` : ""}`,
          "/?view=followups"
        );
      }
    };
    check();
    const interval = setInterval(check, 60000);
    return () => clearInterval(interval);
  }, [reminderList]);

  // Desktop PWA keyboard shortcuts: Ctrl/Cmd+K palette, Alt+1..6 view switch, Alt+B sidebar
  useEffect(() => {
    const quickViews: Record<string, ViewId> = {
      "1": "dashboard",
      "2": "leads",
      "3": "pipeline",
      "4": "followups",
      "5": "inbox",
      "6": "settings",
    };
    const down = (e: KeyboardEvent) => {
      if (!e.key) return;
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setSearchOpen((open) => !open);
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (e.key in quickViews) {
          e.preventDefault();
          setView(quickViews[e.key]);
        } else if (e.key.toLowerCase() === "b") {
          e.preventDefault();
          toggleSidebarCollapsed();
        }
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, [setView, toggleSidebarCollapsed]);

  const { data: allContacts } = useApi<Array<{ id: string; name: string; company?: string | null; phone?: string | null; email?: string | null }>>("/api/contacts", [searchOpen, dataVersion]);
  const { data: allDeals } = useApi<Array<{ id: string; title: string; value: number; stage: string; contact?: { name?: string | null } | null }>>("/api/deals", [searchOpen, dataVersion]);

  const completeFollowUp = async (f: FollowUpLite) => {
    try {
      await apiFetch(`/api/followups/${f.id}`, { method: "PATCH", body: JSON.stringify({ status: "COMPLETED", userId: currentUserId }) });
      toast({ title: "Follow-up completed", description: f.title });
      refetchDue();
      setNotifOpen(false);
      setView("followups");
    } catch {
      toast({ title: "Could not complete", variant: "destructive" });
    }
  };

  const currentTitle = VIEW_TITLES[view];

  const sidebarContent = (collapsed: boolean, isDrawer = false) => (
    <div className="flex h-full flex-col">
      <div className={`flex h-14 items-center gap-2.5 border-b border-sidebar-border px-4 ${collapsed ? "justify-center px-2" : ""}`}>
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm">
          <HeartPulse className="h-4.5 w-4.5" />
        </div>
        {!collapsed && (
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight">Arceus CRM</p>
            <p className="text-[10px] text-muted-foreground">Arceus India - Sales</p>
          </div>
        )}
      </div>
      <nav className="flex-1 space-y-4 overflow-y-auto scrollbar-slim px-2 py-4" aria-label="Main navigation">
        {NAV.filter((g) => isAdmin || g.items.some((i) => !ADMIN_ONLY_VIEWS.has(i.id))).map((g) => (
          <div key={g.group}>
            {!collapsed && <p className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">{g.group}</p>}
            <ul className="space-y-0.5">
              {g.items.filter((item) => isAdmin || !ADMIN_ONLY_VIEWS.has(item.id)).map((item) => {
                const active = view === item.id;
                const Icon = item.icon;
                return (
                  <li key={item.id}>
                    <button
                      onClick={() => {
                        setView(item.id);
                        setSidebarOpen(false); // close the mobile drawer after navigation
                      }}
                      aria-current={active ? "page" : undefined}
                      title={collapsed ? item.label : undefined}
                      className={`relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
                        active
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                      } ${collapsed ? "justify-center" : ""}`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {!collapsed && <span>{item.label}</span>}
                      {!collapsed && item.id === "followups" && overdue.length > 0 && (
                        <span className="ml-auto rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{overdue.length}</span>
                      )}
                      {!collapsed && item.id === "inbox" && inboxUnread > 0 && (
                        <span className="ml-auto rounded-full bg-emerald-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{inboxUnread}</span>
                      )}
                      {collapsed && item.id === "inbox" && inboxUnread > 0 && (
                        <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-emerald-500" aria-hidden />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className={`border-t border-sidebar-border p-3 ${collapsed ? "px-2" : ""}`}>
        {me ? (
          <div className={`flex items-center gap-2.5 ${collapsed ? "justify-center" : ""}`}>
            <MemberAvatar name={me.name} color={me.color} size="sm" />
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold">{me.name}</p>
                <p className="truncate text-[10px] text-muted-foreground">{me.role}</p>
              </div>
            )}
            <ThemeToggle compact={collapsed} />
          </div>
        ) : (
          <Skeleton className="h-8 w-full" />
        )}
        {!collapsed && !isDrawer && (
          <button
            onClick={toggleSidebarCollapsed}
            className="mt-2 flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-sidebar-accent"
          >
            <PanelLeftClose className="h-3.5 w-3.5" /> Collapse
          </button>
        )}
        {collapsed && (
          <button
            onClick={toggleSidebarCollapsed}
            aria-label="Expand sidebar"
            className="mt-2 flex w-full items-center justify-center rounded-md p-1.5 text-muted-foreground hover:bg-sidebar-accent"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop & tablet sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 hidden border-r border-sidebar-border bg-sidebar md:block transition-all duration-200 ${
          sidebarCollapsed ? "w-[64px]" : "md:w-[204px] lg:w-[230px]"
        }`}
      >
        {sidebarContent(sidebarCollapsed)}
      </aside>

      {/* Mobile sidebar */}
      <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
        <SheetContent side="left" className="w-[260px] bg-sidebar p-0 [&>button]:hidden">
          <SheetHeader className="sr-only">
            <SheetTitle>Navigation</SheetTitle>
          </SheetHeader>
          {sidebarContent(false, true)}
        </SheetContent>
      </Sheet>

      {/* Main column */}
      <div className={`flex min-h-screen w-full flex-col transition-all duration-200 ${sidebarCollapsed ? "md:pl-[64px]" : "md:pl-[204px] lg:pl-[230px]"}`}>
        {/* Topbar */}
        <header className="sticky top-0 z-30 flex min-h-14 items-center gap-2 border-b bg-background/80 px-3 pt-[env(safe-area-inset-top)] backdrop-blur sm:px-5">
          <Button variant="ghost" size="icon" className="h-10 w-10 md:hidden" onClick={() => setSidebarOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </Button>
          <h2 className="hidden text-sm font-semibold sm:block sm:w-40">{currentTitle}</h2>

          <button
            onClick={() => setSearchOpen(true)}
            className="ml-0 flex h-9 flex-1 items-center gap-2 rounded-lg border bg-muted/40 px-3 text-sm text-muted-foreground transition-colors hover:bg-muted sm:ml-2 sm:max-w-md"
            aria-label="Search contacts and deals"
          >
            <Search className="h-4 w-4" />
            <span className="flex-1 text-left">Search leads, deals...</span>
            <kbd className="hidden rounded border bg-background px-1.5 text-[10px] font-semibold sm:inline-block">Ctrl K</kbd>
          </button>

          <div className="ml-auto flex items-center gap-1.5">
            <PwaProvider />
            <Button
              variant="ghost"
              size="icon"
              aria-label="How to use this CRM"
              title="How to use this CRM"
              onClick={() => setHelpOpen(true)}
            >
              <CircleHelp className="h-4.5 w-4.5" />
            </Button>
            <UserMenu me={me} />
            <Popover open={notifOpen} onOpenChange={setNotifOpen}>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon" className="relative" aria-label={`Alerts, ${unreadNotifs + overdue.length} unread`}>
                  <Bell className="h-4.5 w-4.5" />
                  {unreadNotifs + overdue.length > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                      {unreadNotifs + overdue.length > 99 ? "99+" : unreadNotifs + overdue.length}
                    </span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-96 p-0">
                <div className="flex items-center justify-between border-b px-3 py-2.5">
                  <div>
                    <p className="text-sm font-semibold">Alerts & Reminders</p>
                    <p className="text-xs text-muted-foreground">{overdue.length} overdue follow-ups - {unreadNotifs} unread alerts</p>
                  </div>
                  {unreadNotifs > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={async () => {
                        await apiFetch("/api/notifications", { method: "PATCH", body: JSON.stringify({ all: true }) });
                        refetchNotifs();
                      }}
                    >
                      <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Mark read
                    </Button>
                  )}
                </div>
                {/* Automation alerts */}
                {notifications.length > 0 && (
                  <div className="max-h-64 overflow-y-auto scrollbar-slim">
                    <p className="sticky top-0 bg-background/95 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground backdrop-blur">Automation alerts</p>
                    {notifications.slice(0, 8).map((n) => (
                      <div key={n.id} className={`flex items-start gap-2.5 border-b px-3 py-2.5 last:border-0 ${n.read ? "opacity-60" : ""}`}>
                        <div className="mt-0.5 shrink-0">{notifIcon(n.type)}</div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium">{n.title}</p>
                          {n.body && <p className="line-clamp-2 text-[11px] text-muted-foreground">{n.body}</p>}
                          <p className="text-[10px] text-muted-foreground/70">{timeAgo(n.createdAt)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {/* Follow-up reminders */}
                <div className="max-h-64 overflow-y-auto scrollbar-slim">
                  <p className="sticky top-0 bg-background/95 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground backdrop-blur">Follow-up reminders</p>
                  {pending.length === 0 && <p className="p-4 text-center text-xs text-muted-foreground">All caught up. Nice work!</p>}
                  {pending.slice(0, 10).map((f) => {
                    const due = dueLabel(f.dueDate);
                    return (
                      <div key={f.id} className="flex items-center gap-2.5 border-b px-3 py-2.5 last:border-0">
                        <FollowUpTypeIcon type={f.type} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium">{f.title}</p>
                          <p className={`text-[11px] ${dueToneClass(due.tone)}`}>{due.text}{f.contact ? ` - ${f.contact.name}` : ""}</p>
                        </div>
                        <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => completeFollowUp(f)} aria-label="Complete follow-up">
                          <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
                <button
                  className="w-full border-t py-2 text-xs font-medium text-primary hover:bg-accent"
                  onClick={() => {
                    setNotifOpen(false);
                    setView("followups");
                  }}
                >
                  View all follow-ups
                </button>
              </PopoverContent>
            </Popover>
          </div>
        </header>

        {/* View body (extra bottom clearance so the mobile tab bar never covers content) */}
        <main className="flex-1 px-3 py-4 pb-20 sm:px-5 sm:py-6 md:pb-6">
          <div className="mx-auto max-w-[1680px] pb-4">
            {view === "dashboard" && <DashboardView />}
            {view === "leads" && <LeadsView />}
            {view === "clients" && isAdmin && <ClientsView />}
            {view === "pipeline" && <PipelineView />}
            {view === "followups" && <FollowUpsView />}
            {view === "inbox" && <InboxView />}
            {view === "email" && <EmailCenterView />}
            {view === "whatsapp" && <WhatsAppCenterView />}
            {view === "campaigns" && <CampaignsView />}
            {ADMIN_ONLY_VIEWS.has(view) && !isAdmin ? (
              <div className="rounded-xl border p-8 text-center text-sm text-muted-foreground">
                This section is available to admins only.
              </div>
            ) : (
              <>
                {view === "aiteam" && <AiTeamView />}
                {view === "aihunter" && <AiHunterView />}
              </>
            )}
            {view === "team" && <TeamView />}
            {view === "settings" && isAdmin && <SettingsView />}
          </div>
        </main>

        {/* Sticky footer (desktop; on phones the tab bar below is the bottom element) */}
        <footer className="mt-auto hidden border-t bg-sidebar/60 md:block">
          <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-muted-foreground">
            <p className="flex items-center gap-1.5">
              <HeartPulse className="h-3.5 w-3.5 text-emerald-500" />
              <span className="font-semibold text-foreground">Arceus CRM</span>
              <span className="hidden sm:inline">- Enquiry to installation pipeline, follow-ups, email & WhatsApp outreach</span>
            </p>
            <p>
              {pending.length} open follow-ups - {timeAgoSafe()}
              <span className="hidden sm:inline"> - Works offline as a PWA</span>
            </p>
          </div>
        </footer>

        {/* Mobile quick tab bar - frequent CRM workflows, thumb-reachable.
            Sticky bottom: sits at viewport bottom while scrolling, and at the
            document end on short pages (no content is ever permanently hidden). */}
        <nav
          aria-label="Quick links"
          className="sticky bottom-0 z-40 border-t bg-background/95 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur supports-[backdrop-filter]:bg-background/80 md:hidden"
        >
          <ul className="mx-auto flex max-w-md items-stretch pb-safe">
            {(
              [
                { id: "dashboard", label: "Home", icon: LayoutDashboard, badge: 0 },
                { id: "leads", label: "Leads", icon: Users, badge: 0 },
                { id: "pipeline", label: "Pipeline", icon: KanbanSquare, badge: 0 },
                { id: "followups", label: "Tasks", icon: CalendarCheck, badge: overdue.length },
                { id: "inbox", label: "Inbox", icon: InboxIcon, badge: inboxUnread },
              ] as const
            ).map((item) => {
              const active = view === item.id;
              const Icon = item.icon;
              return (
                <li key={item.id} className="flex-1">
                  <button
                    onClick={() => setView(item.id)}
                    aria-current={active ? "page" : undefined}
                    className={`relative flex min-h-[52px] w-full flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[10px] font-medium transition-colors ${
                      active ? "text-primary" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <span className="relative">
                      <Icon className="h-5 w-5" aria-hidden />
                      {item.badge > 0 && (
                        <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold leading-none text-white">
                          {item.badge > 9 ? "9+" : item.badge}
                        </span>
                      )}
                    </span>
                    <span>{item.label}</span>
                    {active && <span className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-primary" aria-hidden />}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>

      {/* Contact drawer */}
      <ContactDetailDrawer />

      {/* Quick "Schedule follow-up" (Leads page, lead drawer) */}
      <ScheduleFollowUpDialog />

      {/* "How to use" guide (auto-opens once, ? button in the top bar reopens it) */}
      <HelpGuideDialog
        open={helpOpen}
        onOpenChange={(open) => {
          setHelpOpen(open);
          if (!open) {
            try {
              window.localStorage.setItem("arceus.guide.seen", "1");
            } catch {
              /* private mode - just skip persistence */
            }
          }
        }}
      />

      {/* Command palette */}
      <CommandDialog open={searchOpen} onOpenChange={setSearchOpen}>
        <CommandInput placeholder="Search leads, companies, deals or jump to a view..." />
        <CommandList className="max-h-[400px] scrollbar-slim">
          <CommandEmpty>No results found.</CommandEmpty>
          <CommandGroup heading="Go to">
            {NAV.flatMap((g) => g.items).map((item) => (
              <CommandItem key={item.id} onSelect={() => { setView(item.id); setSearchOpen(false); }}>
                <item.icon className="mr-2 h-4 w-4" />
                {item.label}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Leads">
            {(allContacts || []).slice(0, 8).map((c) => (
              <CommandItem key={c.id} onSelect={() => { useCrmStore.getState().openContact(c.id); setSearchOpen(false); }}>
                <Users className="mr-2 h-4 w-4 text-muted-foreground" />
                <span>{c.name}</span>
                {c.company && <span className="ml-1 text-xs text-muted-foreground">- {c.company}</span>}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Deals">
            {(allDeals || []).slice(0, 6).map((d) => (
              <CommandItem key={d.id} onSelect={() => { setView("pipeline"); setSearchOpen(false); }}>
                <KanbanSquare className="mr-2 h-4 w-4 text-muted-foreground" />
                <span>{d.title}</span>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Desktop Window & Shortcuts">
            <CommandItem
              onSelect={() => {
                window.open(`/?view=${view}`, "_blank", "noopener,width=1280,height=840");
                setSearchOpen(false);
              }}
            >
              <LayoutDashboard className="mr-2 h-4 w-4 text-muted-foreground" />
              <span>Open {currentTitle} in new window</span>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </div>
  );
}

function dueToneClass(tone: "overdue" | "today" | "soon" | "later") {
  switch (tone) {
    case "overdue":
      return "text-rose-500";
    case "today":
      return "text-amber-500";
    case "soon":
      return "text-emerald-600 dark:text-emerald-400";
    default:
      return "text-muted-foreground";
  }
}

function notifIcon(type: string) {
  const cls = "h-4 w-4";
  if (type === "FOLLOW_UP_OVERDUE") return <ShieldAlert className={`${cls} text-amber-500`} />;
  if (type === "FOLLOW_UP_ESCALATED") return <Zap className={`${cls} text-rose-500`} />;
  if (type === "COOLDOWN_READY") return <RefreshCw className={`${cls} text-emerald-500`} />;
  if (type === "LEAD_FORWARDED") return <UserPlus className={`${cls} text-sky-500`} />;
  return <Zap className={`${cls} text-primary`} />;
}

function timeAgoSafe() {
  return new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function ThemeToggle({ compact }: { compact?: boolean }) {
  const { setTheme } = useTheme();
  const toggle = () => {
    const isDark = document.documentElement.classList.contains("dark");
    setTheme(isDark ? "light" : "dark");
  };
  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-7 w-7"
      onClick={toggle}
      aria-label="Toggle dark mode"
      title="Toggle theme"
    >
      <Sun className="h-3.5 w-3.5 dark:hidden" />
      <Moon className="hidden h-3.5 w-3.5 dark:block" />
    </Button>
  );
}

export default function Page() {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <TooltipProvider delayDuration={200}>
        <CrmApp />
      </TooltipProvider>
    </ThemeProvider>
  );
}
