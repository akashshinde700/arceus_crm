"use client";

import { useState } from "react";
import {
  AlarmClock,
  Contact,
  Loader2,
  MoreVertical,
  Pencil,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { EmptyState, MemberAvatar, PageHeader } from "@/components/crm/shared";
import { useToast } from "@/hooks/use-toast";
import { apiFetch, formatMoney, useApi } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
import { TEAM_ROLES, type TeamMember } from "@/lib/types";
import { cn } from "@/lib/utils";

/* ---------------- Types ---------------- */

interface MemberStats {
  leads: number;
  deals: number;
  openDeals: number;
  wonValue: number;
  openValue: number;
  pendingFollowUps: number;
  overdueFollowUps: number;
}

type TeamMemberWithStats = TeamMember & { stats: MemberStats };

interface MemberForm {
  name: string;
  email: string;
  phone: string;
  role: string;
  color: string;
}

/* ---------------- Constants ---------------- */

const PRESET_COLORS: { name: string; hex: string }[] = [
  { name: "Emerald", hex: "#10b981" },
  { name: "Amber", hex: "#f59e0b" },
  { name: "Violet", hex: "#8b5cf6" },
  { name: "Pink", hex: "#ec4899" },
  { name: "Teal", hex: "#14b8a6" },
  { name: "Orange", hex: "#f97316" },
  { name: "Lime", hex: "#84cc16" },
  { name: "Cyan", hex: "#06b6d4" },
];

const ROLE_CLS: Record<string, string> = {
  ADMIN: "border-violet-500/40 bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300",
  MANAGER: "border-amber-500/40 bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
  REP: "border-teal-500/40 bg-teal-50 text-teal-700 dark:bg-teal-500/10 dark:text-teal-300",
};

const EMPTY_FORM: MemberForm = { name: "", email: "", phone: "", role: "REP", color: PRESET_COLORS[0].hex };

/* ---------------- Small building blocks ---------------- */

function MiniStat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg bg-muted/50 px-2.5 py-2">
      <p className="text-[11px] leading-none text-muted-foreground">{label}</p>
      <p className={cn("mt-1.5 text-sm font-semibold tabular-nums", tone)}>{value}</p>
    </div>
  );
}

function SummaryCard({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  tone?: string;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted">
          <Icon className="h-4 w-4 text-muted-foreground" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs text-muted-foreground">{label}</p>
          <p className={cn("mt-0.5 truncate text-lg font-semibold tabular-nums", tone)}>{value}</p>
        </div>
      </div>
    </Card>
  );
}

/* ---------------- Main view ---------------- */

