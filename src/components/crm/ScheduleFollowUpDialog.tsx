"use client";

import { useMemo, useState } from "react";
import { CalendarClock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FOLLOWUP_TYPE_META } from "@/components/crm/shared";
import { useToast } from "@/hooks/use-toast";
import { apiFetch } from "@/lib/crm-client";
import { isMuted } from "@/lib/lead-temp";
import { useCrmStore, type FollowUpLead } from "@/lib/store";
import { cn } from "@/lib/utils";

/**
 * Quick "Schedule follow-up" for one or many leads, opened from the Leads
 * page (row menu or bulk selection) and the lead drawer via
 * useCrmStore().openFollowUpFor(leads). Mounted once in app/page.tsx.
 */

const TYPES = ["CALL", "WHATSAPP", "MEETING", "SITE_VISIT", "EMAIL", "TASK"] as const;
type FuType = (typeof TYPES)[number];

const TITLE_VERB: Record<FuType, string> = {
  CALL: "Call",
  WHATSAPP: "WhatsApp",
  MEETING: "Meeting with",
  SITE_VISIT: "Site visit -",
  EMAIL: "Email",
  TASK: "Follow up with",
};

const pad = (n: number) => String(n).padStart(2, "0");
/** Date -> value for <input type="datetime-local"> (browser's local time). */
function toLocalInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function quickTimes(now: Date): { label: string; at: Date }[] {
  const at = (addDays: number, hour: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + addDays);
    d.setHours(hour, 0, 0, 0);
    return d;
  };
  const inOneHour = new Date(now.getTime() + 3_600_000);
  inOneHour.setMinutes(Math.ceil(inOneHour.getMinutes() / 5) * 5, 0, 0);
  const daysToMonday = (8 - now.getDay()) % 7 || 7;
  return [
    { label: "In 1 hour", at: inOneHour },
    ...(now.getHours() < 17 ? [{ label: "Today 6 PM", at: at(0, 18) }] : []),
    { label: "Tomorrow 10 AM", at: at(1, 10) },
    { label: "In 3 days", at: at(3, 10) },
    { label: "Next Monday", at: at(daysToMonday, 10) },
  ];
}

