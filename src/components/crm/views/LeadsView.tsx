"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  Plus,
  Upload,
  MoreHorizontal,
  Mail,
  MessageCircle,
  Package,
  Phone,
  Pencil,
  Trash2,
  Star,
  Users,
  FilterX,
  UserPlus,
  ThumbsDown,
  BellOff,
  RefreshCw,
  Loader2,
  Share2,
  Radar,
  Megaphone,
  CalendarClock,
  Tags,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiFetch, timeAgo, useApi } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
import { useToast } from "@/hooks/use-toast";
import {
  ContactAvatar,
  EmptyState,
  MemberAvatar,
  PageHeader,
  ScoreBar,
  SourceBadge,
  Stars,
  StatusBadge,
  TEMP_META,
  CATEGORY_FILTERS,
  CATEGORY_META,
  CategoryBadge,
  LeadTypeChips,
} from "@/components/crm/shared";
import { leadTemp } from "@/lib/lead-temp";
import { LEAD_CATEGORIES, NO_CATEGORY, isStoredCategory, leadCategory, type CategoryFilter } from "@/lib/lead-category";
import { CONTACT_STATUSES, LEAD_SOURCES, SOURCE_LABELS, type Contact, type Settings, type TeamMember } from "@/lib/types";
import { cn } from "@/lib/utils";
import { LeadScraperDialog } from "./LeadScraperDialog";
import { ImportDialog } from "./ImportDialog";

/* ---------- shared bits ---------- */

const BULK_STATUSES = ["NEW", "CONTACTED", "QUALIFIED", "CUSTOMER"] as const;

/** What a lead shows as its type: Lost / stored type / Not set. */
const typeOf = (c: Contact): CategoryFilter => leadCategory(c) ?? NO_CATEGORY;

/** Row / card colour: the lead type's stripe; blocked leads keep the red row. */
function rowTint(c: Contact) {
  const dead = leadTemp(c) === "DEAD";
  const meta = CATEGORY_META[typeOf(c)];
  return {
    row: dead ? TEMP_META.DEAD.row : "",
    stripe: dead ? TEMP_META.DEAD.stripe : meta.stripe,
    card: dead ? TEMP_META.DEAD.card : meta.card,
  };
}

function Panel({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("rounded-xl border bg-card text-card-foreground shadow-sm p-4 sm:p-6", className)}
      {...props}
    >
      {children}
    </div>
  );
}

interface LeadFormState {
  name: string;
  email: string;
  phone: string;
  company: string;
  position: string;
  city: string;
  website: string;
  status: string;
  source: string;
  rating: number;
  score: number;
  owner: string;
  tags: string;
  machineInterest: string;
  notes: string;
  /** lead type (lib/lead-category); NONE = not set (new leads: guessed from source/tags) */
  category: string;
}

const EMPTY_FORM: LeadFormState = {
  name: "",
  email: "",
  phone: "",
  company: "",
  position: "",
  city: "",
  website: "",
  status: "NEW",
  source: "MANUAL",
  rating: 3,
  score: 50,
  owner: "",
  tags: "",
  machineInterest: "",
  notes: "",
  category: NO_CATEGORY,
};

