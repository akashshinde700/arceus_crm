"use client";

import { useEffect, useMemo, useState } from "react";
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
  Lightbulb,
} from "lucide-react";
import { Button } from "@/components/ui/button";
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
  DropdownMenuSeparator,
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
} from "@/components/crm/shared";
import { CONTACT_STATUSES, LEAD_SOURCES, type Contact, type TeamMember } from "@/lib/types";
import { cn } from "@/lib/utils";

/* ---------- import parsing helpers ---------- */

interface ImportRow {
  name: string;
  email?: string;
  phone?: string;
  company?: string;
  position?: string;
  city?: string;
  address?: string;
  website?: string;
  rating?: number;
  notes?: string;
}

const FIELD_MATCHERS: Array<[keyof ImportRow, string[]]> = [
  ["name", ["name", "lead name", "contact name"]],
  ["email", ["email", "e-mail", "mail"]],
  ["phone", ["phone", "mobile", "whatsapp", "contact number", "tel"]],
  ["company", ["company", "business", "organization", "organisation"]],
  ["position", ["position", "title", "designation", "role"]],
  ["city", ["city", "town", "locality"]],
  ["address", ["address", "location", "street"]],
  ["website", ["website", "site", "url", "domain"]],
  ["rating", ["rating", "stars", "review"]],
  ["notes", ["notes", "note", "remarks", "comment"]],
];

/** Split a line by tab or comma, whichever separator appears more often. */
function splitCells(line: string): string[] {
  const tabs = (line.match(/\t/g) || []).length;
  const commas = (line.match(/,/g) || []).length;
  return (tabs >= commas ? line.split("\t") : line.split(",")).map((c) => c.trim());
}

function detectHeaderMap(headerCells: string[]): Partial<Record<keyof ImportRow, number>> {
  const map: Partial<Record<keyof ImportRow, number>> = {};
  headerCells.forEach((cell, idx) => {
    const c = cell.trim().toLowerCase();
    if (!c) return;
    for (const [key, aliases] of FIELD_MATCHERS) {
      if (map[key] !== undefined) continue;
      if (aliases.some((a) => c === a || c.includes(a))) {
        map[key] = idx;
        break;
      }
    }
  });
  return map;
}

function parseImportRows(text: string): ImportRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const hasHeader = lines[0].toLowerCase().includes("name");
  let headerMap: Partial<Record<keyof ImportRow, number>> | null = null;
  let dataLines = lines;
  if (hasHeader) {
    headerMap = detectHeaderMap(splitCells(lines[0]));
    dataLines = lines.slice(1);
  }

  return dataLines
    .map((line) => {
      const cells = splitCells(line);
      const row: ImportRow = { name: "" };
      if (headerMap) {
        for (const [key, idx] of Object.entries(headerMap)) {
          if (idx === undefined) continue;
          const val = cells[idx] ?? "";
          if (key === "rating") {
            const n = Number(val);
            if (!Number.isNaN(n) && n > 0) row.rating = Math.min(5, Math.max(1, Math.round(n)));
          } else if (val) {
            (row as unknown as Record<string, string | number | undefined>)[key] = val;
          }
        }
      } else {
        // No header: assume name,email,phone,company column order.
        row.name = cells[0] ?? "";
        if (cells[1]) row.email = cells[1];
        if (cells[2]) row.phone = cells[2];
        if (cells[3]) row.company = cells[3];
      }
      return row;
    })
    .filter((r) => r.name.trim().length > 0);
}