export function TeamView() {
  const { toast } = useToast();
  const dataVersion = useCrmStore((s) => s.dataVersion);
  const bumpDataVersion = useCrmStore((s) => s.bumpDataVersion);
  const currentUserId = useCrmStore((s) => s.currentUserId);
  const setCurrentUserId = useCrmStore((s) => s.setCurrentUserId);

  const { data: members, loading, error, refetch } = useApi<TeamMemberWithStats[]>("/api/team", [dataVersion]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<TeamMemberWithStats | null>(null);
  const [form, setForm] = useState<MemberForm>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TeamMemberWithStats | null>(null);
  const [deleting, setDeleting] = useState(false);

  const list = members ?? [];
  const maxLoad = Math.max(1, ...list.map((m) => m.stats.pendingFollowUps));
  const totals = {
    leads: list.reduce((s, m) => s + m.stats.leads, 0),
    openValue: list.reduce((s, m) => s + m.stats.openValue, 0),
    overdue: list.reduce((s, m) => s + m.stats.overdueFollowUps, 0),
  };

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setDialogOpen(true);
  };

  const openEdit = (m: TeamMemberWithStats) => {
    setEditing(m);
    setForm({ name: m.name, email: m.email, phone: m.phone ?? "", role: m.role, color: m.color || PRESET_COLORS[0].hex });
    setFormError(null);
    setDialogOpen(true);
  };

  const setAsMe = (m: TeamMemberWithStats) => {
    setCurrentUserId(m.id);
    toast({ title: `You are now ${m.name}`, description: "Dashboards and actions act on behalf of this member." });
  };

  const saveMember = async () => {
    if (!form.name.trim() || !form.email.trim()) {
      setFormError("Name and email are required.");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const body = JSON.stringify({
        name: form.name.trim(),
        email: form.email.trim(),
        role: form.role,
        phone: form.phone.trim() || null,
        color: form.color,
      });
      if (editing) {
        await apiFetch<TeamMember>(`/api/team/${editing.id}`, { method: "PATCH", body });
      } else {
        await apiFetch<TeamMember>("/api/team", { method: "POST", body });
      }
      toast({ title: editing ? "Member updated" : "Member added", description: form.name.trim() });
      setDialogOpen(false);
      refetch();
      bumpDataVersion();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (m: TeamMemberWithStats, active: boolean) => {
    setBusyId(m.id);
    try {
      await apiFetch<TeamMember>(`/api/team/${m.id}`, { method: "PATCH", body: JSON.stringify({ active }) });
      toast({
        title: active ? "Member activated" : "Member deactivated",
        description: `${m.name} will ${active ? "start" : "stop"} receiving new assignments.`,
      });
      refetch();
      bumpDataVersion();
    } catch (e) {
      toast({ title: "Update failed", description: e instanceof Error ? e.message : "Please try again." });
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch<{ ok: boolean }>(`/api/team/${deleteTarget.id}`, { method: "DELETE" });
      toast({ title: "Member removed", description: `${deleteTarget.name} was removed from the team.` });
      refetch();
      bumpDataVersion();
    } catch (e) {
      toast({ title: "Delete failed", description: e instanceof Error ? e.message : "Please try again." });
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4 sm:space-y-6">
        <PageHeader
          title="Team"
          description="Everyone bringing clients, closing deals and sending follow-ups"
          actions={<Skeleton className="h-9 w-32" />}
        />
        <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 sm:gap-6 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-72 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-4 sm:space-y-6">
        <PageHeader title="Team" description="Everyone bringing clients, closing deals and sending follow-ups" />
        <Card className="p-4 sm:p-6">
          <p className="text-sm font-medium text-destructive">{error}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>
            Try again
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader
        title="Team"
        description="Everyone bringing clients, closing deals and sending follow-ups"
        actions={
          <Button onClick={openAdd}>
            <UserPlus className="h-4 w-4" /> Add member
          </Button>
        }
      />

      {/* Summary strip */}
      <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
        <SummaryCard icon={Users} label="Total members" value={String(list.length)} />
        <SummaryCard icon={Contact} label="Total leads" value={String(totals.leads)} />
        <SummaryCard icon={Wallet} label="Open pipeline value" value={formatMoney(totals.openValue, "INR")} />
        <SummaryCard
          icon={AlarmClock}
          label="Overdue follow-ups"
          value={String(totals.overdue)}
          tone={totals.overdue > 0 ? "text-rose-600 dark:text-rose-400" : undefined}
        />
      </div>

      {/* Members grid */}
      {list.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No team members yet"
          description="Add your first teammate to start assigning leads, deals and follow-ups."
          action={
            <Button onClick={openAdd}>
              <UserPlus className="h-4 w-4" /> Add member
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 sm:gap-6 xl:grid-cols-3">
          {list.map((m) => (
            <Card
              key={m.id}
              className={cn("relative p-5 transition-shadow hover:shadow-md", m.id === currentUserId && "ring-1 ring-primary")}
            >
              <div className="flex items-start gap-3">
                <MemberAvatar name={m.name} color={m.color} size="lg" className={cn(!m.active && "opacity-50 grayscale")} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="max-w-full truncate text-sm font-semibold">{m.name}</p>
                    <Badge
                      variant="outline"
                      className={cn("border text-[10px] uppercase tracking-wide", ROLE_CLS[m.role] ?? ROLE_CLS.REP)}
                    >
                      {m.role}
                    </Badge>
                    {m.id === currentUserId && <Badge className="border-transparent bg-primary/10 text-primary">You</Badge>}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">{m.email}</p>
                  {m.phone ? <p className="mt-0.5 text-xs text-muted-foreground">{m.phone}</p> : null}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Switch
                    checked={m.active}
                    disabled={busyId === m.id}
                    onCheckedChange={(v) => toggleActive(m, v)}
                    aria-label={`Toggle active status for ${m.name}`}
                  />
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Member actions">
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuItem onSelect={() => setAsMe(m)}>
                        <UserCheck className="h-4 w-4" /> Set as me
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => openEdit(m)}>
                        <Pencil className="h-4 w-4" /> Edit
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onSelect={() => setDeleteTarget(m)}
                      >
                        <Trash2 className="h-4 w-4" /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2">
                <MiniStat label="Leads" value={String(m.stats.leads)} />
                <MiniStat label="Open deals" value={String(m.stats.openDeals)} />
                <MiniStat label="Open value" value={formatMoney(m.stats.openValue, "INR")} />
                <MiniStat
                  label="Won value"
                  value={formatMoney(m.stats.wonValue, "INR")}
                  tone="text-emerald-600 dark:text-emerald-400"
                />
                <MiniStat label="Pending follow-ups" value={String(m.stats.pendingFollowUps)} />
                <MiniStat
                  label="Overdue"
                  value={String(m.stats.overdueFollowUps)}
                  tone={m.stats.overdueFollowUps > 0 ? "text-rose-600 dark:text-rose-400" : undefined}
                />
              </div>

              <div className="mt-4 border-t pt-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">Follow-up load</span>
                  <span className="font-medium tabular-nums">{m.stats.pendingFollowUps} pending</span>
                </div>
                <Progress
                  value={Math.min(100, (m.stats.pendingFollowUps / maxLoad) * 100)}
                  className="mt-2 h-1.5"
                  aria-label={`Follow-up load for ${m.name}`}
                />
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Add / Edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto scrollbar-slim sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit team member" : "Add team member"}</DialogTitle>
            <DialogDescription>Members can own leads, deals and follow-ups.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            {formError && (
              <p
                role="alert"
                className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-600 dark:bg-rose-500/10 dark:text-rose-400"
              >
                {formError}
              </p>
            )}
            <div className="grid gap-2">
              <Label htmlFor="member-name">Name *</Label>
              <Input
                id="member-name"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Priya Sharma"
                autoFocus
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="member-email">Email *</Label>
              <Input
                id="member-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="priya@pulsecrm.app"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="member-phone">Phone</Label>
              <Input
                id="member-phone"
                type="tel"
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="+91 98765 43210"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="member-role">Role</Label>
              <Select value={form.role} onValueChange={(v) => setForm((f) => ({ ...f, role: v }))}>
                <SelectTrigger id="member-role" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TEAM_ROLES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label>Avatar color</Label>
              <div className="flex items-center gap-3">
                <div className="flex flex-wrap gap-2">
                  {PRESET_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      aria-label={`Color ${c.name}`}
                      aria-pressed={form.color === c.hex}
                      onClick={() => setForm((f) => ({ ...f, color: c.hex }))}
                      className={cn(
                        "h-7 w-7 rounded-full transition-transform hover:scale-110",
                        form.color === c.hex
                          ? "ring-2 ring-ring ring-offset-2 ring-offset-background"
                          : "ring-1 ring-black/10"
                      )}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
                <MemberAvatar name={form.name || "New member"} color={form.color} size="md" />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={saveMember} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {editing ? "Save changes" : "Add member"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {deleteTarget?.name ?? "this member"}?</AlertDialogTitle>
            <AlertDialogDescription>
              Their leads and deals will remain, just unassigned. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                confirmDelete();
              }}
            >
              {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
              Remove member
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