export function ScheduleFollowUpDialog() {
  const leads = useCrmStore((s) => s.followUpLeads);
  const close = useCrmStore((s) => s.closeFollowUp);
  const open = Boolean(leads && leads.length > 0);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        {leads && leads.length > 0 ? <ScheduleForm key={leads.map((l) => l.id).join(",")} leads={leads} onClose={close} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function ScheduleForm({ leads, onClose }: { leads: FollowUpLead[]; onClose: () => void }) {
  const { toast } = useToast();
  const bumpDataVersion = useCrmStore((s) => s.bumpDataVersion);
  const single = leads.length === 1 ? leads[0] : null;
  const muted = leads.filter((l) => l.status && isMuted({ status: l.status, doNotContact: l.doNotContact })).length;

  const [now] = useState(() => new Date());
  const presets = useMemo(() => quickTimes(now), [now]);
  const [type, setType] = useState<FuType>("CALL");
  const [due, setDue] = useState(() => toLocalInput(presets.find((p) => p.label === "Tomorrow 10 AM")?.at ?? now));
  const [priority, setPriority] = useState("MEDIUM");
  const [note, setNote] = useState("");
  const [titleEdited, setTitleEdited] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const autoTitle = `${TITLE_VERB[type]} ${single ? single.name || "lead" : "{name}"}`;
  const title = titleEdited ?? autoTitle;

  const save = async () => {
    const dueDate = new Date(due);
    if (!due || Number.isNaN(dueDate.getTime())) {
      toast({ title: "Pick a date and time" });
      return;
    }
    if (!title.trim()) {
      toast({ title: "Title is required" });
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{
        created: number;
        skipped: { notInterested: number; notYours: number; notFound: number };
      }>("/api/followups/bulk", {
        method: "POST",
        body: JSON.stringify({
          contactIds: leads.map((l) => l.id),
          title: title.trim(),
          type,
          dueDate: dueDate.toISOString(),
          priority,
          description: note.trim() || null,
        }),
      });
      const skippedParts = [
        res.skipped.notInterested ? `${res.skipped.notInterested} not interested` : "",
        res.skipped.notYours ? `${res.skipped.notYours} not your lead${res.skipped.notYours === 1 ? "" : "s"}` : "",
        res.skipped.notFound ? `${res.skipped.notFound} not found` : "",
      ].filter(Boolean);
      if (res.created === 0) {
        toast({
          title: "No follow-up created",
          description: skippedParts.length ? `Skipped: ${skippedParts.join(", ")}.` : undefined,
          variant: "destructive",
        });
        return;
      }
      toast({
        title: res.created === 1 ? "Follow-up scheduled" : `${res.created} follow-ups scheduled`,
        description: [
          `Due ${dueDate.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}. See it in Follow-ups.`,
          skippedParts.length ? `Skipped: ${skippedParts.join(", ")}.` : "",
        ]
          .filter(Boolean)
          .join(" "),
      });
      bumpDataVersion();
      onClose();
    } catch (e) {
      toast({ title: "Could not schedule", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <CalendarClock className="h-5 w-5 text-primary" aria-hidden />
          Schedule follow-up
        </DialogTitle>
        <DialogDescription>
          {single
            ? `Reminder for ${single.name || "this lead"}. It shows up in Follow-ups and you get a reminder when it is due.`
            : `One reminder for each of the ${leads.length} selected leads. It goes to each lead's owner.`}
        </DialogDescription>
      </DialogHeader>

      <div className="grid grid-cols-1 gap-4">
        {muted > 0 && (
          <p className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
            {single
              ? "This lead is marked Not interested, so no follow-up will be created."
              : `${muted} of these lead${muted === 1 ? " is" : "s are"} marked Not interested and will be skipped.`}
          </p>
        )}

        <fieldset className="grid grid-cols-1 gap-2">
          <legend className="mb-2 text-sm font-medium">Type</legend>
          <div className="flex flex-wrap gap-1.5">
            {TYPES.map((t) => {
              const meta = FOLLOWUP_TYPE_META[t];
              const Icon = meta.icon;
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={type === t}
                  onClick={() => setType(t)}
                  className={cn(
                    "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
                    type === t ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden />
                  {meta.label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="grid grid-cols-1 gap-2">
          <legend className="mb-2 text-sm font-medium">When</legend>
          <div className="flex flex-wrap gap-1.5">
            {presets.map((p) => {
              const value = toLocalInput(p.at);
              return (
                <button
                  key={p.label}
                  type="button"
                  aria-pressed={due === value}
                  onClick={() => setDue(value)}
                  className={cn(
                    "h-8 rounded-full border px-3 text-xs font-medium transition-colors",
                    due === value ? "border-primary bg-primary/10 text-primary" : "bg-background hover:bg-muted"
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <Input
            type="datetime-local"
            value={due}
            onChange={(e) => setDue(e.target.value)}
            aria-label="Follow-up date and time"
          />
        </fieldset>

        <div className="grid grid-cols-1 gap-2">
          <Label htmlFor="qfu-title">Title</Label>
          <Input id="qfu-title" value={title} onChange={(e) => setTitleEdited(e.target.value)} maxLength={180} />
          {!single && (
            <p className="text-[11px] text-muted-foreground">
              <code>{"{name}"}</code> becomes each lead&apos;s name.
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2">
          <Label htmlFor="qfu-priority">Priority</Label>
          <Select value={priority} onValueChange={setPriority}>
            <SelectTrigger id="qfu-priority" className="w-full sm:w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="HIGH">High</SelectItem>
              <SelectItem value="MEDIUM">Medium</SelectItem>
              <SelectItem value="LOW">Low</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-1 gap-2">
          <Label htmlFor="qfu-note">Note (optional)</Label>
          <Textarea
            id="qfu-note"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Asked for a quotation, call back after 5 PM"
          />
        </div>
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button onClick={() => void save()} disabled={saving || (single !== null && muted > 0)}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />}
          {leads.length > 1 ? `Schedule for ${leads.length} leads` : "Schedule"}
        </Button>
      </DialogFooter>
    </>
  );
}
