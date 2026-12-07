"use client";

import { useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { apiFetch, useApi, formatMoney, formatDate, formatDateTime, timeAgo, dueLabel } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
import type { Contact } from "@/lib/types";
import { isMuted } from "@/lib/lead-temp";
import { ContactAvatar, StatusBadge, SourceBadge, Stars, ScoreBar, FollowUpTypeIcon, STAGE_META, MemberAvatar, CATEGORY_FILTERS, CATEGORY_META } from "@/components/crm/shared";
import { NO_CATEGORY, leadCategory, type CategoryFilter } from "@/lib/lead-category";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  Mail,
  MessageCircle,
  Phone,
  Globe,
  MapPin,
  StickyNote,
  CalendarDays,
  GitBranch,
  RefreshCw,
  Sparkles,
  Send,
  CheckCircle2,
  Circle,
  Building2,
  Briefcase,
  Package,
  CalendarClock,
} from "lucide-react";

const ACTIVITY_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  NOTE: StickyNote,
  CALL: Phone,
  EMAIL: Mail,
  WHATSAPP: MessageCircle,
  MEETING: CalendarDays,
  STAGE_CHANGE: GitBranch,
  STATUS_CHANGE: RefreshCw,
  CREATED: Sparkles,
};

export function ContactDetailDrawer() {
  const focusContactId = useCrmStore((s) => s.focusContactId);
  const closeContact = useCrmStore((s) => s.closeContact);
  const openComposeEmail = useCrmStore((s) => s.openComposeEmail);
  const openWhatsApp = useCrmStore((s) => s.openWhatsApp);
  const openFollowUpFor = useCrmStore((s) => s.openFollowUpFor);
  // refresh when something else changed this lead (e.g. a follow-up was scheduled)
  const dataVersion = useCrmStore((s) => s.dataVersion);
  const bumpDataVersion = useCrmStore((s) => s.bumpDataVersion);
  const currentUserId = useCrmStore((s) => s.currentUserId);
  const { toast } = useToast();
  const [note, setNote] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [savingType, setSavingType] = useState(false);

  const url = focusContactId ? `/api/contacts/${focusContactId}` : null;
  const { data: contact, refetch, setData } = useApi<Contact & {
    deals: { id: string; title: string; value: number; stage: string; probability: number; assignedTo?: { name: string; color: string } | null; expectedCloseDate?: string | null }[];
    followUps: { id: string; title: string; type: string; dueDate: string; status: string; priority: string }[];
    activities: { id: string; type: string; content: string; createdAt: string; user?: { name: string; color: string } | null }[];
    emailLogs: unknown[];
    whatsappLogs: unknown[];
  } | null>(url, [focusContactId, dataVersion]);

  if (!focusContactId) return null;

  const addNote = async () => {
    if (!note.trim() || !contact) return;
    setSavingNote(true);
    try {
      await apiFetch("/api/activities", {
        method: "POST",
        body: JSON.stringify({ type: "NOTE", content: note.trim(), contactId: contact.id, userId: currentUserId }),
      });
      setNote("");
      toast({ title: "Note added" });
      refetch();
      bumpDataVersion();
    } catch {
      toast({ title: "Could not add note", variant: "destructive" });
    } finally {
      setSavingNote(false);
    }
  };

  // Lead type (lib/lead-category): "Lost" = Not interested; another type on a Lost lead re-approaches it
  const setType = async (value: CategoryFilter) => {
    if (!contact || value === (leadCategory(contact) ?? NO_CATEGORY)) return;
    setSavingType(true);
    try {
      await apiFetch(`/api/contacts/${contact.id}`, {
        method: "PATCH",
        body: JSON.stringify({ category: value, userId: currentUserId }),
      });
      toast({
        title: `Lead type: ${CATEGORY_META[value].label}`,
        description:
          value === "LOST"
            ? "Marked Not interested - WhatsApp / email blocked."
            : contact.status === "LOST"
              ? "Back in the pipeline - messaging re-enabled."
              : undefined,
      });
      refetch();
      bumpDataVersion();
    } catch (e) {
      toast({ title: "Could not set the lead type", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
    } finally {
      setSavingType(false);
    }
  };

  const logCall = async () => {
    if (!contact) return;
    try {
      await apiFetch("/api/activities", {
        method: "POST",
        body: JSON.stringify({ type: "CALL", content: `Logged a call with ${contact.name}`, contactId: contact.id, userId: currentUserId }),
      });
      toast({ title: "Call logged" });
      refetch();
      bumpDataVersion();
    } catch {
      toast({ title: "Could not log call", variant: "destructive" });
    }
  };

  const toggleFollowUp = async (fu: { id: string; status: string; title: string }) => {
    try {
      const next = fu.status === "COMPLETED" ? "PENDING" : "COMPLETED";
      const updated = await apiFetch<{ id: string; status: string }>(`/api/followups/${fu.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: next, userId: currentUserId }),
      });
      if (contact) {
        const updatedList = contact.followUps.map((f) => (f.id === fu.id ? { ...f, status: updated.status } : f));
        setData({ ...contact, followUps: updatedList });
      }
      bumpDataVersion();
    } catch {
      toast({ title: "Update failed", variant: "destructive" });
    }
  };

  return (
    <Sheet open={!!focusContactId} onOpenChange={(open) => !open && closeContact()}>
      <SheetContent side="right" className="w-full overflow-y-auto scrollbar-slim sm:max-w-md p-0 flex flex-col">
        {contact ? (
          <>
            <SheetHeader className="p-5 pb-3 space-y-3 text-left">
              <div className="flex items-start gap-3">
                <ContactAvatar name={contact.name} className="h-12 w-12 text-base" />
                <div className="min-w-0 flex-1">
                  <SheetTitle className="text-lg leading-tight">{contact.name}</SheetTitle>
                  <SheetDescription className="flex items-center gap-1 text-xs">
                    <Building2 className="h-3 w-3" />
                    {contact.company || "No company"} {contact.position ? `- ${contact.position}` : ""}
                  </SheetDescription>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <StatusBadge status={contact.status} />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground">Lead type</span>
                <Select value={leadCategory(contact) ?? NO_CATEGORY} onValueChange={(v) => void setType(v as CategoryFilter)} disabled={savingType}>
                  <SelectTrigger className="h-8 w-52" aria-label="Lead type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORY_FILTERS.map((t) => (
                      <SelectItem key={t} value={t}>
                        <span className={`mr-1 inline-block h-2 w-2 rounded-full ${CATEGORY_META[t].dot}`} aria-hidden />
                        {CATEGORY_META[t].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {isMuted(contact) && (
                <p role="alert" className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-medium text-white dark:bg-rose-500">
                  Not interested - WhatsApp is blocked for this lead. Messaging them will not help.
                </p>
              )}
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="outline" className="h-8 gap-1.5" disabled={!contact.email}
                  onClick={() => openComposeEmail({ contactId: contact.id, name: contact.name, email: contact.email })}>
                  <Mail className="h-3.5 w-3.5" /> Email
                </Button>
                <Button size="sm" variant="outline" className="h-8 gap-1.5 text-emerald-600 dark:text-emerald-400" disabled={!contact.phone || isMuted(contact)}
                  title={isMuted(contact) ? "Not interested - WhatsApp blocked" : undefined}
                  onClick={() => openWhatsApp({ contactId: contact.id, name: contact.name, phone: contact.phone })}>
                  <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                </Button>
                <Button size="sm" variant="outline" className="h-8 gap-1.5" disabled={!contact.phone}
                  onClick={logCall}>
                  <Phone className="h-3.5 w-3.5" /> Log call
                </Button>
                {contact.phone && (
                  <Button size="sm" variant="ghost" className="h-8 gap-1.5" asChild>
                    <a href={`tel:${contact.phone.replace(/\s/g, "")}`} aria-label={`Call ${contact.name}`}>
                      <Phone className="h-3.5 w-3.5" /> Call
                    </a>
                  </Button>
                )}
              </div>
            </SheetHeader>

            <div className="flex-1 space-y-5 px-5 pb-8">
              {/* About */}
              <section className="space-y-2 text-sm">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Details</h3>
                {contact.email && (
                  <p className="flex items-center gap-2 text-muted-foreground"><Mail className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{contact.email}</span></p>
                )}
                {contact.phone && (
                  <p className="flex items-center gap-2 text-muted-foreground"><Phone className="h-3.5 w-3.5 shrink-0" /> {contact.phone}</p>
                )}
                {contact.city && (
                  <p className="flex items-center gap-2 text-muted-foreground"><MapPin className="h-3.5 w-3.5 shrink-0" /> {contact.city}{contact.address ? ` - ${contact.address}` : ""}</p>
                )}
                {contact.website && (
                  <p className="flex items-center gap-2 text-muted-foreground"><Globe className="h-3.5 w-3.5 shrink-0" /> {contact.website}</p>
                )}
                {contact.position && (
                  <p className="flex items-center gap-2 text-muted-foreground"><Briefcase className="h-3.5 w-3.5 shrink-0" /> {contact.position}</p>
                )}
                {contact.machineInterest && (
                  <p className="flex items-center gap-2 font-medium text-amber-600 dark:text-amber-400">
                    <Package className="h-3.5 w-3.5 shrink-0" /> <span className="min-w-0">{contact.machineInterest}</span>
                  </p>
                )}
                <div className="flex items-center gap-3 pt-1">
                  <SourceBadge source={contact.source} />
                  <Stars value={contact.rating} />
                  <ScoreBar score={contact.score} />
                </div>
                {contact.assignedTo && (
                  <p className="flex items-center gap-2 text-muted-foreground pt-1">
                    <MemberAvatar name={contact.assignedTo.name} color={contact.assignedTo.color} size="xs" /> Owner: {contact.assignedTo.name}
                  </p>
                )}
                {contact.tags && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {contact.tags.split(",").filter(Boolean).map((t) => (
                      <Badge key={t} variant="secondary" className="text-[10px]">#{t.trim()}</Badge>
                    ))}
                  </div>
                )}
                {contact.notes && (
                  <p className="rounded-lg bg-muted p-2.5 text-xs text-muted-foreground">{contact.notes}</p>
                )}
              </section>

              {/* Deals */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Deals ({contact.deals.length})</h3>
                {contact.deals.length === 0 && <p className="text-xs text-muted-foreground">No deals yet</p>}
                {contact.deals.map((d) => {
                  const meta = STAGE_META[d.stage];
                  return (
                    <div key={d.id} className="flex items-center justify-between gap-2 rounded-lg border p-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{d.title}</p>
                        <p className="text-xs text-muted-foreground">{meta?.label} - {formatDate(d.expectedCloseDate)}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">{formatMoney(d.value)}</p>
                        <Badge variant="outline" className="text-[10px] gap-1"><span className={`h-1.5 w-1.5 rounded-full ${meta?.dot}`} />{d.probability}%</Badge>
                      </div>
                    </div>
                  );
                })}
              </section>

              {/* Follow-ups */}
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Follow-ups ({contact.followUps.filter((f) => f.status === "PENDING").length} open)</h3>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1.5"
                    disabled={isMuted(contact)}
                    title={isMuted(contact) ? "Not interested - no follow-ups" : undefined}
                    onClick={() =>
                      openFollowUpFor([{ id: contact.id, name: contact.name, status: contact.status, doNotContact: contact.doNotContact }])
                    }
                  >
                    <CalendarClock className="h-3.5 w-3.5" /> Schedule
                  </Button>
                </div>
                {contact.followUps.length === 0 && <p className="text-xs text-muted-foreground">Nothing scheduled</p>}
                <div className="max-h-48 space-y-1.5 overflow-y-auto scrollbar-slim pr-1">
                  {contact.followUps.slice(0, 12).map((f) => {
                    const due = dueLabel(f.dueDate);
                    const done = f.status === "COMPLETED";
                    return (
                      <div key={f.id} className="flex items-center gap-2 rounded-lg border p-2">
                        <button
                          aria-label={done ? "Reopen follow-up" : "Complete follow-up"}
                          onClick={() => toggleFollowUp(f)}
                          className="-m-1.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-muted"
                        >
                          {done ? <CheckCircle2 className="h-5 w-5 text-emerald-500" /> : <Circle className="h-5 w-5 text-muted-foreground hover:text-emerald-500" />}
                        </button>
                        <FollowUpTypeIcon type={f.type} className="h-6 w-6" />
                        <div className="min-w-0 flex-1">
                          <p className={`truncate text-xs font-medium ${done ? "line-through text-muted-foreground" : ""}`}>{f.title}</p>
                          <p className={`text-[11px] ${due.tone === "overdue" ? "text-rose-500" : due.tone === "today" ? "text-amber-500" : "text-muted-foreground"}`}>{due.text}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Add note */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Add note / log activity</h3>
                <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Discussed pricing, wants demo next week..." className="min-h-[70px]" />
                <Button size="sm" onClick={addNote} disabled={!note.trim() || savingNote} className="gap-1.5">
                  <Send className="h-3.5 w-3.5" /> {savingNote ? "Saving..." : "Save note"}
                </Button>
              </section>

              {/* Timeline */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Timeline</h3>
                {contact.activities.length === 0 && <p className="text-xs text-muted-foreground">No activity yet</p>}
                <div className="relative space-y-3 pl-1">
                  {contact.activities.slice(0, 20).map((a) => {
                    const Icon = ACTIVITY_ICONS[a.type] || StickyNote;
                    return (
                      <div key={a.id} className="flex gap-2.5">
                        <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted">
                          <Icon className="h-3 w-3 text-muted-foreground" />
                        </div>
                        <div className="min-w-0 flex-1 border-b border-border/60 pb-2.5">
                          <p className="text-xs leading-snug">{a.content}</p>
                          <p className="mt-0.5 text-[10px] text-muted-foreground">{a.user?.name ? `${a.user.name} - ` : ""}{formatDateTime(a.createdAt)} ({timeAgo(a.createdAt)})</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
              <Separator />
              <p className="text-center text-[10px] text-muted-foreground">Created {formatDate(contact.createdAt)}</p>
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center p-8">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-label="Loading contact" />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
