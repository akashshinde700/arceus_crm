"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Mail, MailOpen, Megaphone, Paperclip, Send, Sparkles } from "lucide-react";

import { AttachmentPicker, type EmailAttachment } from "@/components/crm/MediaPicker";
import { EmptyState, MemberAvatar, PageHeader } from "@/components/crm/shared";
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
import { AI_TIMEOUT_MS, apiFetch, fillTemplate, timeAgo, useApi } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
import type { Contact, EmailLog } from "@/lib/types";
import { cn } from "@/lib/utils";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const AI_TONES = ["Professional", "Friendly", "Brief", "Urgent"] as const;

const BULK_STATUSES = ["NEW", "CONTACTED", "QUALIFIED", "CUSTOMER"] as const;

const STATUS_LABELS: Record<string, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  CUSTOMER: "Customer",
};

interface EmailTemplate {
  label: string;
  subject: string;
  body: string;
}

const EMAIL_TEMPLATES: EmailTemplate[] = [
  {
    label: "Intro",
    subject: "Introduction - how we can help {{company}}",
    body: "Hi {{name}},\n\nI am reaching out from the sales team. We work with businesses like {{company}} to keep leads, deals and follow-ups on track.\n\nWould you be open to a quick chat this week?\n\nBest regards,",
  },
  {
    label: "Follow-up",
    subject: "Following up on our conversation",
    body: "Hi {{name}},\n\nJust following up on my previous note. Let me know if you have any questions or if this is still relevant for {{company}}.\n\nHappy to share more details whenever convenient.\n\nBest regards,",
  },
  {
    label: "Proposal",
    subject: "Proposal for {{company}}",
    body: "Hi {{name}},\n\nPlease find the proposal for {{company}} covering scope, pricing and timelines. I have tailored it based on our last discussion.\n\nLet me know a good time to walk through it together.\n\nBest regards,",
  },
  {
    label: "Discount offer",
    subject: "Special pricing for {{company}}",
    body: "Hi {{name}},\n\nWe are running a limited-period offer for teams like {{company}}. I can extend a special discount if we can close this month.\n\nInterested? I will send the updated quote right away.\n\nBest regards,",
  },
  {
    label: "Re-engagement",
    subject: "It has been a while, {{name}}",
    body: "Hi {{name}},\n\nIt has been a while since we last spoke. If priorities at {{company}} have changed, I would love to restart the conversation and see how we can help.\n\nBest regards,",
  },
];

interface ComposeHandlers {
  contactId: string;
  selectedContact: Contact | null;
  onContactChange: (id: string) => void;
  toEmail: string;
  onToEmailChange: (v: string) => void;
  cc: string;
  onCcChange: (v: string) => void;
  subject: string;
  onSubjectChange: (v: string) => void;
  body: string;
  onBodyChange: (v: string) => void;
  attachments: EmailAttachment[];
  onAttachmentsChange: (files: EmailAttachment[]) => void;
  aiGoal: string;
  onAiGoalChange: (v: string) => void;
  aiTone: string;
  onAiToneChange: (v: string) => void;
  aiNotes: string;
  onAiNotesChange: (v: string) => void;
  aiLoading: boolean;
  sending: boolean;
  onAiDraft: () => void;
  onSend: () => void;
}

