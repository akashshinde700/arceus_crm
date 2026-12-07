"use client";

import { useEffect, useMemo, useState } from "react";
import { Ban, ExternalLink, Info, Loader2, Megaphone, MessageCircle, Paperclip, Send, Sparkles } from "lucide-react";

import { AudienceModeTabs, ContactPicker, MAX_RECIPIENTS, SENDABLE_STATUSES, useAudienceCount, type AudienceMode } from "@/components/crm/AudiencePicker";
import { MediaPicker } from "@/components/crm/MediaPicker";

import { ContactAvatar, EmptyState, MemberAvatar, PageHeader } from "@/components/crm/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { AI_TIMEOUT_MS, apiFetch, fillTemplate, timeAgo, useApi, waLink } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
import type { Contact, Settings, WhatsAppLog } from "@/lib/types";
import { cn } from "@/lib/utils";
import { isMuted } from "@/lib/lead-temp";

const MESSAGE_LIMIT = 1024;

const FALLBACK_DEFAULT_TEMPLATE =
  "Hi {{name}}, following up from our last conversation. Is there anything I can help you with?";

interface WaTemplateOption {
  key: string;
  label: string;
  /** null = use the default template from Settings */
  text: string | null;
}

const WA_TEMPLATE_OPTIONS: WaTemplateOption[] = [
  { key: "default", label: "Default template", text: null },
  {
    key: "intro",
    label: "Intro",
    text: "Hi {{name}}, this is the sales team. We help businesses like {{company}} grow. Can I share a quick intro?",
  },
  { key: "followup", label: "Follow-up", text: null },
  {
    key: "payment",
    label: "Payment reminder",
    text: "Hi {{name}}, gentle reminder regarding the pending invoice. Please let me know if there is an issue from our side.",
  },
  {
    key: "catalog",
    label: "Catalog share",
    text: "Hi {{name}}, sharing our latest catalog. Let me know which products interest you and I will send details and pricing.",
  },
  { key: "custom", label: "Custom", text: null },
];

const BULK_STATUSES = ["NEW", "CONTACTED", "QUALIFIED", "CUSTOMER"] as const;

const STATUS_LABELS: Record<string, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  CUSTOMER: "Customer",
};

const WA_STATUS_META: Record<string, string> = {
  READ: "border-transparent bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  DELIVERED: "border-transparent bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300",
  SENT: "border-transparent bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
  FAILED: "border-transparent bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
};

interface ComposeHandlers {
  contactId: string;
  selectedContact: Contact | null;
  /** name of the selected lead when it is Not interested -> sending blocked */
  mutedName: string | null;
  onContactChange: (id: string) => void;
  toPhone: string;
  onToPhoneChange: (v: string) => void;
  templateKey: string;
  onTemplateChange: (key: string) => void;
  message: string;
  onMessageChange: (v: string) => void;
  mediaUrl: string;
  onMediaUrlChange: (v: string) => void;
  aiGoal: string;
  onAiGoalChange: (v: string) => void;
  aiLoading: boolean;
  sending: boolean;
  onAiDraft: () => void;
  onSend: () => void;
}

