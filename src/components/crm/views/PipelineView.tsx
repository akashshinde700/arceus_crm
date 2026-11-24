"use client";

import { useCallback, useMemo, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  closestCorners,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { MoreVertical, Package, Pencil, Plus, RefreshCw, Trash2, Trophy, XCircle } from "lucide-react";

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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { MemberAvatar, PageHeader, STAGE_META } from "@/components/crm/shared";
import { useToast } from "@/hooks/use-toast";
import { apiFetch, formatDate, formatMoney, useApi } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
import { DEAL_STAGES, type Contact, type Deal, type Machine, type TeamMember } from "@/lib/types";
import { cn } from "@/lib/utils";

const NONE = "NONE";

interface DealFormState {
  title: string;
  value: string;
  stage: string;
  probability: string;
  contactId: string;
  machineId: string;
  quantity: string;
  quoteNumber: string;
  assignedToId: string;
  expectedCloseDate: string;
  notes: string;
}

const EMPTY_FORM: DealFormState = {
  title: "",
  value: "",
  stage: "NEW_ENQUIRY",
  probability: "15",
  contactId: NONE,
  machineId: NONE,
  quantity: "1",
  quoteNumber: "",
  assignedToId: NONE,
  expectedCloseDate: "",
  notes: "",
};

function toDateInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/* ---------------- Summary ---------------- */

function SummaryCard({ label, value, sub, dot }: { label: string; value: string; sub: string; dot: string }) {
  return (
    <Card className="gap-1 p-4">
      <div className="flex items-center gap-2">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", dot)} aria-hidden />
        <span className="truncate text-xs font-medium text-muted-foreground">{label}</span>
      </div>
      <p className="text-lg font-semibold tracking-tight sm:text-xl">{value}</p>
      <p className="truncate text-xs text-muted-foreground">{sub}</p>
    </Card>
  );
}

/* ---------------- Deal card pieces ---------------- */

function DealCardBody({ deal, onOpenContact }: { deal: Deal; onOpenContact?: (contactId: string) => void }) {
  const contact = deal.contact;
  return (
    <>
      <p className="line-clamp-2 pr-6 text-sm font-medium leading-snug">{deal.title}</p>
      <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
        {formatMoney(deal.value, deal.currency || "INR")}
      </p>
      {contact ? (
        onOpenContact ? (
          <button
            type="button"
            className="w-fit truncate text-left text-xs text-muted-foreground underline-offset-2 hover:underline"
            onClick={(e) => {
              e.stopPropagation();
              onOpenContact(contact.id);
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {contact.name}
            {contact.company ? ` - ${contact.company}` : ""}
          </button>
        ) : (
          <span className="w-fit truncate text-xs text-muted-foreground">
            {contact.name}
            {contact.company ? ` - ${contact.company}` : ""}
          </span>
        )
      ) : (
        <span className="text-xs italic text-muted-foreground">No contact linked</span>
      )}
      {(deal.machine || (deal.quantity ?? 1) > 1 || deal.quoteNumber) && (
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
          {deal.machine && (
            <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5">
              <Package className="h-3 w-3" />
              <span className="max-w-[180px] truncate">{deal.machine.name}</span>
            </span>
          )}
          {(deal.quantity ?? 1) > 1 && <span>Qty {deal.quantity}</span>}
          {deal.quoteNumber && <span className="font-mono">#{deal.quoteNumber}</span>}
        </p>
      )}
      <div className="flex items-center gap-2 pt-1">
        <MemberAvatar name={deal.assignedTo?.name} color={deal.assignedTo?.color} size="xs" />
        <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-medium text-muted-foreground">
          {deal.probability}%
        </Badge>
        {deal.expectedCloseDate && (
          <span className="ml-auto text-[11px] text-muted-foreground">{formatDate(deal.expectedCloseDate)}</span>
        )}
      </div>
    </>
  );
}

function DealCard({
  deal,
  onEdit,
  onSetStage,
  onDelete,
  onOpenContact,
}: {
  deal: Deal;
  onEdit: (deal: Deal) => void;
  onSetStage: (deal: Deal, stage: string) => void;
  onDelete: (deal: Deal) => void;
  onOpenContact: (contactId: string) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: deal.id });
  const isOpen = deal.stage !== "WON" && deal.stage !== "LOST";

  return (
    <Card
      ref={setNodeRef}
      className={cn(
        "kanban-card relative cursor-grab gap-1.5 p-3 shadow-sm transition hover:shadow-md active:cursor-grabbing",
        isDragging && "opacity-50 ring-2 ring-primary",
        deal.stage === "WON" && "ring-1 ring-emerald-500/70",
        deal.stage === "LOST" && "opacity-70"
      )}
      {...listeners}
      {...attributes}
    >
      <div className="absolute right-0.5 top-0.5 z-10" onPointerDown={(e) => e.stopPropagation()}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 opacity-70 hover:opacity-100"
              aria-label={`Actions for deal ${deal.title}`}
            >
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onSelect={() => onEdit(deal)}>
              <Pencil /> Edit
            </DropdownMenuItem>
            {isOpen && (
              <DropdownMenuItem onSelect={() => onSetStage(deal, "WON")}>
                <Trophy /> Mark Won
              </DropdownMenuItem>
            )}
            {isOpen && (
              <DropdownMenuItem onSelect={() => onSetStage(deal, "LOST")}>
                <XCircle /> Mark Lost
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => onDelete(deal)}>
              <Trash2 /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <DealCardBody deal={deal} onOpenContact={onOpenContact} />
    </Card>
  );
}

/* ---------------- Column ---------------- */

function PipelineColumn({
  stage,
  deals,
  onEdit,
  onSetStage,
  onDelete,
  onOpenContact,
}: {
  stage: string;
  deals: Deal[];
  onEdit: (deal: Deal) => void;
  onSetStage: (deal: Deal, stage: string) => void;
  onDelete: (deal: Deal) => void;
  onOpenContact: (contactId: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const meta = STAGE_META[stage] ?? { label: stage, dot: "bg-slate-400", soft: "bg-muted" };
  const total = deals.reduce((sum, d) => sum + d.value, 0);

  return (
    <div className="flex w-[80vw] min-w-[260px] flex-1 flex-col sm:w-auto md:min-w-[280px]">
      <div className="mb-2 flex items-center gap-2 px-1">
        <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", meta.dot)} aria-hidden />
        <span className="text-sm font-semibold">{meta.label}</span>
        <Badge variant="secondary" className="h-5 px-1.5 text-[10px] tabular-nums">
          {deals.length}
        </Badge>
        <span className="ml-auto text-xs font-medium text-muted-foreground">{formatMoney(total)}</span>
      </div>
      <div
        ref={setNodeRef}
        className={cn(
          "min-h-[120px] max-h-[60vh] flex-1 space-y-2 overflow-y-auto rounded-xl p-2 scrollbar-slim",
          meta.soft,
          isOver && "ring-2 ring-primary/50"
        )}
      >
        {deals.map((deal) => (
          <DealCard
            key={deal.id}
            deal={deal}
            onEdit={onEdit}
            onSetStage={onSetStage}
            onDelete={onDelete}
            onOpenContact={onOpenContact}
          />
        ))}
        {deals.length === 0 && (
          <div className="flex h-full min-h-[110px] items-center justify-center rounded-lg border border-dashed border-muted-foreground/30 text-xs text-muted-foreground">
            + Drop deals here
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- Loading / error ---------------- */

function KanbanSkeleton() {
  return (
    <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-slim">
      {DEAL_STAGES.map((stage) => (
        <div key={stage} className="flex w-[80vw] min-w-[260px] flex-1 flex-col gap-2 sm:w-auto md:min-w-[280px]">
          <Skeleton className="h-7 w-44" />
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
      ))}
    </div>
  );
}

/* ---------------- View ---------------- */

export function PipelineView() {
  const { toast } = useToast();
  const currentUserId = useCrmStore((s) => s.currentUserId);
  const bumpDataVersion = useCrmStore((s) => s.bumpDataVersion);
  const openContact = useCrmStore((s) => s.openContact);
  const dataVersion = useCrmStore((s) => s.dataVersion);

  const [owner, setOwner] = useState("ALL");
  const [activeDeal, setActiveDeal] = useState<Deal | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Deal | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Deal | null>(null);
  const [form, setForm] = useState<DealFormState>(EMPTY_FORM);

  const teamApi = useApi<TeamMember[]>("/api/team", [dataVersion]);
  const contactsApi = useApi<Contact[]>("/api/contacts", [dataVersion]);
  const machinesApi = useApi<Machine[]>("/api/machines", [dataVersion]);
  const dealsUrl = owner === "ALL" ? "/api/deals" : `/api/deals?assignedTo=${encodeURIComponent(owner)}`;
  const dealsApi = useApi<Deal[]>(dealsUrl, [dataVersion]);
  const { data: dealsData, loading: dealsLoading, error: dealsError, refetch: refetchDeals, setData: setDeals } = dealsApi;
  const deals = dealsData ?? [];
  const team = teamApi.data ?? [];
  const contacts = contactsApi.data ?? [];
  const machines = machinesApi.data ?? [];

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    // Touch: 200ms press before drag starts so vertical column scroll and
    // horizontal board scroll keep working while dragging is still possible.
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } })
  );

  const stats = useMemo(() => {
    const open = deals.filter((d) => d.stage !== "WON" && d.stage !== "LOST");
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const wonThisMonth = deals.filter(
      (d) => d.stage === "WON" && new Date(d.closedAt ?? d.updatedAt).getTime() >= monthStart
    );
    return {
      openCount: open.length,
      openValue: open.reduce((sum, d) => sum + d.value, 0),
      weighted: open.reduce((sum, d) => sum + (d.value * d.probability) / 100, 0),
      wonCount: wonThisMonth.length,
      wonValue: wonThisMonth.reduce((sum, d) => sum + d.value, 0),
      total: deals.length,
      winRate: deals.length > 0 ? Math.round((deals.filter((d) => d.stage === "WON").length / deals.length) * 100) : 0,
    };
  }, [deals]);

  const byStage = useMemo(() => {
    const map: Record<string, Deal[]> = {};
    for (const stage of DEAL_STAGES) map[stage] = [];
    for (const deal of deals) {
      if (!map[deal.stage]) map[deal.stage] = [];
      map[deal.stage].push(deal);
    }
    return map;
  }, [deals]);

  /* ----- drag ----- */

  const moveDeal = useCallback(
    (dealId: string, stage: string) => {
      setDeals(
        (prev) =>
          prev?.map((d) =>
            d.id === dealId
              ? {
                  ...d,
                  stage,
                  probability: stage === "WON" ? 100 : stage === "LOST" ? 0 : d.probability,
                  closedAt: stage === "WON" || stage === "LOST" ? (d.closedAt ?? new Date().toISOString()) : null,
                }
              : d
          ) ?? null
      );
      apiFetch<Deal>(`/api/deals/${dealId}`, {
        method: "PATCH",
        body: JSON.stringify({ stage, userId: currentUserId }),
      })
        .then(() => {
          toast({ title: `Deal moved to ${STAGE_META[stage]?.label ?? stage}` });
          bumpDataVersion();
        })
        .catch((e: unknown) => {
          toast({ title: "Could not move deal", description: e instanceof Error ? e.message : "Unknown error" });
          void refetchDeals();
        });
    },
    [bumpDataVersion, currentUserId, refetchDeals, setDeals, toast]
  );

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDeal(deals.find((d) => d.id === String(event.active.id)) ?? null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDeal(null);
    const { active, over } = event;
    if (!over) return;
    const deal = deals.find((d) => d.id === String(active.id));
    if (!deal) return;
    const overId = String(over.id);
    let targetStage: string | null = null;
    if ((DEAL_STAGES as readonly string[]).includes(overId)) {
      targetStage = overId;
    } else {
      const overDeal = deals.find((d) => d.id === overId);
      if (overDeal) targetStage = overDeal.stage;
    }
    if (!targetStage || targetStage === deal.stage) return;
    moveDeal(deal.id, targetStage);
  };

  /* ----- dialog actions ----- */

  const openNew = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM, assignedToId: currentUserId ?? NONE });
    setDialogOpen(true);
  };

  const openEdit = (deal: Deal) => {
    setEditing(deal);
    setForm({
      title: deal.title,
      value: String(deal.value),
      stage: deal.stage,
      probability: String(deal.probability),
      contactId: deal.contactId ?? NONE,
      machineId: deal.machineId ?? NONE,
      quantity: String(deal.quantity ?? 1),
      quoteNumber: deal.quoteNumber ?? "",
      assignedToId: deal.assignedToId ?? NONE,
      expectedCloseDate: deal.expectedCloseDate ? toDateInput(deal.expectedCloseDate) : "",
      notes: deal.notes ?? "",
    });
    setDialogOpen(true);
  };

  const saveDeal = async () => {
    if (!form.title.trim()) {
      toast({ title: "Title is required" });
      return;
    }
    setSaving(true);
    const payload = {
      title: form.title.trim(),
      value: Number(form.value) || 0,
      stage: form.stage,
      probability: Math.max(0, Math.min(100, Number(form.probability) || 0)),
      contactId: form.contactId === NONE ? null : form.contactId,
      machineId: form.machineId === NONE ? null : form.machineId,
      quantity: Math.max(1, Number(form.quantity) || 1),
      quoteNumber: form.quoteNumber.trim() || null,
      assignedToId: form.assignedToId === NONE ? null : form.assignedToId,
      expectedCloseDate: form.expectedCloseDate || null,
      notes: form.notes || null,
      userId: currentUserId,
    };
    try {
      if (editing) {
        await apiFetch<Deal>(`/api/deals/${editing.id}`, { method: "PATCH", body: JSON.stringify(payload) });
        toast({ title: "Deal updated" });
      } else {
        await apiFetch<Deal>("/api/deals", { method: "POST", body: JSON.stringify(payload) });
        toast({ title: "Deal created" });
      }
      setDialogOpen(false);
      setEditing(null);
      bumpDataVersion();
    } catch (e) {
      toast({ title: "Failed to save deal", description: e instanceof Error ? e.message : "Unknown error" });
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    setDeleteTarget(null);
    try {
      await apiFetch<{ ok: boolean }>(`/api/deals/${id}`, { method: "DELETE" });
      toast({ title: "Deal deleted" });
      bumpDataVersion();
    } catch (e) {
      toast({ title: "Delete failed", description: e instanceof Error ? e.message : "Unknown error" });
    }
  };

  /* ----- render ----- */

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pipeline"
        description="Drag deals across stages to update your funnel"
        actions={
          <>
            <Select value={owner} onValueChange={setOwner}>
              <SelectTrigger className="h-9 w-[150px] sm:w-[180px]" aria-label="Filter deals by owner">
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
            <Button onClick={openNew} className="h-9">
              <Plus /> New Deal
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <SummaryCard
          label="Open pipeline"
          value={formatMoney(stats.openValue)}
          sub={`${stats.openCount} open deals`}
          dot="bg-emerald-500"
        />
        <SummaryCard
          label="Weighted forecast"
          value={formatMoney(stats.weighted)}
          sub="value x probability"
          dot="bg-teal-500"
        />
        <SummaryCard
          label="Won this month"
          value={formatMoney(stats.wonValue)}
          sub={`${stats.wonCount} deals closed`}
          dot="bg-violet-500"
        />
        <SummaryCard label="Total deals" value={String(stats.total)} sub={`${stats.winRate}% win rate`} dot="bg-amber-500" />
      </div>

      {dealsError && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
          <span>{dealsError}</span>
          <Button size="sm" variant="outline" onClick={() => void refetchDeals()} className="ml-auto">
            <RefreshCw /> Retry
          </Button>
        </div>
      )}

      {dealsLoading && deals.length === 0 ? (
        <KanbanSkeleton />
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={() => setActiveDeal(null)}
        >
          <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-slim">
            {DEAL_STAGES.map((stage) => (
              <PipelineColumn
                key={stage}
                stage={stage}
                deals={byStage[stage] ?? []}
                onEdit={openEdit}
                onSetStage={(deal, target) => moveDeal(deal.id, target)}
                onDelete={setDeleteTarget}
                onOpenContact={openContact}
              />
            ))}
          </div>
          <DragOverlay>
            {activeDeal ? (
              <div className="w-[280px]">
                <Card className="gap-1.5 p-3 shadow-lg ring-2 ring-primary">
                  <DealCardBody deal={activeDeal} />
                </Card>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      {/* Add / Edit dialog */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditing(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit deal" : "New deal"}</DialogTitle>
            <DialogDescription>
              {editing ? "Update the deal details below." : "Add a new opportunity to your pipeline."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-4">
            <div className="grid grid-cols-1 gap-2">
              <Label htmlFor="deal-title">Title *</Label>
              <Input
                id="deal-title"
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="e.g. Annual CRM subscription"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid grid-cols-1 gap-2">
                <Label htmlFor="deal-value">Value (INR)</Label>
                <Input
                  id="deal-value"
                  type="number"
                  min={0}
                  value={form.value}
                  onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))}
                  placeholder="250000"
                />
              </div>
              <div className="grid grid-cols-1 gap-2">
                <Label htmlFor="deal-probability">Probability (%)</Label>
                <Input
                  id="deal-probability"
                  type="number"
                  min={0}
                  max={100}
                  value={form.probability}
                  onChange={(e) => setForm((f) => ({ ...f, probability: e.target.value }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="grid grid-cols-1 gap-2">
                <Label htmlFor="deal-stage">Stage</Label>
                <Select value={form.stage} onValueChange={(v) => setForm((f) => ({ ...f, stage: v }))}>
                  <SelectTrigger id="deal-stage" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DEAL_STAGES.map((stage) => (
                      <SelectItem key={stage} value={stage}>
                        {STAGE_META[stage]?.label ?? stage}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-1 gap-2">
                <Label htmlFor="deal-close">Expected close date</Label>
                <Input
                  id="deal-close"
                  type="date"
                  value={form.expectedCloseDate}
                  onChange={(e) => setForm((f) => ({ ...f, expectedCloseDate: e.target.value }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="grid grid-cols-1 gap-2">
                <Label htmlFor="deal-contact">Contact</Label>
                <Select value={form.contactId} onValueChange={(v) => setForm((f) => ({ ...f, contactId: v }))}>
                  <SelectTrigger id="deal-contact" className="w-full">
                    <SelectValue placeholder="No contact" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>No contact</SelectItem>
                    {contacts.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                        {c.company ? ` - ${c.company}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-1 gap-2">
                <Label htmlFor="deal-owner">Owner</Label>
                <Select value={form.assignedToId} onValueChange={(v) => setForm((f) => ({ ...f, assignedToId: v }))}>
                  <SelectTrigger id="deal-owner" className="w-full">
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
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="grid grid-cols-1 gap-2 sm:col-span-2">
                <Label htmlFor="deal-machine">Machine</Label>
                <Select value={form.machineId} onValueChange={(v) => setForm((f) => ({ ...f, machineId: v }))}>
                  <SelectTrigger id="deal-machine" className="w-full">
                    <SelectValue placeholder="No machine linked" />
                  </SelectTrigger>
                  <SelectContent className="max-h-72 scrollbar-slim">
                    <SelectItem value={NONE}>No machine linked</SelectItem>
                    {machines.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {form.machineId !== NONE && (() => {
                  const sel = machines.find((m) => m.id === form.machineId);
                  return sel?.basePrice ? (
                    <p className="text-xs text-muted-foreground">
                      Indicative price: {formatMoney(sel.basePrice)} x {Math.max(1, Number(form.quantity) || 1)} ={" "}
                      <button type="button" className="font-medium text-primary underline underline-offset-2" onClick={() => setForm((f) => ({ ...f, value: String(sel.basePrice! * (Math.max(1, Number(f.quantity) || 1))) }))}>
                        use as value
                      </button>
                    </p>
                  ) : null;
                })()}
              </div>
              <div className="grid grid-cols-1 gap-2">
                <Label htmlFor="deal-qty">Quantity</Label>
                <Input
                  id="deal-qty"
                  type="number"
                  min={1}
                  value={form.quantity}
                  onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
                  placeholder="1"
                />
              </div>
              <div className="grid grid-cols-1 gap-2">
                <Label htmlFor="deal-quote">Quote no.</Label>
                <Input
                  id="deal-quote"
                  value={form.quoteNumber}
                  onChange={(e) => setForm((f) => ({ ...f, quoteNumber: e.target.value }))}
                  placeholder="AI-Q-0012"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2">
              <Label htmlFor="deal-notes">Notes</Label>
              <Textarea
                id="deal-notes"
                rows={3}
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="Pain points, pricing discussion, next steps..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void saveDeal()} disabled={saving}>
              {saving ? "Saving..." : editing ? "Save changes" : "Create deal"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete deal?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove &ldquo;{deleteTarget?.title}&rdquo; from the pipeline. This action cannot be
              undone.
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