function ComposeFields({
  idPrefix,
  contactsWithEmail,
  handlers,
}: {
  idPrefix: string;
  contactsWithEmail: Contact[];
  handlers: ComposeHandlers;
}) {
  const {
    contactId,
    selectedContact,
    onContactChange,
    toEmail,
    onToEmailChange,
    cc,
    onCcChange,
    subject,
    onSubjectChange,
    body,
    onBodyChange,
    attachments,
    onAttachmentsChange,
    aiGoal,
    onAiGoalChange,
    aiTone,
    onAiToneChange,
    aiNotes,
    onAiNotesChange,
    aiLoading,
    sending,
    onAiDraft,
    onSend,
  } = handlers;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-to`}>Recipient email</Label>
          <Input
            id={`${idPrefix}-to`}
            type="email"
            placeholder="client@company.com"
            value={toEmail}
            onChange={(e) => onToEmailChange(e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-contact`}>Quick select contact</Label>
          <Select value={contactId || "none"} onValueChange={onContactChange}>
            <SelectTrigger
              id={`${idPrefix}-contact`}
              className="w-full"
              aria-label="Quick select contact"
            >
              <SelectValue placeholder="Choose a contact" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No contact (manual)</SelectItem>
              {contactsWithEmail.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name} - {c.company ?? "No company"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-cc`}>CC</Label>
        <Input
          id={`${idPrefix}-cc`}
          type="email"
          placeholder="manager@company.com (optional, comma separated)"
          value={cc}
          onChange={(e) => onCcChange(e.target.value)}
          autoComplete="off"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-subject`}>Subject</Label>
        <Input
          id={`${idPrefix}-subject`}
          placeholder="e.g. Proposal follow-up"
          value={subject}
          onChange={(e) => onSubjectChange(e.target.value)}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-body`}>Message</Label>
        <Textarea
          id={`${idPrefix}-body`}
          className="min-h-[220px] resize-y"
          placeholder="Write your email..."
          value={body}
          onChange={(e) => onBodyChange(e.target.value)}
        />
      </div>

      <AttachmentPicker idPrefix={`${idPrefix}-att`} value={attachments} onChange={onAttachmentsChange} />

      <div className="rounded-lg border bg-accent/40 p-3">
        <div className="flex items-center gap-2 pb-2">
          <Sparkles className="h-4 w-4 text-amber-600" />
          <span className="text-sm font-medium">AI Assistant</span>
        </div>
        <div className="space-y-3">
          <Input
            aria-label="Email goal"
            placeholder="What should this email achieve? e.g. follow up on proposal, share pricing, book a demo"
            value={aiGoal}
            onChange={(e) => onAiGoalChange(e.target.value)}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select value={aiTone} onValueChange={onAiToneChange}>
              <SelectTrigger className="w-full" aria-label="Tone">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {AI_TONES.map((tone) => (
                  <SelectItem key={tone} value={tone}>
                    {tone}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              aria-label="Extra context for AI, optional"
              placeholder="Notes (optional)"
              value={aiNotes}
              onChange={(e) => onAiNotesChange(e.target.value)}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-amber-300 text-amber-700 hover:bg-amber-50 hover:text-amber-800 dark:border-amber-500/30 dark:text-amber-300 dark:hover:bg-amber-500/10"
            onClick={onAiDraft}
            disabled={aiLoading}
          >
            {aiLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {aiLoading ? "Writing..." : "Write with AI"}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">Quick templates:</span>
        {EMAIL_TEMPLATES.map((tpl) => (
          <Button
            key={tpl.label}
            type="button"
            variant="outline"
            size="sm"
            className="h-7 rounded-full px-3 text-xs"
            onClick={() => {
              onSubjectChange(fillTemplate(tpl.subject, selectedContact));
              onBodyChange(fillTemplate(tpl.body, selectedContact));
            }}
          >
            {tpl.label}
          </Button>
        ))}
      </div>

      <p className="text-xs text-muted-foreground">
        Your signature from Settings is added automatically.
      </p>

      <div className="flex justify-end">
        <Button
          type="button"
          className="bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-600 dark:hover:bg-amber-700"
          onClick={onSend}
          disabled={!toEmail.trim() || !subject.trim() || !body.trim() || sending}
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
          {sending ? "Sending..." : "Send Email"}
        </Button>
      </div>
    </div>
  );
}

function DeliveryBadge({ status, error }: { status: string; error?: string | null }) {
  if (status === "FAILED") {
    return (
      <span
        className="inline-flex cursor-help items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-600 dark:bg-rose-500/10 dark:text-rose-300"
        title={error || "SMTP delivery failed"}
      >
        <AlertTriangle className="h-3 w-3" />
        Failed
      </span>
    );
  }
  if (status === "SIMULATED") {
    return (
      <span
        className="inline-flex cursor-help items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:bg-amber-500/10 dark:text-amber-300"
        title="Logged in demo mode - configure SMTP in Settings for real delivery"
      >
        Demo
      </span>
    );
  }
  return (
    <span
      className="inline-flex cursor-help items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300"
      title="Delivered via SMTP"
    >
      <CheckCircle2 className="h-3 w-3" />
      Delivered
    </span>
  );
}

function EmailRow({
  log,
  expanded,
  onToggle,
  onOpenContact,
}: {
  log: EmailLog;
  expanded: boolean;
  onToggle: () => void;
  onOpenContact: () => void;
}) {
  return (
    <li className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:gap-3 sm:p-4">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300">
        <Mail className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="truncate text-sm font-medium">
            {log.subject || "(no subject)"}
          </span>
          <span className="truncate text-xs text-muted-foreground">to {log.toEmail}</span>
          {log.cc && <span className="truncate text-xs text-muted-foreground">cc {log.cc}</span>}
          <DeliveryBadge status={log.status} error={log.error} />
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
            {log.body}
          </span>
        </button>
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <MemberAvatar name={log.sentBy?.name} color={log.sentBy?.color} size="xs" />
          <span className="text-xs text-muted-foreground">{log.sentBy?.name ?? "Team"}</span>
          <span className="text-xs text-muted-foreground">{timeAgo(log.createdAt)}</span>
          {(() => {
            let count = 0;
            try {
              const parsed = log.attachments ? JSON.parse(log.attachments) : [];
              count = Array.isArray(parsed) ? parsed.length : 0;
            } catch {
              count = 0;
            }
            return count > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                <Paperclip className="h-3 w-3" />
                {count} attachment{count > 1 ? "s" : ""}
              </span>
            ) : null;
          })()}
          {log.contact && log.contactId && (
            <button
              type="button"
              onClick={onOpenContact}
              className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              title="Open contact details"
            >
              {log.contact.company || log.contact.name}
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

export function EmailCenterView() {
  const { toast } = useToast();
  const emailTarget = useCrmStore((s) => s.emailTarget);
  const closeComposeEmail = useCrmStore((s) => s.closeComposeEmail);
  const openContact = useCrmStore((s) => s.openContact);
  const currentUserId = useCrmStore((s) => s.currentUserId);
  const dataVersion = useCrmStore((s) => s.dataVersion);
  const bumpDataVersion = useCrmStore((s) => s.bumpDataVersion);

  const contactsApi = useApi<Contact[]>("/api/contacts", [dataVersion]);
  const emailsApi = useApi<EmailLog[]>("/api/emails?limit=200", [dataVersion]);

  const contacts = contactsApi.data ?? [];
  const emailLogs = emailsApi.data ?? [];

  const [contactId, setContactId] = useState("");
  const [toEmail, setToEmail] = useState("");
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [attachments, setAttachments] = useState<EmailAttachment[]>([]);
  const [aiGoal, setAiGoal] = useState("");
  const [aiTone, setAiTone] = useState<string>("Professional");
  const [aiNotes, setAiNotes] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [sending, setSending] = useState(false);

  // Bulk email composer
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkStatuses, setBulkStatuses] = useState<string[]>([...BULK_STATUSES]);
  const [bulkSubject, setBulkSubject] = useState("");
  const [bulkBody, setBulkBody] = useState("");
  const [bulkAttachments, setBulkAttachments] = useState<EmailAttachment[]>([]);
  const [bulkSending, setBulkSending] = useState(false);

  const [filterContactId, setFilterContactId] = useState("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // On mount + whenever an email target is set elsewhere (e.g. "Email" button
  // on a lead row), open the compose dialog prefilled with the target.
  useEffect(() => {
    if (!emailTarget) return;
    const t = setTimeout(() => {
      if (emailTarget.email) setToEmail(emailTarget.email);
      if (emailTarget.contactId) setContactId(emailTarget.contactId);
    }, 0);
    return () => clearTimeout(t);
  }, [emailTarget]);

  const contactsWithEmail = useMemo(() => contacts.filter((c) => !!c.email), [contacts]);

  const sortedLogs = useMemo(
    () => [...emailLogs].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [emailLogs]
  );

  const filteredLogs = useMemo(
    () =>
      filterContactId === "all"
        ? sortedLogs
        : sortedLogs.filter((l) => l.contactId === filterContactId),
    [sortedLogs, filterContactId]
  );

  const sentThisWeek = useMemo(
    () => emailLogs.filter((l) => Date.now() - new Date(l.createdAt).getTime() < WEEK_MS).length,
    [emailLogs]
  );

  function handleContactChange(id: string) {
    if (id === "none") {
      setContactId("");
      return;
    }
    setContactId(id);
    const contact = contacts.find((c) => c.id === id);
    if (contact?.email) setToEmail(contact.email);
  }

  async function handleAiDraft() {
    if (!aiGoal.trim()) {
      toast({
        title: "Describe the goal first",
        description: "Tell the assistant what this email should achieve.",
      });
      return;
    }
    setAiLoading(true);
    try {
      const selected = contacts.find((c) => c.id === contactId) ?? null;
      const draft = await apiFetch<{ subject: string; body: string }>("/api/ai/draft", {
        method: "POST",
        timeoutMs: AI_TIMEOUT_MS,
        body: JSON.stringify({
          channel: "email",
          contactId: contactId || undefined,
          goal: aiGoal.trim(),
          tone: aiTone,
          extra: aiNotes.trim() || undefined,
        }),
      });
      setSubject(fillTemplate(draft.subject ?? "", selected));
      setBody(fillTemplate(draft.body ?? "", selected));
      toast({ title: "AI draft ready", description: "Draft inserted into the compose form - review and edit before sending." });
    } catch (e) {
      toast({
        title: "AI draft failed",
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setAiLoading(false);
    }
  }

  function clearComposedMessage() {
    setSubject("");
    setBody("");
    setCc("");
    setAttachments([]);
    setAiGoal("");
    setAiNotes("");
    setExpandedId(null);
  }

  async function handleSend() {
    if (!toEmail.trim() || !subject.trim() || !body.trim() || sending) return;
    setSending(true);
    try {
      const res = await apiFetch<EmailLog & { delivered?: boolean; error?: string | null }>("/api/emails", {
        method: "POST",
        body: JSON.stringify({
          toEmail: toEmail.trim(),
          cc: cc.trim() || undefined,
          subject: subject.trim(),
          body,
          attachments: attachments.length ? attachments : undefined,
          contactId: contactId || undefined,
          sentById: currentUserId || undefined,
        }),
      });
      toast({
        title: res.delivered ? "Email delivered" : "Email logged (demo mode)",
        description: res.delivered
          ? `Delivered to ${toEmail.trim()} via SMTP.`
          : "Saved in the outbox. Configure SMTP in Settings for real delivery.",
      });
      clearComposedMessage();
      await emailsApi.refetch();
      bumpDataVersion();
      closeComposeEmail();
    } catch (e) {
      toast({
        title: "Failed to send email",
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setSending(false);
    }
  }

  async function handleBulkSend() {
    if (!bulkSubject.trim() || !bulkBody.trim() || bulkSending || bulkStatuses.length === 0) return;
    setBulkSending(true);
    try {
      const resp = await apiFetch<{ total: number; note: string }>("/api/campaigns", {
        method: "POST",
        body: JSON.stringify({
          name: `Bulk Email - ${new Date().toLocaleString("en-IN")}`,
          channel: "EMAIL",
          subject: bulkSubject.trim(),
          body: bulkBody.trim(),
          attachments: bulkAttachments.length ? bulkAttachments : undefined,
          audience: { statuses: bulkStatuses },
        }),
      });
      toast({
        title: `Bulk email started - ${resp.total} recipients`,
        description: resp.note,
      });
      setBulkOpen(false);
      setBulkSubject("");
      setBulkBody("");
      setBulkAttachments([]);
      bumpDataVersion();
    } catch (e) {
      toast({
        title: "Could not start bulk email",
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setBulkSending(false);
    }
  }

  const bulkAudience = useMemo(
    () => contacts.filter((c) => c.email && !c.doNotContact && c.status !== "LOST" && bulkStatuses.includes(c.status)),
    [contacts, bulkStatuses]
  );

  const composeHandlers: ComposeHandlers = {
    contactId,
    selectedContact: contacts.find((c) => c.id === contactId) ?? null,
    onContactChange: handleContactChange,
    toEmail,
    onToEmailChange: setToEmail,
    cc,
    onCcChange: setCc,
    subject,
    onSubjectChange: setSubject,
    body,
    onBodyChange: setBody,
    attachments,
    onAttachmentsChange: setAttachments,
    aiGoal,
    onAiGoalChange: setAiGoal,
    aiTone,
    onAiToneChange: setAiTone,
    aiNotes,
    onAiNotesChange: setAiNotes,
    aiLoading,
    sending,
    onAiDraft: handleAiDraft,
    onSend: handleSend,
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader
        title="Email Outreach"
        description="Send follow-up emails to your clients - AI can draft them for you"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="border-amber-300 text-amber-700 hover:bg-amber-50 hover:text-amber-800 dark:border-amber-500/30 dark:text-amber-300 dark:hover:bg-amber-500/10"
              onClick={() => setBulkOpen(true)}
            >
              <Megaphone className="h-4 w-4" />
              Bulk email
            </Button>
            <Badge
              variant="outline"
              className="gap-1.5 border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
            >
              <Mail className="h-3 w-3" />
              {sentThisWeek} sent this week
            </Badge>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-5">
        {/* LEFT: Compose */}
        <Card className="gap-4 p-4 sm:gap-6 sm:p-6 lg:col-span-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-amber-600" />
              Compose
            </CardTitle>
            <CardDescription className="mt-1">
              Pick a recipient, write or generate the message, then send.
            </CardDescription>
          </div>
          <ComposeFields idPrefix="card" contactsWithEmail={contactsWithEmail} handlers={composeHandlers} />
        </Card>

        {/* RIGHT: Sent history */}
        <Card className="gap-4 p-4 sm:gap-6 sm:p-6 lg:col-span-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <MailOpen className="h-4 w-4 text-teal-600" />
                Sent history
              </CardTitle>
              <CardDescription className="mt-1">
                Emails sent by your team, newest first.
              </CardDescription>
            </div>
            <Select value={filterContactId} onValueChange={setFilterContactId}>
              <SelectTrigger
                size="sm"
                className="w-full sm:w-[200px]"
                aria-label="Filter emails by contact"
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
            {emailsApi.error && (
              <p className="pb-2 text-sm text-rose-600">{emailsApi.error}</p>
            )}
            {emailsApi.loading ? (
              <div className="space-y-3">
                {[0, 1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-20 w-full" />
                ))}
              </div>
            ) : filteredLogs.length === 0 ? (
              <EmptyState
                icon={Mail}
                title="No emails sent yet"
                description="Compose your first follow-up email - it will show up here."
              />
            ) : (
              <ul className="scrollbar-slim max-h-[70vh] divide-y overflow-y-auto rounded-lg border">
                {filteredLogs.map((log) => (
                  <EmailRow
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

      {/* Compose dialog: opened when arriving with an email target set elsewhere */}
      <Dialog
        open={!!emailTarget}
        onOpenChange={(open) => {
          if (!open) closeComposeEmail();
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Compose email</DialogTitle>
            <DialogDescription>
              {emailTarget?.name
                ? `Writing to ${emailTarget.name}`
                : "Write your email - your signature is added automatically."}
            </DialogDescription>
          </DialogHeader>
          <div className="scrollbar-slim max-h-[70vh] overflow-y-auto pr-1">
            <ComposeFields idPrefix="dialog" contactsWithEmail={contactsWithEmail} handlers={composeHandlers} />
          </div>
        </DialogContent>
      </Dialog>

      {/* Bulk email dialog */}
      <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-amber-600" />
              Bulk email campaign
            </DialogTitle>
            <DialogDescription>
              One email to many leads with attachments. Sent through the humanized queue with a random 3-10s delay between each send to stay out of spam filters.
            </DialogDescription>
          </DialogHeader>
          <div className="scrollbar-slim max-h-[70vh] space-y-4 overflow-y-auto pr-1">
            <div className="space-y-1.5">
              <Label>Audience</Label>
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
                          ? "border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300"
                          : "bg-background text-muted-foreground hover:bg-accent"
                      )}
                    >
                      {STATUS_LABELS[s] ?? s}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                {bulkAudience.length} lead{bulkAudience.length === 1 ? "" : "s"} with an email address will receive this. Not-interested leads are always skipped automatically.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bulk-email-subject">Subject</Label>
              <Input
                id="bulk-email-subject"
                placeholder="e.g. Arceus India machinery catalog for {{company}}"
                value={bulkSubject}
                onChange={(e) => setBulkSubject(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bulk-email-body">Message</Label>
              <Textarea
                id="bulk-email-body"
                className="min-h-[120px] resize-y"
                placeholder="Hi {{name}}, sharing our latest catalog..."
                value={bulkBody}
                onChange={(e) => setBulkBody(e.target.value)}
              />
              <div className="flex flex-wrap gap-1.5">
                {["{{name}}", "{{company}}", "{{city}}", "{{machine}}"].map((v) => (
                  <button
                    key={v}
                    type="button"
                    className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    onClick={() => setBulkBody((m) => `${m}${m && !m.endsWith(" ") ? " " : ""}${v}`)}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>

            <AttachmentPicker idPrefix="bulk-email-att" value={bulkAttachments} onChange={setBulkAttachments} />

            <Button
              type="button"
              className="w-full bg-amber-600 text-white hover:bg-amber-700"
              onClick={handleBulkSend}
              disabled={!bulkSubject.trim() || !bulkBody.trim() || bulkStatuses.length === 0 || bulkAudience.length === 0 || bulkSending}
            >
              {bulkSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {bulkSending ? "Starting..." : `Send to ${bulkAudience.length} lead${bulkAudience.length === 1 ? "" : "s"}`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