function ComposeFields({
  idPrefix,
  contactsWithPhone,
  handlers,
}: {
  idPrefix: string;
  contactsWithPhone: Contact[];
  handlers: ComposeHandlers;
}) {
  const {
    contactId,
    onContactChange,
    toPhone,
    onToPhoneChange,
    templateKey,
    onTemplateChange,
    message,
    onMessageChange,
    mediaUrl,
    onMediaUrlChange,
    aiGoal,
    onAiGoalChange,
    aiLoading,
    sending,
    onAiDraft,
    onSend,
    mutedName,
  } = handlers;

  const overLimit = message.length > MESSAGE_LIMIT;

  return (
    <div className="space-y-4">
      {mutedName && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg bg-rose-600 p-3 text-sm font-medium text-white dark:bg-rose-500"
        >
          <Ban className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            {mutedName} is marked <b>Not interested</b>. WhatsApp is blocked for this lead - sending will not help.
            Change the lead&apos;s status (Re-approach) if they want to talk again.
          </p>
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-contact`}>Contact</Label>
          <Select value={contactId || "none"} onValueChange={onContactChange}>
            <SelectTrigger
              id={`${idPrefix}-contact`}
              className="w-full"
              aria-label="Select contact with phone number"
            >
              <SelectValue placeholder="Choose a contact" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No contact (manual)</SelectItem>
              {contactsWithPhone.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name} - {c.company ?? "No company"}
                  {isMuted(c) ? " (Not interested)" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-phone`}>Phone (with country code)</Label>
          <Input
            id={`${idPrefix}-phone`}
            type="tel"
            placeholder="+91 98765 43210"
            value={toPhone}
            onChange={(e) => onToPhoneChange(e.target.value)}
            autoComplete="off"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-template`}>Template</Label>
        <Select value={templateKey} onValueChange={onTemplateChange}>
          <SelectTrigger
            id={`${idPrefix}-template`}
            className="w-full"
            aria-label="Message template"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {WA_TEMPLATE_OPTIONS.map((opt) => (
              <SelectItem key={opt.key} value={opt.key}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <MediaPicker
        idPrefix={`${idPrefix}-media`}
        label="Attach media (optional)"
        value={mediaUrl}
        onChange={onMediaUrlChange}
      />

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor={`${idPrefix}-message`}>Message</Label>
          <span
            className={cn(
              "text-xs tabular-nums",
              overLimit ? "font-medium text-rose-600" : "text-muted-foreground"
            )}
          >
            {message.length}/{MESSAGE_LIMIT}
          </span>
        </div>
        <Textarea
          id={`${idPrefix}-message`}
          className="min-h-[160px] resize-y"
          placeholder="Type your WhatsApp message..."
          value={message}
          onChange={(e) => onMessageChange(e.target.value)}
        />
      </div>

      <div className="rounded-lg border bg-accent/40 p-3">
        <div className="flex items-center gap-2 pb-2">
          <Sparkles className="h-4 w-4 text-emerald-600" />
          <span className="text-sm font-medium">AI Assistant</span>
        </div>
        <div className="space-y-3">
          <Input
            aria-label="Message goal"
            placeholder="What should this message achieve? e.g. nudge for a reply, share catalog, confirm a meeting"
            value={aiGoal}
            onChange={(e) => onAiGoalChange(e.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-emerald-300 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:border-emerald-500/30 dark:text-emerald-300 dark:hover:bg-emerald-500/10"
            onClick={onAiDraft}
            disabled={aiLoading}
          >
            {aiLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {aiLoading ? "Drafting..." : "Draft with AI"}
          </Button>
        </div>
      </div>

      <div className="space-y-2">
        <Button
          type="button"
          className="w-full bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-700"
          onClick={onSend}
          disabled={!toPhone.trim() || !message.trim() || overLimit || sending || !!mutedName}
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <MessageCircle className="h-4 w-4" />
          )}
          {sending ? "Opening..." : "Open WhatsApp & log"}
        </Button>
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Info className="mt-0.5 h-3 w-3 shrink-0" />
          Configure your self-hosted Evolution API in Settings for automatic delivery.
        </p>
      </div>
    </div>
  );
}

/** Inline preview for attached media (video / audio / image / file) from log.mediaUrl. */
function WaMediaPreview({ url }: { url: string }) {
  const clean = url.toLowerCase().split("?")[0];
  const name = decodeURIComponent(url.split("/").pop() || "media");
  if (/\.(mp4|webm|mov)$/.test(clean)) {
    return (
      <video
        src={url}
        controls
        preload="metadata"
        className="max-h-44 w-full max-w-sm rounded-lg border bg-black"
      />
    );
  }
  if (/\.(mp3|ogg|wav|m4a|opus)$/.test(clean)) {
    return <audio src={url} controls preload="metadata" className="w-full max-w-sm" />;
  }
  if (/\.(png|jpe?g|gif|webp|avif)$/.test(clean)) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" title="Open full size">
        <img src={url} alt={name} className="max-h-44 max-w-full rounded-lg border object-cover" />
      </a>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex max-w-full items-center gap-1 truncate rounded-full bg-muted px-2 py-0.5 text-xs text-foreground transition-colors hover:bg-accent"
      title="Open attachment"
    >
      <Paperclip className="h-3 w-3 shrink-0" />
      {name}
    </a>
  );
}

function WhatsAppRow({
  log,
  expanded,
  onToggle,
  onOpenContact,
}: {
  log: WhatsAppLog;
  expanded: boolean;
  onToggle: () => void;
  onOpenContact: () => void;
}) {
  return (
    <li className="flex items-start gap-3 p-3 sm:p-4">
      <ContactAvatar name={log.contact?.name || "Unknown"} className="mt-0.5" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {log.contact && log.contactId ? (
            <button
              type="button"
              onClick={onOpenContact}
              className="max-w-full truncate rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
              title="Open contact details"
            >
              {log.contact.name}
              {log.contact.company ? ` - ${log.contact.company}` : ""}
            </button>
          ) : (
            <span className="text-sm font-medium">Unknown contact</span>
          )}
          <Badge variant="outline" className={cn(WA_STATUS_META[log.status], "font-medium")}>
            {log.status}
          </Badge>
        </div>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="block w-full text-left"
          title={expanded ? "Click to collapse" : "Click to expand"}
        >
          <span
            className={cn(
              "text-xs leading-relaxed text-muted-foreground",
              expanded ? "whitespace-pre-wrap" : "line-clamp-2"
            )}
          >
            {log.message}
          </span>
        </button>
        {log.mediaUrl ? <WaMediaPreview url={log.mediaUrl} /> : null}
        {log.status === "FAILED" && log.error ? (
          <p className="text-xs text-red-600 dark:text-red-400" title={log.error}>
            {log.error.slice(0, 140)}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <span className="text-xs text-muted-foreground">{log.toPhone}</span>
          <span className="text-xs text-muted-foreground" aria-hidden="true">
            ·
          </span>
          <MemberAvatar name={log.sentBy?.name} color={log.sentBy?.color} size="xs" />
          <span className="text-xs text-muted-foreground">{timeAgo(log.createdAt)}</span>
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="h-8 w-8 shrink-0 border-emerald-200 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:border-emerald-500/30 dark:text-emerald-300 dark:hover:bg-emerald-500/10"
        aria-label="Open chat in WhatsApp"
        onClick={() => window.open(waLink(log.toPhone, log.message), "_blank", "noopener")}
      >
        <ExternalLink className="h-3.5 w-3.5" />
      </Button>
    </li>
  );
}

export function WhatsAppCenterView() {
  const { toast } = useToast();
  const waTarget = useCrmStore((s) => s.waTarget);
  const closeWhatsApp = useCrmStore((s) => s.closeWhatsApp);
  const openContact = useCrmStore((s) => s.openContact);
  const currentUserId = useCrmStore((s) => s.currentUserId);
  const dataVersion = useCrmStore((s) => s.dataVersion);
  const bumpDataVersion = useCrmStore((s) => s.bumpDataVersion);

  const contactsApi = useApi<Contact[]>("/api/contacts", [dataVersion]);
  const logsApi = useApi<WhatsAppLog[]>("/api/whatsapp?limit=200", [dataVersion]);
  const settingsApi = useApi<Settings>("/api/settings");

  const settings = settingsApi.data;
  const contacts = contactsApi.data ?? [];
  const logs = logsApi.data ?? [];

  const evolutionConnected = Boolean(
    settings?.evolutionApiUrl && settings.evolutionApiKey && settings.evolutionInstance
  );

  const [contactId, setContactId] = useState("");
  const [toPhone, setToPhone] = useState("");
  const [templateKey, setTemplateKey] = useState("default");
  const [message, setMessage] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const [aiGoal, setAiGoal] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [sending, setSending] = useState(false);

  const [filterContactId, setFilterContactId] = useState("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Bulk WhatsApp composer
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkStatuses, setBulkStatuses] = useState<string[]>([...BULK_STATUSES]);
  const [bulkMessage, setBulkMessage] = useState("");
  const [bulkMedia, setBulkMedia] = useState("");
  const [bulkMode, setBulkMode] = useState<AudienceMode>("filter");
  const [bulkIds, setBulkIds] = useState<string[]>([]);
  const [bulkSending, setBulkSending] = useState(false);

  // On mount + whenever a WhatsApp target is set elsewhere (e.g. "WhatsApp"
  // button on a lead row), open the compose dialog prefilled with the target.
  useEffect(() => {
    if (!waTarget) return;
    const t = setTimeout(() => {
      if (waTarget.contactId) setContactId(waTarget.contactId);
      if (waTarget.phone) setToPhone(waTarget.phone);
    }, 0);
    return () => clearTimeout(t);
  }, [waTarget]);

  const contactsWithPhone = useMemo(() => contacts.filter((c) => !!c.phone), [contacts]);
  const selectedContact = useMemo(
    () => contacts.find((c) => c.id === contactId) ?? null,
    [contacts, contactId]
  );

  // The lead may be outside the newest-500 list above - fetch it to know if it is muted
  const targetLead = useApi<Contact>(contactId && !selectedContact ? `/api/contacts/${contactId}` : null, [contactId]);
  const leadForCheck = selectedContact ?? targetLead.data ?? null;
  const mutedName = leadForCheck && isMuted(leadForCheck) ? leadForCheck.name : null;

  const sortedLogs = useMemo(
    () => [...logs].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [logs]
  );

  const filteredLogs = useMemo(
    () =>
      filterContactId === "all"
        ? sortedLogs
        : sortedLogs.filter((l) => l.contactId === filterContactId),
    [sortedLogs, filterContactId]
  );

  function handleContactChange(id: string) {
    if (id === "none") {
      setContactId("");
      return;
    }
    setContactId(id);
    const contact = contacts.find((c) => c.id === id);
    if (contact?.phone) setToPhone(contact.phone);
  }

  function templateText(key: string): string | null {
    if (key === "default" || key === "followup") {
      return settings?.waDefaultTemplate || FALLBACK_DEFAULT_TEMPLATE;
    }
    return WA_TEMPLATE_OPTIONS.find((opt) => opt.key === key)?.text ?? null;
  }

  function handleTemplateChange(key: string) {
    setTemplateKey(key);
    if (key === "custom") return;
    const text = templateText(key);
    if (text) setMessage(fillTemplate(text, selectedContact));
  }

  async function handleAiDraft() {
    if (!aiGoal.trim()) {
      toast({
        title: "Describe the goal first",
        description: "Tell the assistant what this message should achieve.",
      });
      return;
    }
    setAiLoading(true);
    try {
      const draft = await apiFetch<{ message: string }>("/api/ai/draft", {
        method: "POST",
        timeoutMs: AI_TIMEOUT_MS,
        body: JSON.stringify({
          channel: "whatsapp",
          contactId: contactId || undefined,
          goal: aiGoal.trim(),
        }),
      });
      setMessage(draft.message ?? "");
      toast({ title: "AI draft ready", description: "Message inserted - review and edit before sending." });
    } catch (e) {
      toast({
        title: "AI draft failed",
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setAiLoading(false);
    }
  }

  async function handleSend() {
    const phone = toPhone.trim();
    const text = message.trim();
    if (!phone || !text || sending || text.length > MESSAGE_LIMIT) return;
    setSending(true);
    try {
      const templateLabel = WA_TEMPLATE_OPTIONS.find((opt) => opt.key === templateKey)?.label;
      const resp = await apiFetch<WhatsAppLog & { waLink: string; viaApi: boolean; note: string }>(
        "/api/whatsapp",
        {
          method: "POST",
          body: JSON.stringify({
            toPhone: phone,
            message: text,
            mediaUrl: mediaUrl.trim() || undefined,
            template: templateKey === "custom" ? undefined : templateLabel,
            contactId: contactId || undefined,
            sentById: currentUserId || undefined,
          }),
        }
      );
      window.open(resp.waLink, "_blank", "noopener");
      toast({
        title: resp.viaApi ? "Delivered via Evolution API" : "WhatsApp opened",
        description: resp.note,
      });
      setMessage("");
      setMediaUrl("");
      setAiGoal("");
      setExpandedId(null);
      await logsApi.refetch();
      bumpDataVersion();
      closeWhatsApp();
    } catch (e) {
      toast({
        title: "Failed to send message",
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setSending(false);
    }
  }

  async function handleBulkSend() {
    const text = bulkMessage.trim();
    if (!text || bulkSending || !bulkCount || bulkCount > MAX_RECIPIENTS) return;
    setBulkSending(true);
    try {
      const resp = await apiFetch<{ id: string; total: number; note: string }>("/api/campaigns", {
        method: "POST",
        body: JSON.stringify({
          name: `Bulk WhatsApp - ${new Date().toLocaleString("en-IN")}`,
          channel: "WHATSAPP",
          body: text,
          mediaUrl: bulkMedia || undefined,
          // picked leads by id; All / Filter by status - the server applies
          // the same eligibility rules the on-screen count used
          audience:
            bulkMode === "selected"
              ? { contactIds: bulkIds }
              : { statuses: bulkMode === "all" ? SENDABLE_STATUSES : bulkStatuses },
        }),
      });
      toast({
        title: `Bulk WhatsApp started - ${resp.total} recipients`,
        description: resp.note,
      });
      setBulkOpen(false);
      setBulkMessage("");
      setBulkMedia("");
      setBulkIds([]);
      bumpDataVersion();
    } catch (e) {
      toast({
        title: "Could not start bulk WhatsApp",
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setBulkSending(false);
    }
  }

  // Count over ALL leads on the server (only while the dialog is open)
  const serverCount = useAudienceCount(
    "WHATSAPP",
    !bulkOpen || bulkMode === "selected" ? null : { statuses: bulkMode === "all" ? SENDABLE_STATUSES : bulkStatuses }
  );
  const bulkCount = bulkMode === "selected" ? bulkIds.length : serverCount; // null while counting

  const composeHandlers: ComposeHandlers = {
    contactId,
    selectedContact,
    mutedName,
    onContactChange: handleContactChange,
    toPhone,
    onToPhoneChange: setToPhone,
    templateKey,
    onTemplateChange: handleTemplateChange,
    message,
    onMessageChange: setMessage,
    mediaUrl,
    onMediaUrlChange: setMediaUrl,
    aiGoal,
    onAiGoalChange: setAiGoal,
    aiLoading,
    sending,
    onAiDraft: handleAiDraft,
    onSend: handleSend,
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader
        title="WhatsApp Outreach"
        description="Follow up with clients on WhatsApp - direct send via Evolution API or one-tap deep link"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="border-emerald-300 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:border-emerald-500/30 dark:text-emerald-300 dark:hover:bg-emerald-500/10"
              onClick={() => setBulkOpen(true)}
            >
              <Megaphone className="h-4 w-4" />
              Bulk WhatsApp
            </Button>
            {settingsApi.loading ? (
              <Skeleton className="h-6 w-40" />
            ) : evolutionConnected ? (
              <Badge className="border-transparent bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                <MessageCircle className="h-3 w-3" />
                Evolution API connected
              </Badge>
            ) : (
              <Badge variant="outline">Manual mode (wa.me links)</Badge>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-5">
        {/* LEFT: New message */}
        <Card className="gap-4 p-4 sm:gap-6 sm:p-6 lg:col-span-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <MessageCircle className="h-4 w-4 text-emerald-600" />
              New message
            </CardTitle>
            <CardDescription className="mt-1">
              Pick a contact or type a number, choose a template, then send.
            </CardDescription>
          </div>
          <ComposeFields idPrefix="card" contactsWithPhone={contactsWithPhone} handlers={composeHandlers} />
        </Card>

        {/* RIGHT: Message log */}
        <Card className="gap-4 p-4 sm:gap-6 sm:p-6 lg:col-span-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <MessageCircle className="h-4 w-4 text-teal-600" />
                Message log
              </CardTitle>
              <CardDescription className="mt-1">
                WhatsApp activity across your team, newest first.
              </CardDescription>
            </div>
            <Select value={filterContactId} onValueChange={setFilterContactId}>
              <SelectTrigger
                size="sm"
                className="w-full sm:w-[200px]"
                aria-label="Filter messages by contact"
              >
                <SelectValue placeholder="All contacts" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All contacts</SelectItem>
                {contacts.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            {logsApi.error && <p className="pb-2 text-sm text-rose-600">{logsApi.error}</p>}
            {logsApi.loading ? (
              <div className="space-y-3">
                {[0, 1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-16 w-full" />
                ))}
              </div>
            ) : filteredLogs.length === 0 ? (
              <EmptyState
                icon={MessageCircle}
                title="No WhatsApp messages yet"
                description="Send your first follow-up message - it will be logged here."
              />
            ) : (
              <ul className="scrollbar-slim max-h-[70vh] divide-y overflow-y-auto rounded-lg border">
                {filteredLogs.map((log) => (
                  <WhatsAppRow
                    key={log.id}
                    log={log}
                    expanded={expandedId === log.id}
                    onToggle={() => setExpandedId(expandedId === log.id ? null : log.id)}
                    onOpenContact={() => {
                      if (log.contactId) openContact(log.contactId);
                    }}
                  />
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>

      {/* Compose dialog: opened when arriving with a WhatsApp target set elsewhere */}
      <Dialog
        open={!!waTarget}
        onOpenChange={(open) => {
          if (!open) closeWhatsApp();
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>New WhatsApp message</DialogTitle>
            <DialogDescription>
              {waTarget?.name
                ? `Writing to ${waTarget.name}`
                : "Pick a contact or enter a phone number, then send."}
            </DialogDescription>
          </DialogHeader>
          <div className="scrollbar-slim max-h-[70vh] overflow-y-auto pr-1">
            <ComposeFields idPrefix="dialog" contactsWithPhone={contactsWithPhone} handlers={composeHandlers} />
          </div>
        </DialogContent>
      </Dialog>

      {/* Bulk WhatsApp dialog */}
      <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-emerald-600" />
              Bulk WhatsApp campaign
            </DialogTitle>
            <DialogDescription>
              One message to many leads. Sent through the humanized queue with a random 12-120s delay between each send so WhatsApp cannot detect a bot pattern.
            </DialogDescription>
          </DialogHeader>
          <div className="scrollbar-slim max-h-[70vh] space-y-4 overflow-y-auto pr-1">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>Audience</Label>
                <AudienceModeTabs value={bulkMode} onChange={setBulkMode} />
              </div>
              {bulkMode === "selected" && (
                <ContactPicker channel="WHATSAPP" selectedIds={bulkIds} onChange={setBulkIds} />
              )}
              {bulkMode === "filter" && (
              <div className="flex flex-wrap gap-1.5">
                {BULK_STATUSES.map((s) => {
                  const on = bulkStatuses.includes(s);
                  return (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        setBulkStatuses((prev) => (on ? prev.filter((x) => x !== s) : [...prev, s]))
                      }
                      className={cn(
                        "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                        on
                          ? "border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300"
                          : "bg-background text-muted-foreground hover:bg-accent"
                      )}
                    >
                      {STATUS_LABELS[s] ?? s}
                    </button>
                  );
                })}
              </div>
              )}
              <p className="text-xs text-muted-foreground">
                {bulkCount === null ? "Counting..." : `${bulkCount} lead${bulkCount === 1 ? "" : "s"} with a phone number will receive this message.`} Not-interested leads are always skipped automatically.
              </p>
              {(bulkCount ?? 0) > MAX_RECIPIENTS && (
                <p className="text-xs font-medium text-amber-600 dark:text-amber-400" role="alert">
                  Max {MAX_RECIPIENTS} leads per campaign (protects your number from a WhatsApp ban). Use Filter or Select contacts to send in smaller batches.
                </p>
              )}
            </div>

            <MediaPicker idPrefix="bulk-wa" label="Attach media (optional)" value={bulkMedia} onChange={setBulkMedia} />

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="bulk-wa-message">Message</Label>
                <span className={cn("text-xs tabular-nums", bulkMessage.length > MESSAGE_LIMIT ? "font-medium text-rose-600" : "text-muted-foreground")}>
                  {bulkMessage.length}/{MESSAGE_LIMIT}
                </span>
              </div>
              <Textarea
                id="bulk-wa-message"
                className="min-h-[120px] resize-y"
                placeholder="Hi {{name}}, sharing our latest catalog..."
                value={bulkMessage}
                onChange={(e) => setBulkMessage(e.target.value)}
              />
              <div className="flex flex-wrap gap-1.5">
                {["{{name}}", "{{company}}", "{{city}}", "{{machine}}"].map((v) => (
                  <button
                    key={v}
                    type="button"
                    className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    onClick={() => setBulkMessage((m) => `${m}${m && !m.endsWith(" ") ? " " : ""}${v}`)}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-lg border bg-emerald-50/50 p-3 text-xs text-muted-foreground dark:bg-emerald-500/5">
              <p className="flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-300">
                <Sparkles className="h-3.5 w-3.5" /> Anti-block protection active
              </p>
              <p className="mt-1">
                Messages leave one by one with a random 12-120 second human-like delay (configurable in Settings), variable-filled per lead, and never to not-interested leads.
              </p>
            </div>

            <Button
              type="button"
              className="w-full bg-emerald-600 text-white hover:bg-emerald-700"
              onClick={handleBulkSend}
              disabled={!bulkMessage.trim() || !bulkCount || bulkCount > MAX_RECIPIENTS || bulkSending}
            >
              {bulkSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {bulkSending ? "Starting..." : `Send to ${bulkCount ?? "..."} lead${bulkCount === 1 ? "" : "s"}`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