function LeadFormDialog({
  open,
  onOpenChange,
  contact,
  team,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact: Contact | null;
  team: TeamMember[];
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const currentUserId = useCrmStore((s) => s.currentUserId);
  const isAdmin = useCrmStore((s) => s.isAdmin);
  const [form, setForm] = useState<LeadFormState>(EMPTY_FORM);
  // the type the lead had when the form opened - only a changed type is sent
  const initialCategory = useRef<string>(NO_CATEGORY);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      setFormError(null);
      if (contact) {
        setForm({
          name: contact.name,
          email: contact.email ?? "",
          phone: contact.phone ?? "",
          company: contact.company ?? "",
          position: contact.position ?? "",
          city: contact.city ?? "",
          website: contact.website ?? "",
          status: contact.status || "NEW",
          source: contact.source || "MANUAL",
          rating: contact.rating ?? 3,
          score: contact.score ?? 50,
          owner: contact.assignedToId ?? "",
          tags: contact.tags ?? "",
          machineInterest: contact.machineInterest ?? "",
          notes: contact.notes ?? "",
          category: isStoredCategory(contact.category) ? contact.category : NO_CATEGORY,
        });
        initialCategory.current = isStoredCategory(contact.category) ? contact.category : NO_CATEGORY;
      } else {
        setForm(EMPTY_FORM);
        initialCategory.current = NO_CATEGORY;
      }
    }, 0);
    return () => clearTimeout(t);
  }, [contact, open]);

  function update<K extends keyof LeadFormState>(key: K, value: LeadFormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setFormError("Name is required.");
      return;
    }
    setSaving(true);
    setFormError(null);
    const payload = {
      name: form.name.trim(),
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      company: form.company.trim() || null,
      position: form.position.trim() || null,
      city: form.city.trim() || null,
      website: form.website.trim() || null,
      status: form.status,
      source: form.source,
      rating: Math.min(5, Math.max(1, Number(form.rating) || 3)),
      score: Math.min(100, Math.max(0, Number(form.score) || 0)),
      tags: form.tags.trim(),
      machineInterest: form.machineInterest.trim() || null,
      notes: form.notes.trim() || null,
      // lead type: only when picked/changed here (new leads without one get a guess)
      ...(form.category !== initialCategory.current ? { category: form.category } : {}),
      // only an admin (re)assigns; the API keeps non-admin leads with their creator
      ...(isAdmin ? { assignedToId: form.owner || null } : {}),
      userId: currentUserId,
    };
    try {
      if (contact) {
        await apiFetch(`/api/contacts/${contact.id}`, { method: "PATCH", body: JSON.stringify(payload) });
        toast({ title: "Lead updated", description: `${payload.name} was saved.` });
      } else {
        await apiFetch("/api/contacts", { method: "POST", body: JSON.stringify(payload) });
        toast({ title: "Lead added", description: `${payload.name} is now in your pipeline.` });
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const inputCls = "w-full";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] gap-0 overflow-y-auto scrollbar-slim sm:max-w-2xl">
        <DialogHeader className="pb-2">
          <DialogTitle>{contact ? "Edit lead" : "Add lead"}</DialogTitle>
          <DialogDescription>
            {contact
              ? `Update details for ${contact.name}.`
              : "Capture a new lead and assign it to a teammate."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 py-2 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="lead-name">
              Name <span className="text-rose-500">*</span>
            </Label>
            <Input
              id="lead-name"
              value={form.name}
              onChange={(e) => update("name", e.target.value)}
              placeholder="Priya Sharma"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-email">Email</Label>
            <Input
              id="lead-email"
              type="email"
              value={form.email}
              onChange={(e) => update("email", e.target.value)}
              placeholder="priya@acme.in"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-phone">Phone</Label>
            <Input
              id="lead-phone"
              type="tel"
              value={form.phone}
              onChange={(e) => update("phone", e.target.value)}
              placeholder="+91 98765 43210"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-company">Company</Label>
            <Input
              id="lead-company"
              value={form.company}
              onChange={(e) => update("company", e.target.value)}
              placeholder="Acme Retail"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-position">Position</Label>
            <Input
              id="lead-position"
              value={form.position}
              onChange={(e) => update("position", e.target.value)}
              placeholder="Owner"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-city">City</Label>
            <Input
              id="lead-city"
              value={form.city}
              onChange={(e) => update("city", e.target.value)}
              placeholder="Mumbai"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-website">Website</Label>
            <Input
              id="lead-website"
              value={form.website}
              onChange={(e) => update("website", e.target.value)}
              placeholder="acme.in"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-machine">Machine of interest</Label>
            <Input
              id="lead-machine"
              value={form.machineInterest}
              onChange={(e) => update("machineInterest", e.target.value)}
              placeholder="e.g. Auger Filler for Masala powder packing"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Status</Label>
            <Select value={form.status} onValueChange={(v) => update("status", v)}>
              <SelectTrigger className={inputCls} aria-label="Lead status">
                <SelectValue placeholder="Select status" />
              </SelectTrigger>
              <SelectContent>
                {CONTACT_STATUSES.map((st) => (
                  <SelectItem key={st} value={st}>
                    {st.charAt(0) + st.slice(1).toLowerCase()}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Lead type</Label>
            <Select value={form.category} onValueChange={(v) => update("category", v)}>
              <SelectTrigger className={inputCls} aria-label="Lead type">
                <SelectValue placeholder="Select lead type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_CATEGORY}>{contact ? "Not set" : "Auto (from source / tags)"}</SelectItem>
                {LEAD_CATEGORIES.filter((c) => c !== "LOST").map((c) => (
                  <SelectItem key={c} value={c}>
                    <span className={cn("mr-1 inline-block h-2 w-2 rounded-full", CATEGORY_META[c].dot)} aria-hidden />
                    {CATEGORY_META[c].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Source</Label>
            <Select value={form.source} onValueChange={(v) => update("source", v)}>
              <SelectTrigger className={inputCls} aria-label="Lead source">
                <SelectValue placeholder="Select source" />
              </SelectTrigger>
              <SelectContent>
                {LEAD_SOURCES.map((src) => (
                  <SelectItem key={src} value={src}>
                    {SOURCE_LABELS[src] ?? src.replace(/_/g, " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label id="lead-rating-label">Rating</Label>
            <div className="flex h-9 items-center gap-1" role="group" aria-labelledby="lead-rating-label">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={`Rate ${n} star${n === 1 ? "" : "s"}`}
                  className="rounded p-0.5 transition-transform hover:scale-110"
                  onClick={() => update("rating", n)}
                >
                  <Star
                    className={cn(
                      "h-5 w-5",
                      n <= form.rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40"
                    )}
                  />
                </button>
              ))}
              <span className="ml-1 text-xs text-muted-foreground">{form.rating}/5</span>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-score">Score (0-100)</Label>
            <Input
              id="lead-score"
              type="number"
              min={0}
              max={100}
              value={form.score}
              onChange={(e) => update("score", Number(e.target.value))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Owner</Label>
            <Select
              value={form.owner || "UNASSIGNED"}
              onValueChange={(v) => update("owner", v === "UNASSIGNED" ? "" : v)}
              disabled={!isAdmin}
            >
              <SelectTrigger className={inputCls} aria-label="Lead owner">
                <SelectValue placeholder="Select owner" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="UNASSIGNED">Unassigned</SelectItem>
                {team.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-tags">Tags</Label>
            <Input
              id="lead-tags"
              value={form.tags}
              onChange={(e) => update("tags", e.target.value)}
              placeholder="hot, followup-q3"
            />
            <p className="text-xs text-muted-foreground">Comma separated tags.</p>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="lead-notes">Notes</Label>
            <Textarea
              id="lead-notes"
              rows={3}
              value={form.notes}
              onChange={(e) => update("notes", e.target.value)}
              placeholder="Context, next steps, pricing discussed..."
            />
          </div>
          {formError && (
            <p role="alert" className="text-sm text-rose-600 sm:col-span-2 dark:text-rose-400">
              {formError}
            </p>
          )}
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : contact ? "Save changes" : "Add lead"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Not-Interested helpers ---------- */

function notInterestedState(
  contact: Contact,
  cooldownDays: number
): { cooling: boolean; daysLeft: number } | null {
  if (!contact.notInterestedAt) return null;
  const days = Math.max(
    0,
    Math.floor((Date.now() - new Date(contact.notInterestedAt).getTime()) / 86_400_000)
  );
  const daysLeft = Math.ceil(cooldownDays - days);
  return { cooling: daysLeft > 0, daysLeft };
}

function NotInterestedBadges({
  contact,
  cooldownDays,
  mobile = false,
  onReapproach,
  reapproaching = false,
}: {
  contact: Contact;
  cooldownDays: number;
  mobile?: boolean;
  onReapproach?: () => void;
  reapproaching?: boolean;
}) {
  const state = notInterestedState(contact, cooldownDays);
  const ready = state !== null && !state.cooling;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {contact.doNotContact && (
        <Badge
          variant="outline"
          className="border-transparent bg-muted text-muted-foreground"
          title="All automated email/WhatsApp stopped"
        >
          <BellOff className="h-3 w-3" />
          Muted
        </Badge>
      )}
      {state && state.cooling && (
        <Badge
          variant="outline"
          className="border-transparent bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
        >
          Cool-down: {Math.max(0, state.daysLeft)}d left
        </Badge>
      )}
      {state && !state.cooling && (
        <Badge
          variant="outline"
          className="border-transparent bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
        >
          <RefreshCw className="h-3 w-3" />
          Ready to re-approach
        </Badge>
      )}
      {ready && onReapproach && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className={cn(
            "border-emerald-200 text-xs text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:border-emerald-500/30 dark:text-emerald-300 dark:hover:bg-emerald-500/10",
            mobile ? "h-9 px-3" : "h-7 px-2"
          )}
          onClick={(e) => {
            e.stopPropagation();
            onReapproach();
          }}
          disabled={reapproaching}
        >
          <RefreshCw className={cn("h-3 w-3", reapproaching && "animate-spin")} />
          Re-approach
        </Button>
      )}
    </div>
  );
}

/* ---------- forward to team dialog ---------- */

function ForwardDialog({
  open,
  onOpenChange,
  contactIds,
  team,
  onForwarded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contactIds: string[];
  team: TeamMember[];
  onForwarded: () => void;
}) {
  const { toast } = useToast();
  const currentUserId = useCrmStore((s) => s.currentUserId);
  const activeMembers = useMemo(() => team.filter((m) => m.active), [team]);
  const [memberId, setMemberId] = useState("");
  const [notify, setNotify] = useState("BOTH");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      setMemberId("");
      setNotify("BOTH");
      setNote("");
      setError(null);
    }, 0);
    return () => clearTimeout(t);
  }, [open]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!memberId) {
      setError("Select a team member to forward to.");
      return;
    }
    setSending(true);
    setError(null);
    try {
      const res = await apiFetch<{
        assigned: number;
        members: number;
        whatsappPings: number;
        emailPings: number;
      }>("/api/contacts/forward", {
        method: "POST",
        body: JSON.stringify({
          contactIds,
          memberIds: [memberId],
          note: note.trim(),
          notify,
          userId: currentUserId,
        }),
      });
      const member = activeMembers.find((m) => m.id === memberId);
      const bits = [
        `${res.assigned} lead${res.assigned === 1 ? "" : "s"} assigned to ${member?.name ?? "teammate"}`,
      ];
      if (res.whatsappPings > 0)
        bits.push(`${res.whatsappPings} WhatsApp ping${res.whatsappPings === 1 ? "" : "s"}`);
      if (res.emailPings > 0)
        bits.push(`${res.emailPings} email ping${res.emailPings === 1 ? "" : "s"}`);
      toast({ title: "Forwarded to team", description: `${bits.join(" - ")}.` });
      onForwarded();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Forward failed. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto scrollbar-slim sm:max-w-md">
        <DialogHeader className="pb-2">
          <DialogTitle>Forward to team</DialogTitle>
          <DialogDescription>
            Hand {contactIds.length === 1 ? "1 lead" : `${contactIds.length} leads`} to a teammate. They
            get an in-app notification and can be pinged on WhatsApp/email.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Team member</Label>
            <Select value={memberId || undefined} onValueChange={setMemberId}>
              <SelectTrigger className="w-full" aria-label="Team member">
                <SelectValue placeholder="Select teammate" />
              </SelectTrigger>
              <SelectContent>
                {activeMembers.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Notify via</Label>
            <Select value={notify} onValueChange={setNotify}>
              <SelectTrigger className="w-full" aria-label="Notification mode">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="BOTH">Both (WhatsApp + email)</SelectItem>
                <SelectItem value="WHATSAPP">WhatsApp only</SelectItem>
                <SelectItem value="EMAIL">Email only</SelectItem>
                <SelectItem value="NONE">No notification</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="forward-note">Note (optional)</Label>
            <Input
              id="forward-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Context for your teammate..."
            />
          </div>
          {activeMembers.length === 0 && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              No active team members found - add one in the Team view first.
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={sending}>
              Cancel
            </Button>
            <Button type="submit" disabled={sending || activeMembers.length === 0}>
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              {sending ? "Forwarding..." : "Forward"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- split leads among team dialog ---------- */

type SplitScope = "NEW" | "UNASSIGNED" | "ALL_OPEN";

const SPLIT_SCOPES: { value: SplitScope; label: string }[] = [
  { value: "NEW", label: "New leads" },
  { value: "UNASSIGNED", label: "New + unassigned" },
  { value: "ALL_OPEN", label: "All open leads" },
];

function SplitLeadsDialog({
  open,
  onOpenChange,
  team,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  team: TeamMember[];
  onDone: () => void;
}) {
  const { toast } = useToast();
  const currentUserId = useCrmStore((s) => s.currentUserId);
  const activeMembers = useMemo(() => team.filter((m) => m.active), [team]);
  const [scopes, setScopes] = useState<Record<SplitScope, number> | null>(null);
  const [scope, setScope] = useState<SplitScope>("NEW");
  const [memberIds, setMemberIds] = useState<Set<string>>(new Set());
  const [loadingCounts, setLoadingCounts] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const t = setTimeout(() => {
      setScope("NEW");
      setMemberIds(new Set());
      setError(null);
      setLoadingCounts(true);
      apiFetch<{ scopes: Record<SplitScope, number> }>("/api/contacts/distribute")
        .then((res) => {
          if (!cancelled) setScopes(res.scopes);
        })
        .catch(() => {
          if (!cancelled) setScopes(null);
        })
        .finally(() => {
          if (!cancelled) setLoadingCounts(false);
        });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open]);

  function toggleMember(id: string) {
    setMemberIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleSplit() {
    if (memberIds.size === 0) {
      setError("Select at least one team member.");
      return;
    }
    setSplitting(true);
    setError(null);
    try {
      const res = await apiFetch<{
        assigned: number;
        allocation: { memberId: string; name: string; count: number }[];
      }>("/api/contacts/distribute", {
        method: "POST",
        body: JSON.stringify({ memberIds: [...memberIds], scope, userId: currentUserId }),
      });
      toast({
        title: `${res.assigned} lead${res.assigned === 1 ? "" : "s"} split across team`,
        description: res.allocation.map((a) => `${a.name}: ${a.count}`).join(", "),
      });
      onOpenChange(false);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Split failed. Please try again.");
    } finally {
      setSplitting(false);
    }
  }

  const scopeCount = scopes?.[scope];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto scrollbar-slim sm:max-w-md">
        <DialogHeader className="pb-2">
          <DialogTitle>Split leads</DialogTitle>
          <DialogDescription>
            Deal out a batch of leads evenly across selected teammates - fair shuffle, round-robin
            split. Every lead gets an activity trail entry.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Which leads</Label>
            <Select value={scope} onValueChange={(v) => setScope(v as SplitScope)}>
              <SelectTrigger className="w-full" aria-label="Lead scope to split">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SPLIT_SCOPES.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                    {scopes ? ` (${scopes[s.value]})` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {scopeCount !== undefined && (
              <p className="text-xs text-muted-foreground">
                {scopeCount} lead{scopeCount === 1 ? "" : "s"} in this scope will be distributed.
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Team members</Label>
            {loadingCounts ? (
              <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading...
              </div>
            ) : activeMembers.length === 0 ? (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                No active team members found - add one in the Team view first.
              </p>
            ) : (
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border p-2 scrollbar-slim">
                {activeMembers.map((m) => (
                  <div key={m.id} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm">
                    <Checkbox
                      checked={memberIds.has(m.id)}
                      onCheckedChange={() => toggleMember(m.id)}
                      aria-label={`Select ${m.name}`}
                    />
                    <span className="truncate">{m.name}</span>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{m.role}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          {error && (
            <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={splitting}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void handleSplit()}
              disabled={splitting || memberIds.size === 0 || activeMembers.length === 0}
            >
              {splitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
              {splitting ? "Splitting..." : "Split leads"}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- actions dropdown (shared by table rows + mobile cards) ---------- */

function LeadActionsMenu({
  contact,
  onEdit,
  onDelete,
  onForward,
  onSetType,
}: {
  contact: Contact;
  onEdit: (c: Contact) => void;
  onDelete: (c: Contact) => void;
  onForward: (c: Contact) => void;
  onSetType: (c: Contact, type: CategoryFilter) => void;
}) {
  const openComposeEmail = useCrmStore((s) => s.openComposeEmail);
  const openWhatsApp = useCrmStore((s) => s.openWhatsApp);
  const openFollowUpFor = useCrmStore((s) => s.openFollowUpFor);
  const isAdmin = useCrmStore((s) => s.isAdmin);
  const dead = leadTemp(contact) === "DEAD";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground"
          aria-label={`Lead actions for ${contact.name}`}
          onClick={(e) => e.stopPropagation()}
        >
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem
          disabled={!contact.email}
          onClick={() =>
            openComposeEmail({ contactId: contact.id, name: contact.name, email: contact.email })
          }
        >
          <Mail className="h-4 w-4" /> Email
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={!contact.phone || leadTemp(contact) === "DEAD"}
          onClick={() =>
            openWhatsApp({ contactId: contact.id, name: contact.name, phone: contact.phone })
          }
        >
          <MessageCircle className="h-4 w-4" />
          {leadTemp(contact) === "DEAD" ? "WhatsApp blocked (Not interested)" : "WhatsApp"}
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={dead}
          onClick={() =>
            openFollowUpFor([{ id: contact.id, name: contact.name, status: contact.status, doNotContact: contact.doNotContact }])
          }
        >
          <CalendarClock className="h-4 w-4" />
          {dead ? "No follow-up (Not interested)" : "Schedule follow-up"}
        </DropdownMenuItem>
        {isAdmin && (
          <DropdownMenuItem onClick={() => onForward(contact)}>
            <UserPlus className="h-4 w-4" /> Forward to team...
          </DropdownMenuItem>
        )}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Tags className="h-4 w-4" /> Lead type: {CATEGORY_META[typeOf(contact)].label}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-52">
            <DropdownMenuRadioGroup
              value={typeOf(contact)}
              onValueChange={(v) => v !== typeOf(contact) && onSetType(contact, v as CategoryFilter)}
            >
              {CATEGORY_FILTERS.map((t) => (
                <DropdownMenuRadioItem key={t} value={t}>
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", CATEGORY_META[t].dot)} aria-hidden />
                  {CATEGORY_META[t].label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => onEdit(contact)}>
          <Pencil className="h-4 w-4" /> Edit
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onClick={() => onDelete(contact)}>
          <Trash2 className="h-4 w-4" /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/* ---------- main view ---------- */

export function LeadsView() {
  const { toast } = useToast();
  const dataVersion = useCrmStore((s) => s.dataVersion);
  const bumpDataVersion = useCrmStore((s) => s.bumpDataVersion);
  const openContact = useCrmStore((s) => s.openContact);
  const currentUserId = useCrmStore((s) => s.currentUserId);
  const isAdmin = useCrmStore((s) => s.isAdmin);
  const openCampaignFor = useCrmStore((s) => s.openCampaignFor);
  const openFollowUpFor = useCrmStore((s) => s.openFollowUpFor);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [sourceFilter, setSourceFilter] = useState("ALL");
  const [ownerFilter, setOwnerFilterRaw] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState<CategoryFilter[]>([]);
  // Callers open on "My leads"; admins on everyone. Once the user picks an
  // owner themselves we never override it.
  const ownerTouched = useRef(false);
  const setOwnerFilter = (v: string) => {
    ownerTouched.current = true;
    setOwnerFilterRaw(v);
  };
  useEffect(() => {
    if (ownerTouched.current) return;
    setOwnerFilterRaw(!isAdmin && currentUserId ? currentUserId : "ALL");
  }, [isAdmin, currentUserId]);

  // Filters run on the server so search reaches every lead, not just the
  // newest page. Status chip counts come from the same filters minus status.
  const filterQs = (withStatus: boolean) => {
    const q = new URLSearchParams();
    if (search.trim()) q.set("search", search.trim());
    if (sourceFilter !== "ALL") q.set("source", sourceFilter);
    if (ownerFilter !== "ALL") q.set("assignedTo", ownerFilter);
    if (withStatus && statusFilter !== "ALL") q.set("status", statusFilter);
    if (withStatus && typeFilter.length) q.set("category", typeFilter.join(","));
    return q.toString();
  };
  // Pagination + sort. The page resets to 1 whenever filters/sort/size change
  // (page is stored together with the filter key it belongs to).
  const [sort, setSort] = useState<"temp" | "updated">("temp");
  const [pageSize, setPageSize] = useState(50);
  const filterKey = `${filterQs(true)}|${sort}|${pageSize}`;
  const [pageState, setPageState] = useState({ key: "", page: 0 });
  const page = pageState.key === filterKey ? pageState.page : 0;
  const setPage = (p: number) => setPageState({ key: filterKey, page: Math.max(0, p) });

  const contacts = useApi<Contact[]>(
    `/api/contacts?${filterQs(true)}&sort=${sort}&offset=${page * pageSize}&limit=${pageSize}`,
    [dataVersion]
  );
  const summary = useApi<{
    total: number;
    byStatus: Record<string, number>;
    byTemp?: Record<string, number>;
    byOwner?: Record<string, number>;
    byCategory?: Record<string, number>;
  }>(
    `/api/contacts?summary=1&${filterQs(true)}`,
    [dataVersion]
  );
  const team = useApi<TeamMember[]>("/api/team", [dataVersion]);
  const settingsApi = useApi<Settings>("/api/settings", [dataVersion]);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [ailOpen, setAilOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Contact | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Bulk selection + actions
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [statusSelectKey, setStatusSelectKey] = useState(0);
  const [assignSelectKey, setAssignSelectKey] = useState(0);
  const [typeSelectKey, setTypeSelectKey] = useState(0);
  const [forwardOpen, setForwardOpen] = useState(false);
  const [forwardIds, setForwardIds] = useState<string[]>([]);
  const [reapproachingId, setReapproachingId] = useState<string | null>(null);

  // Debounce the search box (300ms).
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const allContacts = contacts.data ?? [];

  const statusCounts = useMemo(() => summary.data?.byStatus ?? {}, [summary.data]);

  // The server already applied every filter (search also covers city and
  // machine, which a client re-filter would wrongly hide) - show as returned.
  const filtered = allContacts;
  // all filters applied; never below what is on screen while summary loads
  const matchingTotal = Math.max(summary.data?.total ?? 0, page * pageSize + filtered.length);
  const totalPages = Math.max(1, Math.ceil(matchingTotal / pageSize));
  const firstRow = filtered.length ? page * pageSize + 1 : 0;
  const lastRow = page * pageSize + filtered.length;
  const allStatusesTotal = Object.values(statusCounts).reduce((a, b) => a + b, 0);
  // leads per person (ignores the owner filter, respects the others)
  const byOwner = summary.data?.byOwner ?? {};
  const ownersTotal = Object.values(byOwner).reduce((a, b) => a + b, 0);
  const fmt = (n: number | undefined) => (n ?? 0).toLocaleString("en-IN");

  const teamMembers = team.data ?? [];

  // Not-Interested cool-down (from Settings, default 10 days)
  const cooldownDays = settingsApi.data?.notInterestedCooldownDays ?? 10;
  const selectedCount = selectedIds.size;
  const allFilteredIds = filtered.map((c) => c.id);
  const allSelected = allFilteredIds.length > 0 && allFilteredIds.every((id) => selectedIds.has(id));
  const someSelected = allFilteredIds.some((id) => selectedIds.has(id));

  function clearSelection() {
    setSelectedIds(new Set());
  }

  function toggleSelected(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllSelected() {
    setSelectedIds(allSelected ? new Set() : new Set(allFilteredIds));
  }

  function openForward(ids: string[]) {
    if (ids.length === 0) return;
    setForwardIds(ids);
    setForwardOpen(true);
  }

  async function runBulk(body: Record<string, unknown>): Promise<boolean> {
    setBulkBusy(true);
    try {
      await apiFetch("/api/contacts/bulk", { method: "POST", body: JSON.stringify(body) });
      return true;
    } catch (e) {
      toast({
        title: "Bulk action failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
      return false;
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkStatus(value: string) {
    if (selectedIds.size === 0) return;
    const n = selectedIds.size;
    const ok = await runBulk({ ids: [...selectedIds], action: "status", value, userId: currentUserId });
    if (!ok) return;
    toast({
      title: `${n} lead${n === 1 ? "" : "s"} updated`,
      description: `Status set to ${value.charAt(0) + value.slice(1).toLowerCase()}.`,
    });
    clearSelection();
    bumpDataVersion();
    await contacts.refetch();
  }

  async function handleBulkAssign(memberId: string) {
    if (selectedIds.size === 0) return;
    const n = selectedIds.size;
    const ok = await runBulk({ ids: [...selectedIds], action: "assign", value: memberId, userId: currentUserId });
    if (!ok) return;
    const member = teamMembers.find((m) => m.id === memberId);
    toast({
      title: `${n} lead${n === 1 ? "" : "s"} assigned`,
      description: `Owner set to ${member?.name ?? "teammate"}.`,
    });
    clearSelection();
    bumpDataVersion();
    await contacts.refetch();
  }

  async function handleBulkType(value: CategoryFilter) {
    if (selectedIds.size === 0) return;
    const n = selectedIds.size;
    const ok = await runBulk({ ids: [...selectedIds], action: "category", value, userId: currentUserId });
    if (!ok) return;
    toast({
      title: `${n} lead${n === 1 ? "" : "s"} updated`,
      description:
        value === "LOST"
          ? "Lead type set to Lost - WhatsApp / email to them is now blocked."
          : `Lead type set to ${CATEGORY_META[value].label}.`,
    });
    clearSelection();
    bumpDataVersion();
    await contacts.refetch();
  }

  /** Row menu: one lead's type (Lost = Not interested; a type on a Lost lead re-approaches it). */
  async function handleSetType(c: Contact, value: CategoryFilter) {
    try {
      await apiFetch(`/api/contacts/${c.id}`, {
        method: "PATCH",
        body: JSON.stringify({ category: value, userId: currentUserId }),
      });
      toast({
        title: `Lead type: ${CATEGORY_META[value].label}`,
        description:
          value === "LOST"
            ? `${c.name} marked Not interested - messaging blocked.`
            : c.status === "LOST"
              ? `${c.name} is back in the pipeline - messaging re-enabled.`
              : `${c.name} updated.`,
      });
      bumpDataVersion();
      await contacts.refetch();
    } catch (e) {
      toast({
        title: "Could not set the lead type",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    }
  }

  async function handleBulkNotInterested() {
    if (selectedIds.size === 0) return;
    const n = selectedIds.size;
    const ok = await runBulk({ ids: [...selectedIds], action: "status", value: "LOST", userId: currentUserId });
    if (!ok) return;
    toast({
      title: `${n} lead${n === 1 ? "" : "s"} marked Not Interested`,
      description: "Automated emails/WhatsApp stopped - these leads are muted.",
    });
    clearSelection();
    bumpDataVersion();
    await contacts.refetch();
  }

  async function handleReapproach(c: Contact) {
    setReapproachingId(c.id);
    try {
      await apiFetch(`/api/contacts/${c.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "CONTACTED", userId: currentUserId }),
      });
      toast({
        title: "Lead re-approached",
        description: `${c.name} is back in the pipeline - automated email/WhatsApp re-enabled.`,
      });
      bumpDataVersion();
      await contacts.refetch();
    } catch (e) {
      toast({
        title: "Could not re-approach lead",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setReapproachingId(null);
    }
  }

  function handleImported(_info: { created: number; source: string; autoOutreach: number }) {
    bumpDataVersion();
    void contacts.refetch();
  }

  function handleAiImported(_info: { created: number; autoOutreach: number }) {
    bumpDataVersion();
    void contacts.refetch();
  }

  function clearFilters() {
    setSearchInput("");
    setSearch("");
    setStatusFilter("ALL");
    setSourceFilter("ALL");
    setOwnerFilter("ALL");
    setTypeFilter([]);
  }

  function openAdd() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(c: Contact) {
    setEditing(c);
    setFormOpen(true);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/contacts/${deleteTarget.id}`, { method: "DELETE" });
      toast({ title: "Lead deleted", description: `${deleteTarget.name} was removed.` });
      setDeleteTarget(null);
      bumpDataVersion();
      await contacts.refetch();
    } catch (e) {
      toast({
        title: "Delete failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  }

  function handleSaved() {
    bumpDataVersion();
    void contacts.refetch();
  }

  const ownerName = (id?: string | null) =>
    id ? (teamMembers.find((m) => m.id === id)?.name ?? "") : "";

  const bulkItems = (
    <>
      <Badge variant="secondary" className="tabular-nums">
        {selectedCount} selected
      </Badge>
      <Button
        variant="outline"
        className="h-11 md:h-9"
        disabled={bulkBusy}
        onClick={() => openCampaignFor([...selectedIds])}
      >
        <Megaphone className="h-4 w-4" /> Bulk send
      </Button>
      <Button
        variant="outline"
        className="h-11 md:h-9"
        disabled={bulkBusy}
        onClick={() => {
          const byId = new Map(allContacts.map((c) => [c.id, c]));
          openFollowUpFor(
            [...selectedIds].map((id) => {
              const c = byId.get(id);
              return c ? { id, name: c.name, status: c.status, doNotContact: c.doNotContact } : { id, name: "" };
            })
          );
        }}
      >
        <CalendarClock className="h-4 w-4" /> Schedule follow-up
      </Button>
      {isAdmin && (
        <Button
          variant="outline"
          className="h-11 md:h-9"
          disabled={bulkBusy}
          onClick={() => openForward([...selectedIds])}
        >
          <UserPlus className="h-4 w-4" /> Forward to team
        </Button>
      )}
      <Button
        variant="destructive"
        className="h-11 md:h-9"
        disabled={bulkBusy}
        onClick={() => void handleBulkNotInterested()}
      >
        {bulkBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ThumbsDown className="h-4 w-4" />}
        Not Interested
      </Button>
      <Select
        key={`bulk-status-${statusSelectKey}`}
        onValueChange={(v) => {
          setStatusSelectKey((k) => k + 1);
          void handleBulkStatus(v);
        }}
      >
        <SelectTrigger
          className="h-11 w-[130px] md:h-9"
          aria-label="Set status for selected leads"
          disabled={bulkBusy}
        >
          <SelectValue placeholder="Set status" />
        </SelectTrigger>
        <SelectContent>
          {BULK_STATUSES.map((st) => (
            <SelectItem key={st} value={st}>
              {st.charAt(0) + st.slice(1).toLowerCase()}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        key={`bulk-type-${typeSelectKey}`}
        onValueChange={(v) => {
          setTypeSelectKey((k) => k + 1);
          void handleBulkType(v as CategoryFilter);
        }}
      >
        <SelectTrigger
          className="h-11 w-[150px] md:h-9"
          aria-label="Set lead type for selected leads"
          disabled={bulkBusy}
        >
          <SelectValue placeholder="Set lead type" />
        </SelectTrigger>
        <SelectContent>
          {CATEGORY_FILTERS.map((t) => (
            <SelectItem key={t} value={t}>
              <span className={cn("mr-1 inline-block h-2 w-2 rounded-full", CATEGORY_META[t].dot)} aria-hidden />
              {CATEGORY_META[t].label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {isAdmin && (
      <Select
        key={`bulk-assign-${assignSelectKey}`}
        onValueChange={(v) => {
          setAssignSelectKey((k) => k + 1);
          void handleBulkAssign(v);
        }}
      >
        <SelectTrigger
          className="h-11 w-[140px] md:h-9"
          aria-label="Assign selected leads to team member"
          disabled={bulkBusy}
        >
          <SelectValue placeholder="Assign to" />
        </SelectTrigger>
        <SelectContent>
          {teamMembers
            .filter((m) => m.active)
            .map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.name}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
      )}
    </>
  );

  return (
    <div className={cn("space-y-4 sm:space-y-6", selectedCount > 0 && "pb-44 md:pb-0")}>
      <PageHeader
        title="Leads"
        description="Capture, qualify and convert your leads"
        actions={
          <>
            <Button variant="outline" onClick={() => setImportOpen(true)}>
              <Upload className="h-4 w-4" /> Import
            </Button>
            {isAdmin && (
            <Button
              onClick={() => setAilOpen(true)}
              className="bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-700"
              aria-label="Scrape leads by business type, area or pin code"
            >
              <Radar className="h-4 w-4" /> Scrape Leads
            </Button>
            )}
            {isAdmin && (
            <Button variant="outline" onClick={() => setSplitOpen(true)} aria-label="Split leads among team">
              <Share2 className="h-4 w-4" /> Split leads
            </Button>
            )}
            <Button onClick={openAdd}>
              <Plus className="h-4 w-4" /> Add Lead
            </Button>
          </>
        }
      />

      {contacts.error && (
        <Alert variant="destructive">
          <AlertTitle>Could not load leads</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>{contacts.error}</span>
            <Button size="sm" variant="outline" onClick={() => contacts.refetch()}>
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search name, company, phone, tag..."
            className="pl-9"
            aria-label="Search leads"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[150px]" aria-label="Filter by status">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All statuses</SelectItem>
            {CONTACT_STATUSES.map((st) => (
              <SelectItem key={st} value={st}>
                {st.charAt(0) + st.slice(1).toLowerCase()}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sourceFilter} onValueChange={setSourceFilter}>
          <SelectTrigger className="w-[160px]" aria-label="Filter by source">
            <SelectValue placeholder="Source" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All sources</SelectItem>
            {LEAD_SOURCES.map((src) => (
              <SelectItem key={src} value={src}>
                {SOURCE_LABELS[src] ?? src.replace(/_/g, " ")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={ownerFilter} onValueChange={setOwnerFilter}>
          <SelectTrigger className="w-[160px]" aria-label="Filter by owner">
            <SelectValue placeholder="Owner" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All owners ({fmt(ownersTotal)})</SelectItem>
            {currentUserId && (
              <SelectItem value={currentUserId}>My leads ({fmt(byOwner[currentUserId])})</SelectItem>
            )}
            {teamMembers
              .filter((m) => m.id !== currentUserId)
              .map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name} ({fmt(byOwner[m.id])})
                </SelectItem>
              ))}
            {isAdmin && <SelectItem value="UNASSIGNED">Unassigned ({fmt(byOwner.UNASSIGNED)})</SelectItem>}
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={(v) => setSort(v as "temp" | "updated")}>
          <SelectTrigger className="w-[170px]" aria-label="Sort leads">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="temp">Sort: Priority first</SelectItem>
            <SelectItem value="updated">Sort: Recently updated</SelectItem>
          </SelectContent>
        </Select>
        <span className="ml-auto text-xs text-muted-foreground">
          {`${firstRow}-${lastRow} of ${matchingTotal} lead${matchingTotal === 1 ? "" : "s"}`}
        </span>
      </div>

      {/* Status chips */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setStatusFilter("ALL")}
          aria-pressed={statusFilter === "ALL"}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors",
            statusFilter === "ALL"
              ? "border-emerald-500/40 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
              : "bg-card hover:bg-accent"
          )}
        >
          All
          <span className="font-semibold tabular-nums">{allStatusesTotal}</span>
        </button>
        {CONTACT_STATUSES.filter((st) => st !== "LOST").map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter((prev) => (prev === st ? "ALL" : st))}
            aria-pressed={statusFilter === st}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors",
              statusFilter === st
                ? "border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10"
                : "bg-card hover:bg-accent"
            )}
          >
            <StatusBadge status={st} />
            <span className="font-semibold tabular-nums">{statusCounts[st] ?? 0}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === "LOST" ? "ALL" : "LOST"))}
          aria-pressed={statusFilter === "LOST"}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors",
            statusFilter === "LOST"
              ? "border-rose-500/40 bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300"
              : "bg-card hover:bg-accent"
          )}
        >
          <ThumbsDown className="h-3 w-3" />
          Not Interested
          <span className="font-semibold tabular-nums">{statusCounts["LOST"] ?? 0}</span>
        </button>
      </div>

      {/* Lead type chips - Fresh AI ... Long term planning (colour legend + filter) */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">Lead type:</span>
        <LeadTypeChips value={typeFilter} onChange={setTypeFilter} counts={summary.data?.byCategory} label="Filter by lead type" />
      </div>

      {/* Leads per person - admins see the whole team's load at a glance */}
      {isAdmin && teamMembers.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Leads per person">
          <span className="text-xs font-medium text-muted-foreground">Leads per person:</span>
          {[...teamMembers]
            .sort((a, b) => (byOwner[b.id] ?? 0) - (byOwner[a.id] ?? 0))
            .map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={ownerFilter === m.id}
                onClick={() => setOwnerFilter(ownerFilter === m.id ? "ALL" : m.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-xs transition-colors",
                  ownerFilter === m.id ? "border-foreground/30 bg-accent ring-1 ring-foreground/10" : "bg-card hover:bg-accent"
                )}
              >
                <MemberAvatar name={m.name} color={m.color} size="xs" />
                <span className="max-w-[110px] truncate">{m.name}</span>
                <span className="font-semibold tabular-nums">{fmt(byOwner[m.id])}</span>
              </button>
            ))}
          {(byOwner.UNASSIGNED ?? 0) > 0 && (
            <button
              type="button"
              aria-pressed={ownerFilter === "UNASSIGNED"}
              onClick={() => setOwnerFilter(ownerFilter === "UNASSIGNED" ? "ALL" : "UNASSIGNED")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border border-dashed px-2.5 py-1 text-xs transition-colors",
                ownerFilter === "UNASSIGNED" ? "bg-accent ring-1 ring-foreground/10" : "bg-card hover:bg-accent"
              )}
            >
              Unassigned <span className="font-semibold tabular-nums">{fmt(byOwner.UNASSIGNED)}</span>
            </button>
          )}
        </div>
      )}

      {(statusFilter === "LOST" || typeFilter.includes("LOST")) && (
        <div className="flex items-start gap-2 rounded-lg bg-rose-50 p-3 text-xs text-rose-800 ring-1 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/30">
          <BellOff className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <p>
            Not Interested leads are muted - Arceus CRM never emails or WhatsApps them automatically.
            Re-approach a lead once its cool-down ends to resume outreach.
          </p>
        </div>
      )}

      {contacts.loading ? (
        <>
          {/* Desktop skeleton */}
          <Panel className="hidden md:block">
            <div className="space-y-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          </Panel>
          {/* Mobile skeleton */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-28 w-full rounded-xl" />
            ))}
          </div>
        </>
      ) : filtered.length === 0 ? (
        allContacts.length === 0 && !search.trim() && statusFilter === "ALL" && sourceFilter === "ALL" && ownerFilter === "ALL" && typeFilter.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No leads yet"
            description="Add your first lead or import a list from Google Maps to get your pipeline moving."
            action={
              <Button onClick={openAdd}>
                <Plus className="h-4 w-4" /> Add Lead
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={FilterX}
            title="No matching leads"
            description="Try a different search term or clear the filters to see every lead."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="outline" onClick={clearFilters}>
                  Clear filters
                </Button>
                <Button onClick={openAdd}>
                  <Plus className="h-4 w-4" /> Add Lead
                </Button>
              </div>
            }
          />
        )
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-hidden rounded-xl border bg-card shadow-sm md:block">
            <div className="max-h-[640px] overflow-y-auto scrollbar-slim">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 pl-4 sm:pl-6">
                      <Checkbox
                        checked={allSelected ? true : someSelected ? "indeterminate" : false}
                        onCheckedChange={toggleAllSelected}
                        aria-label="Select all filtered leads"
                        disabled={filtered.length === 0}
                      />
                    </TableHead>
                    <TableHead>Lead</TableHead>
                    <TableHead className="hidden lg:table-cell">Contact</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden lg:table-cell">Source</TableHead>
                    <TableHead>Score</TableHead>
                    <TableHead className="hidden xl:table-cell">Owner</TableHead>
                    <TableHead className="hidden xl:table-cell">Rating</TableHead>
                    <TableHead className="hidden sm:table-cell">Updated</TableHead>
                    <TableHead className="pr-4 text-right sm:pr-6">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((c) => (
                    <TableRow
                      key={c.id}
                      className={cn("cursor-pointer", rowTint(c).row)}
                      onClick={() => openContact(c.id)}
                    >
                      <TableCell
                        className={cn("w-10 pl-4 sm:pl-6", rowTint(c).stripe)}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Checkbox
                          checked={selectedIds.has(c.id)}
                          onCheckedChange={() => toggleSelected(c.id)}
                          aria-label={`Select ${c.name}`}
                        />
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <ContactAvatar name={c.name} />
                          <div className="min-w-0">
                            <p className="flex items-center gap-1.5">
                              <span className="truncate font-medium">{c.name}</span>
                              <CategoryBadge contact={c} className="shrink-0 px-1.5 py-0 text-[10px]" />
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {[c.company, c.position].filter(Boolean).join(" · ") || "No company"}
                            </p>
                            {c.machineInterest && (
                              <p className="truncate text-[11px] font-medium text-amber-600 dark:text-amber-400">
                                <Package className="mr-0.5 inline h-3 w-3" />
                                {c.machineInterest}
                              </p>
                            )}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">
                        <div className="space-y-1">
                          {c.email && (
                            <a
                              href={`mailto:${c.email}`}
                              className="flex items-center gap-1.5 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                              aria-label={`Email ${c.name}`}
                            >
                              <Mail className="h-3 w-3 shrink-0" />
                              <span className="max-w-[180px] truncate">{c.email}</span>
                            </a>
                          )}
                          {c.phone && (
                            <a
                              href={`tel:${c.phone.replace(/[^+\d]/g, "")}`}
                              className="flex items-center gap-1.5 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                              aria-label={`Call ${c.name}`}
                            >
                              <Phone className="h-3 w-3 shrink-0" />
                              {c.phone}
                            </a>
                          )}
                          {!c.email && !c.phone && <span className="text-xs text-muted-foreground">-</span>}
                        </div>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={c.status} />
                        {c.status === "LOST" && (
                          <NotInterestedBadges
                            contact={c}
                            cooldownDays={cooldownDays}
                            onReapproach={() => void handleReapproach(c)}
                            reapproaching={reapproachingId === c.id}
                          />
                        )}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">
                        <SourceBadge source={c.source} />
                      </TableCell>
                      <TableCell>
                        <ScoreBar score={c.score} />
                      </TableCell>
                      <TableCell className="hidden xl:table-cell">
                        {c.assignedToId ? (
                          <span className="inline-flex items-center gap-2">
                            <MemberAvatar
                              name={c.assignedTo?.name ?? ownerName(c.assignedToId)}
                              color={c.assignedTo?.color}
                              size="xs"
                            />
                            <span className="text-xs">{c.assignedTo?.name ?? ownerName(c.assignedToId)}</span>
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">Unassigned</span>
                        )}
                      </TableCell>
                      <TableCell className="hidden xl:table-cell">
                        <Stars value={c.rating} />
                      </TableCell>
                      <TableCell className="hidden text-xs text-muted-foreground sm:table-cell">
                        {timeAgo(c.updatedAt)}
                      </TableCell>
                      <TableCell className="pr-2 text-right" onClick={(e) => e.stopPropagation()}>
                        <LeadActionsMenu
                          contact={c}
                          onEdit={openEdit}
                          onDelete={setDeleteTarget}
                          onForward={(lead) => openForward([lead.id])}
                          onSetType={(lead, t) => void handleSetType(lead, t)}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>

          {/* Mobile card list */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {filtered.map((c) => (
              <div
                key={c.id}
                role="button"
                tabIndex={0}
                onClick={() => openContact(c.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openContact(c.id);
                  }
                }}
                className={cn(
                  "cursor-pointer rounded-xl border bg-card p-4 shadow-sm transition-colors hover:bg-accent/60",
                  rowTint(c).card
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="-ml-1.5 flex h-11 w-11 shrink-0 items-center justify-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Checkbox
                        checked={selectedIds.has(c.id)}
                        onCheckedChange={() => toggleSelected(c.id)}
                        aria-label={`Select ${c.name}`}
                      />
                    </span>
                    <ContactAvatar name={c.name} />
                    <div className="min-w-0">
                      <p className="truncate font-medium">{c.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {[c.company, c.position].filter(Boolean).join(" · ") || "No company"}
                      </p>
                    </div>
                  </div>
                  <div onClick={(e) => e.stopPropagation()}>
                    <LeadActionsMenu
                      contact={c}
                      onEdit={openEdit}
                      onDelete={setDeleteTarget}
                      onForward={(lead) => openForward([lead.id])}
                      onSetType={(lead, t) => void handleSetType(lead, t)}
                    />
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <CategoryBadge contact={c} />
                  <StatusBadge status={c.status} />
                  <SourceBadge source={c.source} />
                  {c.status === "LOST" && (
                    <NotInterestedBadges
                      contact={c}
                      cooldownDays={cooldownDays}
                      mobile
                      onReapproach={() => void handleReapproach(c)}
                      reapproaching={reapproachingId === c.id}
                    />
                  )}
                  {c.machineInterest && (
                    <span className="inline-flex max-w-full items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                      <Package className="h-3 w-3 shrink-0" />
                      <span className="truncate">{c.machineInterest}</span>
                    </span>
                  )}
                  {c.phone && (
                    <a
                      href={`tel:${c.phone.replace(/[^+\d]/g, "")}`}
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex min-h-[28px] items-center gap-1 rounded px-1 -mx-1 text-xs font-medium text-emerald-600 hover:bg-emerald-50 active:bg-emerald-100 dark:text-emerald-400 dark:hover:bg-emerald-500/10"
                      aria-label={`Call ${c.name}`}
                    >
                      <Phone className="h-3 w-3" />
                      {c.phone}
                    </a>
                  )}
                  {c.email && (
                    <a
                      href={`mailto:${c.email}`}
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex min-h-[28px] max-w-full items-center gap-1 rounded px-1 -mx-1 text-xs text-muted-foreground hover:bg-muted active:bg-muted/70"
                      aria-label={`Email ${c.name}`}
                    >
                      <Mail className="h-3 w-3 shrink-0" />
                      <span className="truncate">{c.email}</span>
                    </a>
                  )}
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <ScoreBar score={c.score} />
                  <Stars value={c.rating} />
                  <span className="text-xs text-muted-foreground">{timeAgo(c.updatedAt)}</span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Pagination */}
      {matchingTotal > 0 && (
        <nav
          aria-label="Leads pages"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2 text-xs shadow-sm"
        >
          <span className="text-muted-foreground">
            Showing <b className="text-foreground tabular-nums">{firstRow}-{lastRow}</b> of{" "}
            <b className="text-foreground tabular-nums">{matchingTotal}</b>
          </span>
          <div className="flex items-center gap-1">
            <Button size="sm" variant="outline" className="h-8 px-2" onClick={() => setPage(0)} disabled={page === 0} aria-label="First page">
              &laquo;
            </Button>
            <Button size="sm" variant="outline" className="h-8 px-3" onClick={() => setPage(page - 1)} disabled={page === 0}>
              Prev
            </Button>
            <span className="px-2 tabular-nums">
              Page{" "}
              <Input
                aria-label="Page number"
                type="number"
                min={1}
                max={totalPages}
                key={`${filterKey}-${page}`}
                defaultValue={page + 1}
                className="inline-block h-8 w-16 px-2 text-center text-xs"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const n = Number((e.target as HTMLInputElement).value);
                    if (n >= 1) setPage(Math.min(n, totalPages) - 1);
                  }
                }}
                onBlur={(e) => {
                  const n = Number(e.target.value);
                  if (n >= 1 && n - 1 !== page) setPage(Math.min(n, totalPages) - 1);
                }}
              />{" "}
              of {totalPages}
            </span>
            <Button size="sm" variant="outline" className="h-8 px-3" onClick={() => setPage(page + 1)} disabled={page >= totalPages - 1}>
              Next
            </Button>
            <Button size="sm" variant="outline" className="h-8 px-2" onClick={() => setPage(totalPages - 1)} disabled={page >= totalPages - 1} aria-label="Last page">
              &raquo;
            </Button>
          </div>
          <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
            <SelectTrigger className="h-8 w-[120px] text-xs" aria-label="Leads per page">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[25, 50, 100, 200].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n} per page
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </nav>
      )}

      {/* Bulk action bar - inline on desktop, fixed bottom sheet on mobile */}
      {selectedCount > 0 && (
        <>
          <div className="hidden rounded-xl border bg-card p-2 shadow-sm md:block">
            <div className="flex flex-wrap items-center gap-2">{bulkItems}</div>
          </div>
          <div className="fixed inset-x-0 bottom-0 z-50 border-t bg-card/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.12)] backdrop-blur md:hidden">
            <div className="flex flex-wrap items-center gap-2">{bulkItems}</div>
          </div>
        </>
      )}

      {/* Add / Edit dialog */}
      <LeadFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        contact={editing}
        team={teamMembers}
        onSaved={handleSaved}
      />

      {/* Import dialog */}
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} onImported={handleImported} />

      {/* Team Lead Scraper dialog (business type + area/pincode scraping) */}
      <LeadScraperDialog open={ailOpen} onOpenChange={setAilOpen} onImported={handleAiImported} />

      {/* Split leads dialog */}
      <SplitLeadsDialog
        open={splitOpen}
        onOpenChange={setSplitOpen}
        team={teamMembers}
        onDone={() => {
          bumpDataVersion();
          void contacts.refetch();
        }}
      />

      {/* Forward to team dialog */}
      <ForwardDialog
        open={forwardOpen}
        onOpenChange={setForwardOpen}
        contactIds={forwardIds}
        team={teamMembers}
        onForwarded={() => {
          clearSelection();
          bumpDataVersion();
          void contacts.refetch();
        }}
      />

      {/* Delete confirmation */}
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this lead?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.name} and all linked deals, follow-ups and activity will be permanently
              removed. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-600 text-white hover:bg-rose-700"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                confirmDelete();
              }}
            >
              {deleting ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