/* ---------- shared bits ---------- */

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
  const [form, setForm] = useState<LeadFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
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
      });
    } else {
      setForm(EMPTY_FORM);
    }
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
      assignedToId: form.owner || null,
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
            <Label>Source</Label>
            <Select value={form.source} onValueChange={(v) => update("source", v)}>
              <SelectTrigger className={inputCls} aria-label="Lead source">
                <SelectValue placeholder="Select source" />
              </SelectTrigger>
              <SelectContent>
                {LEAD_SOURCES.map((src) => (
                  <SelectItem key={src} value={src}>
                    {src.replace(/_/g, " ")}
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

function ImportDialog({
  open,
  onOpenChange,
  team,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  team: TeamMember[];
  onImported: () => void;
}) {
  const { toast } = useToast();
  const currentUserId = useCrmStore((s) => s.currentUserId);
  const [text, setText] = useState("");
  const [source, setSource] = useState("GOOGLE_MAPS");
  const [owner, setOwner] = useState("UNASSIGNED");
  const [tags, setTags] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const rows = useMemo(() => parseImportRows(text), [text]);
  const preview = rows.slice(0, 5);

  useEffect(() => {
    if (open) setImportError(null);
  }, [open]);

  async function handleImport() {
    if (rows.length === 0) return;
    setImporting(true);
    setImportError(null);
    try {
      const res = await apiFetch<{ created: number; skipped: number }>("/api/import", {
        method: "POST",
        body: JSON.stringify({
          source,
          assignedToId: owner === "UNASSIGNED" ? null : owner,
          tags: tags.trim(),
          userId: currentUserId,
          rows,
        }),
      });
      toast({
        title: "Import complete",
        description: `${res.created} lead${res.created === 1 ? "" : "s"} created${
          res.skipped > 0 ? `, ${res.skipped} skipped` : ""
        }.`,
      });
      setText("");
      setTags("");
      onImported();
      onOpenChange(false);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Import failed. Please try again.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] gap-0 overflow-y-auto scrollbar-slim sm:max-w-2xl">
        <DialogHeader className="pb-2">
          <DialogTitle>Import leads</DialogTitle>
          <DialogDescription>
            Paste CSV or TSV rows - one lead per line. The first row can be a header.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="flex items-start gap-2 rounded-lg bg-teal-50 p-3 text-xs text-teal-800 ring-1 ring-teal-200 dark:bg-teal-500/10 dark:text-teal-300 dark:ring-teal-500/30">
            <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <p>
              Tip: In Google Maps, use the Maps scraper export and paste CSV columns: Name, Email, Phone,
              Company, City, Address, Website, Rating, Notes
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="import-text">Rows</Label>
            <Textarea
              id="import-text"
              rows={8}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="font-mono text-xs"
              placeholder={"Name, Email, Phone, Company\nPriya Sharma, priya@acme.in, +91 98765 43210, Acme Retail\nRahul Verma, rahul@shopsy.in, +91 91234 56780, Shopsy"}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Source</Label>
              <Select value={source} onValueChange={setSource}>
                <SelectTrigger className="w-full" aria-label="Import source">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="GOOGLE_MAPS">Google Maps</SelectItem>
                  <SelectItem value="IMPORT">CSV import</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Owner</Label>
              <Select value={owner} onValueChange={setOwner}>
                <SelectTrigger className="w-full" aria-label="Import owner">
                  <SelectValue />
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
              <Label htmlFor="import-tags">Tags</Label>
              <Input
                id="import-tags"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="google-maps, mumbai"
              />
            </div>
          </div>
          <div className="rounded-lg border bg-muted/40 p-3">
            <p className="text-sm font-medium">
              {rows.length} row{rows.length === 1 ? "" : "s"} detected
            </p>
            {preview.length > 0 && (
              <ul className="mt-2 max-h-36 space-y-1.5 overflow-y-auto scrollbar-slim">
                {preview.map((r, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                    <span className="font-medium">{r.name}</span>
                    {r.company && <span className="text-muted-foreground">{r.company}</span>}
                    {r.phone && <span className="text-muted-foreground">{r.phone}</span>}
                    {r.email && <span className="truncate text-muted-foreground">{r.email}</span>}
                  </li>
                ))}
              </ul>
            )}
            {rows.length > preview.length && (
              <p className="mt-1.5 text-xs text-muted-foreground">
                + {rows.length - preview.length} more row{rows.length - preview.length === 1 ? "" : "s"}
              </p>
            )}
          </div>
          {importError && (
            <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
              {importError}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={importing}>
            Cancel
          </Button>
          <Button onClick={handleImport} disabled={importing || rows.length === 0}>
            <Upload className="h-4 w-4" />
            {importing ? "Importing..." : `Import ${rows.length || ""} lead${rows.length === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- actions dropdown (shared by table rows + mobile cards) ---------- */

function LeadActionsMenu({
  contact,
  onEdit,
  onDelete,
}: {
  contact: Contact;
  onEdit: (c: Contact) => void;
  onDelete: (c: Contact) => void;
}) {
  const openComposeEmail = useCrmStore((s) => s.openComposeEmail);
  const openWhatsApp = useCrmStore((s) => s.openWhatsApp);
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
      <DropdownMenuContent align="end" className="w-44" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem
          disabled={!contact.email}
          onClick={() =>
            openComposeEmail({ contactId: contact.id, name: contact.name, email: contact.email })
          }
        >
          <Mail className="h-4 w-4" /> Email
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={!contact.phone}
          onClick={() =>
            openWhatsApp({ contactId: contact.id, name: contact.name, phone: contact.phone })
          }
        >
          <MessageCircle className="h-4 w-4" /> WhatsApp
        </DropdownMenuItem>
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

  const contacts = useApi<Contact[]>("/api/contacts", [dataVersion]);
  const team = useApi<TeamMember[]>("/api/team", [dataVersion]);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [sourceFilter, setSourceFilter] = useState("ALL");
  const [ownerFilter, setOwnerFilter] = useState("ALL");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Contact | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Debounce the search box (300ms).
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const allContacts = contacts.data ?? [];

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of allContacts) counts[c.status] = (counts[c.status] ?? 0) + 1;
    return counts;
  }, [allContacts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allContacts.filter((c) => {
      if (statusFilter !== "ALL" && c.status !== statusFilter) return false;
      if (sourceFilter !== "ALL" && c.source !== sourceFilter) return false;
      if (ownerFilter !== "ALL" && c.assignedToId !== ownerFilter) return false;
      if (!q) return true;
      const hay = [c.name, c.company, c.phone, c.email, c.tags]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [allContacts, search, statusFilter, sourceFilter, ownerFilter]);

  const teamMembers = team.data ?? [];

  function clearFilters() {
    setSearchInput("");
    setSearch("");
    setStatusFilter("ALL");
    setSourceFilter("ALL");
    setOwnerFilter("ALL");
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

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader
        title="Leads"
        description="Capture, qualify and convert your leads"
        actions={
          <>
            <Button variant="outline" onClick={() => setImportOpen(true)}>
              <Upload className="h-4 w-4" /> Import
            </Button>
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
                {src.replace(/_/g, " ")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={ownerFilter} onValueChange={setOwnerFilter}>
          <SelectTrigger className="w-[160px]" aria-label="Filter by owner">
            <SelectValue placeholder="Owner" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All owners</SelectItem>
            {teamMembers.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="ml-auto text-xs text-muted-foreground">
          {filtered.length} of {allContacts.length} lead{allContacts.length === 1 ? "" : "s"}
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
          <span className="font-semibold tabular-nums">{allContacts.length}</span>
        </button>
        {CONTACT_STATUSES.map((st) => (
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
      </div>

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
          <div className="grid gap-3 md:hidden">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-28 w-full rounded-xl" />
            ))}
          </div>
        </>
      ) : filtered.length === 0 ? (
        allContacts.length === 0 ? (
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
                    <TableHead className="pl-4 sm:pl-6">Lead</TableHead>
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
                      className="cursor-pointer"
                      onClick={() => openContact(c.id)}
                    >
                      <TableCell className="pl-4 sm:pl-6">
                        <div className="flex items-center gap-3">
                          <ContactAvatar name={c.name} />
                          <div className="min-w-0">
                            <p className="truncate font-medium">{c.name}</p>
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
                            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                              <Mail className="h-3 w-3 shrink-0" />
                              <span className="max-w-[180px] truncate">{c.email}</span>
                            </span>
                          )}
                          {c.phone && (
                            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                              <Phone className="h-3 w-3 shrink-0" />
                              {c.phone}
                            </span>
                          )}
                          {!c.email && !c.phone && <span className="text-xs text-muted-foreground">-</span>}
                        </div>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={c.status} />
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
                        <LeadActionsMenu contact={c} onEdit={openEdit} onDelete={setDeleteTarget} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>

          {/* Mobile card list */}
          <div className="grid gap-3 md:hidden">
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
                className="cursor-pointer rounded-xl border bg-card p-4 shadow-sm transition-colors hover:bg-accent/60"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <ContactAvatar name={c.name} />
                    <div className="min-w-0">
                      <p className="truncate font-medium">{c.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {[c.company, c.position].filter(Boolean).join(" · ") || "No company"}
                      </p>
                    </div>
                  </div>
                  <div onClick={(e) => e.stopPropagation()}>
                    <LeadActionsMenu contact={c} onEdit={openEdit} onDelete={setDeleteTarget} />
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <StatusBadge status={c.status} />
                  <SourceBadge source={c.source} />
                  {c.machineInterest && (
                    <span className="inline-flex max-w-full items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                      <Package className="h-3 w-3 shrink-0" />
                      <span className="truncate">{c.machineInterest}</span>
                    </span>
                  )}
                  {c.phone && (
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Phone className="h-3 w-3" />
                      {c.phone}
                    </span>
                  )}
                  {c.email && (
                    <span className="inline-flex max-w-full items-center gap-1 text-xs text-muted-foreground">
                      <Mail className="h-3 w-3 shrink-0" />
                      <span className="truncate">{c.email}</span>
                    </span>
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

      {/* Add / Edit dialog */}
      <LeadFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        contact={editing}
        team={teamMembers}
        onSaved={handleSaved}
      />

      {/* Import dialog */}
      <ImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        team={teamMembers}
        onImported={handleSaved}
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
