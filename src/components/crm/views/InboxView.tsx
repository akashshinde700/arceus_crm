"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Bot,
  Check,
  CheckCheck,
  CheckCircle2,
  FileText,
  FlaskConical,
  Inbox as InboxIcon,
  Loader2,
  Mail,
  MessageCircle,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

import { MediaPicker } from "@/components/crm/MediaPicker";
import { ContactAvatar, EmptyState, MemberAvatar } from "@/components/crm/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { AI_TIMEOUT_MS, apiFetch, timeAgo, useApi } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
import type { AutoReplyRule, ChatMessage, Contact, Conversation, TeamMember } from "@/lib/types";
import { cn } from "@/lib/utils";

/* ------------------------------- API shapes ------------------------------- */

type ConversationDetail = Conversation & { messages: ChatMessage[] };

interface ConversationsResponse {
  conversations: Conversation[];
  unreadTotal: number;
}

interface AutoReplyEngine {
  autoReplyEnabled: boolean;
  autoReplyAiEnabled: boolean;
  businessHoursEnabled?: boolean;
  businessHoursStart?: number;
  businessHoursEnd?: number;
  autoReplyCooldownMin?: number;
}

interface RulesResponse {
  rules: AutoReplyRule[];
  engine: AutoReplyEngine | null;
}

interface SendResponse {
  message: ChatMessage;
  status: string;
  error: string | null;
}

interface SuggestResponse {
  suggestion: string;
  provider: string;
}

type SimulateMode = "RULE" | "RULE_AI" | "GREETING" | "AWAY" | "AI" | "SUPPRESSED" | "COOLDOWN" | "DISABLED" | "NONE";

interface SimulateResponse {
  conversationId: string;
  contactId: string;
  replied: boolean;
  mode: string;
  reply?: string;
  ruleName?: string;
}

interface TestResponse {
  matched: boolean;
  rule?: { id: string; name: string; priority: number; aiEnhance: boolean } | null;
  replyPreview?: string | null;
  fallback?: string | null;
}

type StatusFilter = "OPEN" | "RESOLVED" | "ALL";
type ChannelFilter = "ALL" | "WHATSAPP" | "EMAIL";

/* -------------------------------- constants ------------------------------- */

const CHANNEL_BADGE_CLS: Record<string, string> = {
  WHATSAPP: "border-transparent bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  EMAIL: "border-transparent bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
};

const MATCH_TYPE_LABEL: Record<string, string> = {
  CONTAINS_ANY: "Any keyword",
  CONTAINS_ALL: "All keywords",
  REGEX: "Regex",
};

const RULE_CHANNEL_LABEL: Record<string, string> = {
  ALL: "All",
  WHATSAPP: "WhatsApp",
  EMAIL: "Email",
};

const IMAGE_URL_RE = /\.(png|jpe?g|gif|webp|avif|svg|bmp)(\?.*)?$/i;

/* --------------------------------- helpers -------------------------------- */

function isImageMedia(msg: Pick<ChatMessage, "mediaUrl" | "mediaMime">): boolean {
  if (msg.mediaMime && msg.mediaMime.toLowerCase().startsWith("image")) return true;
  return Boolean(msg.mediaUrl && IMAGE_URL_RE.test(msg.mediaUrl));
}

function msgTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
}

function channelLabel(channel: string): string {
  return channel === "EMAIL" ? "Email" : "WhatsApp";
}

function keywordsOf(rule: AutoReplyRule): string[] {
  return rule.keywords
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}

function simulateResultCopy(mode: string, ruleName?: string, reply?: string): { title: string; description: string } {
  switch (mode) {
    case "RULE":
    case "RULE_AI":
      return { title: `Auto-reply sent via "${ruleName ?? "rule"}"`, description: reply ? reply.slice(0, 140) : "The matched keyword rule answered the customer." };
    case "GREETING":
      return { title: "Greeting auto-reply sent", description: "The first-touch greeting answered this message." };
    case "AWAY":
      return { title: "Away auto-reply sent", description: "Outside business hours, the away message was sent." };
    case "AI":
      return { title: "AI receptionist replied", description: reply ? reply.slice(0, 140) : "No keyword rule matched, so the AI answered." };
    case "SUPPRESSED":
      return { title: "Lead suppressed", description: "No auto-reply was sent - this lead is marked do-not-contact." };
    case "COOLDOWN":
      return { title: "Customer message logged", description: "Cooldown active - no auto-reply was sent for this thread." };
    case "DISABLED":
      return { title: "Auto-reply engine is off", description: "Enable auto-replies in Settings to let the engine answer." };
    default:
      return { title: "Customer message simulated", description: "No auto-reply fired - check your rules and settings." };
  }
}

/* ------------------------------ tiny components ---------------------------- */

function ChannelIcon({ channel, className }: { channel: string; className?: string }) {
  if (channel === "WHATSAPP") {
    return <MessageCircle className={cn("h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400", className)} />;
  }
  return <Mail className={cn("h-3.5 w-3.5 text-amber-600 dark:text-amber-400", className)} />;
}

function MessageBubble({ msg }: { msg: ChatMessage }) {
  const isOut = msg.direction === "OUT";
  const isAuto = isOut && (msg.author === "ai:receptionist" || msg.author === "system" || msg.viaAi);
  const image = isImageMedia(msg);
  const metaCls = isOut ? "text-primary-foreground/70" : "text-muted-foreground";

  return (
    <div className={cn("flex", isOut ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-sm",
          isOut ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm border bg-muted",
          msg.status === "FAILED" && "ring-1 ring-rose-300 dark:ring-rose-500/50"
        )}
      >
        {isAuto && (
          <p className={cn("mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide", isOut ? "text-primary-foreground/70" : "text-violet-600 dark:text-violet-300")}>
            <Bot className="h-3 w-3" />
            Auto-reply
          </p>
        )}
        {msg.subject ? <p className="mb-1 text-xs font-medium opacity-80">{msg.subject}</p> : null}
        {msg.body ? <p className="whitespace-pre-wrap break-words">{msg.body}</p> : null}
        {image && msg.mediaUrl ? (
          <img src={msg.mediaUrl} alt={msg.mediaName || "attachment"} className="mt-1.5 max-h-48 max-w-full rounded-lg" />
        ) : null}
        {!image && msg.mediaUrl ? (
          <a
            href={msg.mediaUrl}
            target="_blank"
            rel="noreferrer"
            className={cn(
              "mt-1.5 inline-flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors",
              isOut ? "border-primary-foreground/30 hover:bg-primary-foreground/10" : "border-border bg-background hover:bg-accent"
            )}
          >
            <FileText className="h-3.5 w-3.5" />
            <span className="max-w-[180px] truncate">{msg.mediaName || "attachment"}</span>
          </a>
        ) : null}
        {msg.status === "FAILED" && msg.error ? (
          <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">{msg.error}</p>
        ) : null}
        <div className={cn("mt-1 flex flex-wrap items-center gap-1.5 text-[10px]", metaCls)}>
          {msg.status === "FAILED" ? (
            <span title={msg.error || "Failed"} className="inline-flex">
              <X className="h-3 w-3 text-rose-500" />
            </span>
          ) : msg.status === "SENT" ? (
            <CheckCheck className="h-3 w-3" />
          ) : (
            <Check className="h-3 w-3" />
          )}
          {msg.viaAi ? (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 rounded px-1 font-medium",
                isOut ? "bg-primary-foreground/15 text-primary-foreground" : "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300"
              )}
            >
              <Bot className="h-2.5 w-2.5" />
              AI
            </span>
          ) : null}
          {msg.viaRule ? (
            <span className={cn("inline-flex max-w-[140px] items-center truncate rounded px-1 font-medium", isOut ? "bg-primary-foreground/15" : "bg-background/80 text-muted-foreground")}>
              {msg.viaRule}
            </span>
          ) : null}
          <span className="tabular-nums">{msgTime(msg.createdAt)}</span>
        </div>
      </div>
    </div>
  );
}

interface RuleFormState {
  name: string;
  channel: string;
  matchType: string;
  keywords: string;
  replyText: string;
  mediaUrl: string;
  priority: string;
  aiEnhance: boolean;
  enabled: boolean;
}

const EMPTY_RULE_FORM: RuleFormState = {
  name: "",
  channel: "ALL",
  matchType: "CONTAINS_ANY",
  keywords: "",
  replyText: "",
  mediaUrl: "",
  priority: "1",
  aiEnhance: false,
  enabled: true,
};

/* --------------------------------- main view ------------------------------- */

export function InboxView() {
  const { toast } = useToast();
  const dataVersion = useCrmStore((s) => s.dataVersion);
  const openContact = useCrmStore((s) => s.openContact);
  const setView = useCrmStore((s) => s.setView);
  const bumpDataVersion = useCrmStore((s) => s.bumpDataVersion);

  /* ------- filters + list ------- */
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("OPEN");
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");

  const listUrl = useMemo(() => {
    const params = new URLSearchParams({ status: statusFilter, channel: channelFilter });
    if (q.trim()) params.set("q", q.trim());
    return `/api/conversations?${params.toString()}`;
  }, [statusFilter, channelFilter, q]);

  const listApi = useApi<ConversationsResponse>(listUrl, [dataVersion]);
  const refetchList = listApi.refetch;
  const conversations = useMemo(() => listApi.data?.conversations ?? [], [listApi.data]);
  const unreadTotal = listApi.data?.unreadTotal ?? 0;
  const openCount = useMemo(() => conversations.filter((c) => c.status === "OPEN").length, [conversations]);

  // Debounced search (300ms)
  useEffect(() => {
    const t = setTimeout(() => setQ(searchInput), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Poll the conversation list every 15s
  useEffect(() => {
    const t = setInterval(() => {
      void refetchList();
    }, 15000);
    return () => clearInterval(t);
  }, [refetchList]);

  /* ------- selected thread ------- */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  const [thread, setThread] = useState<ConversationDetail | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const messages = useMemo(() => thread?.messages ?? [], [thread]);

  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    return () => {
      timersRef.current.forEach(clearTimeout);
    };
  }, []);
  const later = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(() => {
      timersRef.current = timersRef.current.filter((x) => x !== t);
      fn();
    }, ms);
    timersRef.current.push(t);
  }, []);

  const refreshThread = useCallback(async (id: string) => {
    try {
      const detail = await apiFetch<ConversationDetail>(`/api/conversations/${id}`);
      if (selectedIdRef.current === id) setThread(detail);
    } catch {
      // keep previous thread content; the poll will retry
    }
  }, []);

  /* ------- composer & AI suggestion state (declared before thread loader) ------- */
  const [draft, setDraft] = useState("");
  const [outMedia, setOutMedia] = useState("");
  const [sending, setSending] = useState(false);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [suggestProvider, setSuggestProvider] = useState("");
  const [suggesting, setSuggesting] = useState(false);
  const [instruction, setInstruction] = useState("");

  // Load thread when the selection changes
  useEffect(() => {
    const t = setTimeout(() => {
      if (!selectedId) {
        setThread(null);
        setThreadLoading(false);
        setDraft("");
        setOutMedia("");
        setSuggestion(null);
        setInstruction("");
        return;
      }
      setThreadLoading(true);
      setDraft("");
      setOutMedia("");
      setSuggestion(null);
      setInstruction("");
      void (async () => {
        try {
          const detail = await apiFetch<ConversationDetail>(`/api/conversations/${selectedId}`);
          if (selectedIdRef.current === selectedId) setThread(detail);
        } catch (e) {
          toast({ title: "Could not load conversation", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
        } finally {
          if (selectedIdRef.current === selectedId) setThreadLoading(false);
        }
      })();
    }, 0);
    return () => clearTimeout(t);
  }, [selectedId, toast]);

  // Poll the open thread every 10s (webhooks + auto-replies land live)
  useEffect(() => {
    if (!selectedId) return;
    const t = setInterval(() => {
      void refreshThread(selectedId);
    }, 10000);
    return () => clearInterval(t);
  }, [selectedId, refreshThread]);

  const selectConversation = useCallback(
    (c: Conversation) => {
      setSelectedId(c.id);
      if (c.unread > 0) {
        void apiFetch<Conversation>(`/api/conversations/${c.id}`, {
          method: "PATCH",
          body: JSON.stringify({ unread: 0 }),
        })
          .then(() => refetchList())
          .catch(() => undefined);
      }
    },
    [refetchList]
  );

  /* ------- composer ------- */

  const sendMessage = useCallback(async () => {
    const id = selectedIdRef.current;
    if (!id) return;
    const text = draft.trim();
    const media = outMedia.trim();
    if ((!text && !media) || sending) return;
    setSending(true);
    const optimistic: ChatMessage = {
      id: `tmp-${Date.now()}`,
      conversationId: id,
      direction: "OUT",
      author: "agent",
      body: text,
      mediaUrl: media || null,
      mediaMime: null,
      mediaName: null,
      subject: null,
      status: "SENT",
      error: null,
      viaAi: false,
      viaRule: null,
      createdAt: new Date().toISOString(),
    };
    setThread((prev) => (prev && prev.id === id ? { ...prev, messages: [...(prev.messages ?? []), optimistic] } : prev));
    try {
      await apiFetch<SendResponse>(`/api/conversations/${id}`, {
        method: "POST",
        body: JSON.stringify({ body: text, ...(media ? { mediaUrl: media } : {}) }),
      });
      setDraft("");
      setOutMedia("");
      later(() => {
        const current = selectedIdRef.current;
        if (current) void refreshThread(current);
      }, 800);
      bumpDataVersion();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not send the message";
      const suppressed = msg.toLowerCase().includes("suppress");
      toast({
        title: suppressed ? "Lead suppressed" : "Message failed to send",
        description: msg,
        variant: "destructive",
      });
      // keep polling so the FAILED log entry becomes visible
      later(() => {
        const current = selectedIdRef.current;
        if (current) void refreshThread(current);
      }, 800);
    } finally {
      setSending(false);
    }
  }, [draft, outMedia, sending, refreshThread, later, bumpDataVersion, toast]);

  /* ------- AI suggestion ------- */

  const askSuggestion = useCallback(async () => {
    const id = selectedIdRef.current;
    if (!id || suggesting) return;
    setSuggesting(true);
    try {
      const res = await apiFetch<SuggestResponse>(`/api/conversations/${id}/suggest`, {
        method: "POST",
        timeoutMs: AI_TIMEOUT_MS,
        body: JSON.stringify(instruction.trim() ? { instruction: instruction.trim() } : {}),
      });
      setSuggestion(res.suggestion);
      setSuggestProvider(res.provider);
    } catch (e) {
      toast({ title: "AI draft unavailable", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setSuggesting(false);
    }
  }, [instruction, suggesting, toast]);

  /* ------- simulate customer reply ------- */
  const [simOpen, setSimOpen] = useState(false);
  const [simText, setSimText] = useState("");
  const [simulating, setSimulating] = useState(false);

  const simulateReply = useCallback(async () => {
    const id = selectedIdRef.current;
    const text = simText.trim();
    if (!id || !text || simulating) return;
    setSimulating(true);
    try {
      const res = await apiFetch<SimulateResponse>(`/api/conversations/${id}/simulate`, {
        method: "POST",
        timeoutMs: AI_TIMEOUT_MS,
        body: JSON.stringify({ body: text }),
      });
      setSimOpen(false);
      setSimText("");
      const copy = simulateResultCopy(res.mode, res.ruleName, res.reply);
      toast({ title: copy.title, description: copy.description });
      later(() => {
        void refreshThread(id);
        void refetchList();
      }, 1500);
      later(() => {
        void refreshThread(id);
        void refetchList();
      }, 13000);
    } catch (e) {
      toast({ title: "Simulation failed", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setSimulating(false);
    }
  }, [simText, simulating, refreshThread, refetchList, later, toast]);

  /* ------- resolve / reopen / assign ------- */
  const [togglingStatus, setTogglingStatus] = useState(false);

  const toggleStatus = useCallback(async () => {
    const id = selectedIdRef.current;
    if (!id || !thread || togglingStatus) return;
    const next = thread.status === "OPEN" ? "RESOLVED" : "OPEN";
    setTogglingStatus(true);
    try {
      const updated = await apiFetch<Conversation>(`/api/conversations/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: next }),
      });
      setThread((prev) => (prev && prev.id === updated.id ? { ...prev, status: updated.status } : prev));
      toast({ title: next === "RESOLVED" ? "Conversation resolved" : "Conversation reopened" });
      await refetchList();
    } catch (e) {
      toast({ title: "Could not update status", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setTogglingStatus(false);
    }
  }, [thread, togglingStatus, refetchList, toast]);

  const teamApi = useApi<TeamMember[]>("/api/team", []);
  const team = useMemo(() => teamApi.data ?? [], [teamApi.data]);

  const [assigning, setAssigning] = useState(false);
  const assignTo = useCallback(
    async (value: string) => {
      const id = selectedIdRef.current;
      if (!id || assigning) return;
      const assignedToId = value === "unassigned" ? null : value;
      setAssigning(true);
      try {
        const updated = await apiFetch<Conversation>(`/api/conversations/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ assignedToId }),
        });
        setThread((prev) =>
          prev && prev.id === updated.id ? { ...prev, assignedToId: updated.assignedToId, assignedTo: updated.assignedTo } : prev
        );
        await refetchList();
      } catch (e) {
        toast({ title: "Could not reassign", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
      } finally {
        setAssigning(false);
      }
    },
    [assigning, refetchList, toast]
  );

  /* ------- auto-scroll ------- */
  const scrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, threadLoading, selectedId]);

  /* ------- auto-reply rules dialog ------- */
  const [rulesOpen, setRulesOpen] = useState(false);
  const isAdmin = useCrmStore((s) => s.isAdmin); // auto-reply rules are admin-only (API enforces it)
  const [rulesVersion, setRulesVersion] = useState(0);
  const rulesApi = useApi<RulesResponse>(rulesOpen ? "/api/auto-replies" : null, [rulesOpen, rulesVersion]);
  const rules = useMemo(() => rulesApi.data?.rules ?? [], [rulesApi.data]);
  const engine = rulesApi.data?.engine ?? null;

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<AutoReplyRule | null>(null);
  const [form, setForm] = useState<RuleFormState>(EMPTY_RULE_FORM);
  const [savingRule, setSavingRule] = useState(false);

  const openEditor = useCallback((rule?: AutoReplyRule) => {
    if (rule) {
      setEditing(rule);
      setForm({
        name: rule.name,
        channel: rule.channel,
        matchType: rule.matchType,
        keywords: rule.keywords,
        replyText: rule.replyText,
        mediaUrl: rule.mediaUrl ?? "",
        priority: String(rule.priority),
        aiEnhance: rule.aiEnhance,
        enabled: rule.enabled,
      });
    } else {
      setEditing(null);
      setForm(EMPTY_RULE_FORM);
    }
    setEditorOpen(true);
  }, []);

  const saveRule = useCallback(async () => {
    if (!form.name.trim() || !form.replyText.trim()) {
      toast({ title: "Name and reply text are required", variant: "destructive" });
      return;
    }
    if (savingRule) return;
    setSavingRule(true);
    const media = form.mediaUrl.trim();
    const payload = {
      name: form.name.trim(),
      channel: form.channel,
      matchType: form.matchType,
      keywords: form.keywords.trim(),
      replyText: form.replyText,
      ...(media ? { mediaUrl: media } : {}),
      priority: Number(form.priority) > 0 ? Number(form.priority) : 1,
      aiEnhance: form.aiEnhance,
      enabled: form.enabled,
    };
    try {
      if (editing) {
        await apiFetch<AutoReplyRule>(`/api/auto-replies/${editing.id}`, { method: "PUT", body: JSON.stringify(payload) });
        toast({ title: "Rule updated", description: payload.name });
      } else {
        await apiFetch<AutoReplyRule>("/api/auto-replies", { method: "POST", body: JSON.stringify(payload) });
        toast({ title: "Rule created", description: payload.name });
      }
      setEditorOpen(false);
      setRulesVersion((v) => v + 1);
    } catch (e) {
      toast({ title: "Could not save rule", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setSavingRule(false);
    }
  }, [form, editing, savingRule, toast]);

  const toggleRule = useCallback(
    async (rule: AutoReplyRule, enabled: boolean) => {
      try {
        await apiFetch<AutoReplyRule>(`/api/auto-replies/${rule.id}`, { method: "PUT", body: JSON.stringify({ enabled }) });
        setRulesVersion((v) => v + 1);
      } catch (e) {
        toast({ title: "Could not update rule", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
      }
    },
    [toast]
  );

  const deleteRule = useCallback(
    async (rule: AutoReplyRule) => {
      if (!window.confirm(`Delete rule "${rule.name}"? This cannot be undone.`)) return;
      try {
        await apiFetch<{ ok: boolean }>(`/api/auto-replies/${rule.id}`, { method: "DELETE" });
        toast({ title: "Rule deleted", description: rule.name });
        setRulesVersion((v) => v + 1);
      } catch (e) {
        toast({ title: "Could not delete rule", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
      }
    },
    [toast]
  );

  /* ------- rule test box ------- */
  const [testBody, setTestBody] = useState("");
  const [testChannel, setTestChannel] = useState("WHATSAPP");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResponse | null>(null);

  const runTest = useCallback(async () => {
    if (!testBody.trim() || testing) return;
    setTesting(true);
    try {
      const res = await apiFetch<TestResponse>("/api/auto-replies/test", {
        method: "POST",
        body: JSON.stringify({ body: testBody.trim(), channel: testChannel }),
      });
      setTestResult(res);
    } catch (e) {
      toast({ title: "Test failed", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setTesting(false);
    }
  }, [testBody, testChannel, testing, toast]);

  /* ------- new chat dialog ------- */
  const [newChatOpen, setNewChatOpen] = useState(false);
  // "lead" = pick an existing lead, "number" = WhatsApp any number (lead or not)
  const [newMode, setNewMode] = useState<"lead" | "number">("lead");
  const [newPhone, setNewPhone] = useState("");
  const [leadSearchInput, setLeadSearchInput] = useState("");
  const [leadSearch, setLeadSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setLeadSearch(leadSearchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [leadSearchInput]);
  // server search across ALL leads (callers: their own)
  const contactsApi = useApi<Contact[]>(
    newChatOpen && newMode === "lead"
      ? `/api/contacts?limit=30${leadSearch ? `&search=${encodeURIComponent(leadSearch)}` : ""}${isAdmin ? "" : "&assignedTo=me"}`
      : null,
    [newChatOpen, newMode]
  );
  const contacts = useMemo(() => contactsApi.data ?? [], [contactsApi.data]);
  const [newContactId, setNewContactId] = useState("");
  const [newChannel, setNewChannel] = useState<"WHATSAPP" | "EMAIL">("WHATSAPP");
  const [creatingChat, setCreatingChat] = useState(false);
  const newPhoneDigits = newPhone.replace(/\D/g, "");
  const canStartChat = newMode === "lead" ? Boolean(newContactId) : newPhoneDigits.length >= 10;

  const createChat = useCallback(async () => {
    if (!canStartChat || creatingChat) return;
    setCreatingChat(true);
    try {
      const conv = await apiFetch<Conversation>("/api/conversations", {
        method: "POST",
        body: JSON.stringify(
          newMode === "lead"
            ? { contactId: newContactId, channel: newChannel }
            : { phone: newPhone, channel: "WHATSAPP" }
        ),
      });
      setNewChatOpen(false);
      setNewContactId("");
      setNewPhone("");
      setSelectedId(conv.id);
      await refetchList();
      toast({
        title: "Conversation ready",
        description: conv.contact?.name
          ? `Thread with ${conv.contact.name} is open - type your message below.`
          : `Chat with +${conv.identifier} is open - type your message below.`,
      });
    } catch (e) {
      toast({
        title: "Could not start chat",
        description: e instanceof Error ? e.message : "The contact may be missing a phone number or email.",
        variant: "destructive",
      });
    } finally {
      setCreatingChat(false);
    }
  }, [canStartChat, newMode, newContactId, newChannel, newPhone, creatingChat, refetchList, toast]);

  /* --------------------------------- render --------------------------------- */

  const hasSelection = Boolean(selectedId);

  return (
    <div className="relative flex h-[calc(100dvh-190px)] min-h-[340px] overflow-hidden rounded-xl border bg-background">
      {/* LEFT: conversation list */}
      <aside className="flex w-full shrink-0 flex-col border-r sm:w-80 md:w-96">
        <div className="flex items-center gap-2 border-b px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold leading-tight">Inbox</h2>
            <p className="text-[11px] text-muted-foreground">
              {openCount} open · {unreadTotal} unread
            </p>
          </div>
          {isAdmin && (
            <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" onClick={() => setRulesOpen(true)} aria-label="Auto-reply rules">
              <Bot className="h-4 w-4" />
            </Button>
          )}
          <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" onClick={() => setNewChatOpen(true)} aria-label="New chat">
            <Plus className="h-4 w-4" />
          </Button>
        </div>

        <div className="space-y-2 border-b px-3 py-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search conversations"
              className="h-9 pl-8"
              aria-label="Search conversations"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as StatusFilter)}>
              <SelectTrigger className="h-9" aria-label="Filter by status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="OPEN">Open</SelectItem>
                <SelectItem value="RESOLVED">Resolved</SelectItem>
                <SelectItem value="ALL">All</SelectItem>
              </SelectContent>
            </Select>
            <Select value={channelFilter} onValueChange={(v) => setChannelFilter(v as ChannelFilter)}>
              <SelectTrigger className="h-9" aria-label="Filter by channel">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All channels</SelectItem>
                <SelectItem value="WHATSAPP">WhatsApp</SelectItem>
                <SelectItem value="EMAIL">Email</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="scrollbar-slim flex-1 overflow-y-auto">
          {listApi.loading && conversations.length === 0 ? (
            <div className="space-y-2 p-3">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="flex items-center gap-3 rounded-lg border p-2.5">
                  <Skeleton className="h-9 w-9 rounded-full" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-3 w-2/3" />
                    <Skeleton className="h-2.5 w-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : conversations.length === 0 ? (
            <EmptyState
              icon={InboxIcon}
              title="No conversations yet"
              description="Incoming WhatsApp and email threads land here automatically once your webhook is connected. Use New chat to start one manually."
              className="m-3"
            />
          ) : (
            <ul className="divide-y">
              {conversations.map((c) => {
                const name = c.contact?.name || c.identifier;
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => selectConversation(c)}
                      aria-current={selectedId === c.id}
                      className={cn(
                        "flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-accent/60",
                        selectedId === c.id && "bg-muted",
                        c.unread > 0 && "font-semibold"
                      )}
                    >
                      <ContactAvatar name={name} className="mt-0.5" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-sm">{name}</span>
                          {c.aiHandled ? <Bot className="h-3.5 w-3.5 shrink-0 text-violet-500" /> : null}
                        </span>
                        {c.contact?.company ? (
                          <span className="block truncate text-[11px] font-normal text-muted-foreground">{c.contact.company}</span>
                        ) : null}
                        <span className="block truncate text-xs font-normal text-muted-foreground">{c.lastMessagePreview}</span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1 pt-0.5">
                        <span className="text-[10px] font-normal text-muted-foreground">{timeAgo(c.lastMessageAt)}</span>
                        <span className="flex items-center gap-1.5">
                          <ChannelIcon channel={c.channel} />
                          {c.unread > 0 ? (
                            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-500 px-1.5 text-[10px] font-semibold text-white">
                              {c.unread}
                            </span>
                          ) : null}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* RIGHT: thread pane (mobile: full-screen overlay when selected) */}
      <section
        className={cn(
          "flex-col",
          hasSelection ? "absolute inset-0 z-10 flex bg-background sm:relative sm:flex-1" : "hidden sm:relative sm:flex sm:flex-1"
        )}
        aria-label="Conversation thread"
      >
        <header className={cn("flex flex-wrap items-center gap-2 border-b px-3 py-2 sm:px-4", !hasSelection && "hidden")}>
          <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 sm:hidden" onClick={() => setSelectedId(null)} aria-label="Back to conversation list">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          {thread ? (
            <>
              <button
                type="button"
                onClick={() => {
                  if (thread.contact) openContact(thread.contact.id);
                }}
                className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1 text-left hover:bg-accent/50"
                aria-label={thread.contact ? `Open lead ${thread.contact.name}` : "Open lead"}
              >
                <ContactAvatar name={thread.contact?.name || thread.identifier} />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-semibold">{thread.contact?.name || thread.identifier}</span>
                    <Badge variant="outline" className={cn("shrink-0 border-transparent", CHANNEL_BADGE_CLS[thread.channel] ?? CHANNEL_BADGE_CLS.WHATSAPP)}>
                      {channelLabel(thread.channel)}
                    </Badge>
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {[thread.contact?.company, thread.channel === "EMAIL" && thread.subject ? thread.subject : null]
                      .filter(Boolean)
                      .join(" · ") || thread.identifier}
                  </span>
                </span>
              </button>

              <div className="ml-auto flex items-center gap-1.5">
                <MemberAvatar name={thread.assignedTo?.name} color={thread.assignedTo?.color} size="sm" />
                <Select value={thread.assignedToId || "unassigned"} onValueChange={(v) => void assignTo(v)} disabled={!isAdmin}>
                  <SelectTrigger className="h-9 w-[130px]" aria-label="Assign conversation">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unassigned">Unassigned</SelectItem>
                    {team.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Popover open={simOpen} onOpenChange={setSimOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" aria-label="Simulate customer reply">
                      <FlaskConical className="h-4 w-4" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-72 p-3">
                    <p className="text-xs font-semibold">Simulate customer reply</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      Send a fake inbound message to test keyword rules and the AI receptionist.
                    </p>
                    <Textarea
                      rows={2}
                      value={simText}
                      onChange={(e) => setSimText(e.target.value)}
                      placeholder="e.g. What is the price of the sealing machine?"
                      className="mt-2"
                      aria-label="Simulated customer message"
                    />
                    <Button size="sm" className="mt-2 w-full gap-1.5" onClick={() => void simulateReply()} disabled={simulating || !simText.trim()}>
                      {simulating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      Send as customer
                    </Button>
                  </PopoverContent>
                </Popover>

                <Button variant="outline" size="sm" className="h-9 shrink-0 gap-1.5" onClick={() => void toggleStatus()} disabled={togglingStatus}>
                  {thread.status === "OPEN" ? (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      Resolve
                    </>
                  ) : (
                    <>
                      <RotateCcw className="h-4 w-4" />
                      Reopen
                    </>
                  )}
                </Button>
              </div>
            </>
          ) : (
            <>
              <Skeleton className="h-9 flex-1" />
              <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
            </>
          )}
        </header>

        {/* messages */}
        <div ref={scrollRef} className="scrollbar-slim flex-1 space-y-3 overflow-y-auto bg-muted/20 px-4 py-3" aria-live="polite">
          {threadLoading && !thread ? (
            <div className="space-y-3">
              <Skeleton className="h-14 w-2/3 rounded-2xl" />
              <Skeleton className="ml-auto h-16 w-1/2 rounded-2xl" />
              <Skeleton className="h-14 w-3/5 rounded-2xl" />
            </div>
          ) : !hasSelection ? (
            <div className="flex h-full items-center justify-center">
              <EmptyState
                icon={InboxIcon}
                title="Select a conversation"
                description="Pick a thread from the list to read and reply. New customer messages arrive automatically."
                className="border-none"
              />
            </div>
          ) : !thread ? (
            <div className="flex h-full items-center justify-center">
              <EmptyState
                icon={InboxIcon}
                title="Could not load this conversation"
                description="The thread may have been removed. Pick another conversation or try again."
                action={
                  selectedId ? (
                    <Button size="sm" variant="outline" className="h-9" onClick={() => void refreshThread(selectedId)}>
                      Retry
                    </Button>
                  ) : undefined
                }
                className="border-none"
              />
            </div>
          ) : messages.length === 0 ? (
            <div className="flex h-full items-center justify-center">
              <EmptyState
                icon={InboxIcon}
                title="No messages yet"
                description="Say hello - your message goes out over WhatsApp or email, and auto-replies answer while you are away."
                className="border-none"
              />
            </div>
          ) : (
            messages.map((m) => <MessageBubble key={m.id} msg={m} />)
          )}
        </div>

        {/* composer */}
        {thread ? (
          <div className="border-t px-3 py-2 sm:px-4">
            {thread.status === "RESOLVED" ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2">
                <p className="text-xs text-muted-foreground">This conversation is resolved. Reopen it to continue chatting.</p>
                <Button variant="outline" size="sm" className="h-9 shrink-0 gap-1.5" onClick={() => void toggleStatus()} disabled={togglingStatus}>
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reopen
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                {suggestion ? (
                  <div className="rounded-lg bg-emerald-50 p-2 dark:bg-emerald-500/10">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-300" />
                      <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">AI draft · {suggestProvider}</span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-sm">{suggestion}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Input
                        value={instruction}
                        onChange={(e) => setInstruction(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void askSuggestion();
                          }
                        }}
                        placeholder="e.g. be short, offer discount"
                        className="h-8 min-w-[140px] flex-1 text-xs"
                        aria-label="Refine the AI draft"
                      />
                      <Button size="sm" className="h-8" onClick={() => { setDraft(suggestion); setSuggestion(null); }}>
                        Use
                      </Button>
                      <Button size="sm" variant="ghost" className="h-8" onClick={() => setSuggestion(null)}>
                        Discard
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 gap-1.5 px-2 text-muted-foreground"
                      onClick={() => void askSuggestion()}
                      disabled={suggesting}
                    >
                      {suggesting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-violet-500" />}
                      {suggesting ? "Thinking..." : "Draft with AI"}
                    </Button>
                  </div>
                )}

                <MediaPicker value={outMedia} onChange={setOutMedia} label="Attach" idPrefix="inbox" />

                <div className="flex items-end gap-2">
                  <Textarea
                    rows={2}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void sendMessage();
                      }
                    }}
                    placeholder={thread.channel === "EMAIL" ? "Write your reply... (Enter to send, Shift+Enter for a new line)" : "Type a message... (Enter to send, Shift+Enter for a new line)"}
                    className="max-h-32 min-h-[44px] flex-1"
                    aria-label="Reply message"
                  />
                  <Button
                    type="button"
                    size="icon"
                    className="h-11 w-11 shrink-0"
                    onClick={() => void sendMessage()}
                    disabled={sending || (!draft.trim() && !outMedia.trim())}
                    aria-label="Send message"
                  >
                    {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </section>

      {/* Auto-reply rules dialog */}
      <Dialog open={rulesOpen} onOpenChange={setRulesOpen}>
        <DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
          <DialogHeader className="border-b px-5 py-4">
            <DialogTitle className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-violet-500" />
              Auto-reply rules
            </DialogTitle>
            <DialogDescription>
              Keyword rules answer customers instantly on WhatsApp and email. Lower priority runs first.
            </DialogDescription>
          </DialogHeader>

          <div className="scrollbar-slim flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {/* engine status */}
            <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2.5">
              {engine ? (
                <>
                  <Badge
                    variant="outline"
                    className={cn(
                      "border-transparent",
                      engine.autoReplyEnabled
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                        : "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                    )}
                  >
                    {engine.autoReplyEnabled ? "Auto-reply ON" : "Auto-reply OFF"}
                  </Badge>
                  <Badge
                    variant="outline"
                    className={cn(
                      "border-transparent",
                      engine.autoReplyAiEnabled
                        ? "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {engine.autoReplyAiEnabled ? "AI replies ON" : "AI replies OFF"}
                  </Badge>
                  {engine.businessHoursEnabled ? (
                    <Badge variant="outline" className="border-transparent bg-muted text-muted-foreground">
                      Business hours {engine.businessHoursStart}:00-{engine.businessHoursEnd}:00
                    </Badge>
                  ) : null}
                </>
              ) : (
                <span className="text-xs text-muted-foreground">Engine settings not loaded yet.</span>
              )}
              <button
                type="button"
                className="ml-auto text-xs font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                onClick={() => setView("settings")}
              >
                Configure in Settings
              </button>
            </div>

            {/* rules list */}
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Rules ({rules.length})</p>
              <Button size="sm" className="h-8 gap-1" onClick={() => openEditor()}>
                <Plus className="h-3.5 w-3.5" />
                New rule
              </Button>
            </div>

            {rulesApi.loading && rules.length === 0 ? (
              <div className="space-y-2">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-20 w-full rounded-lg" />
                ))}
              </div>
            ) : rules.length === 0 ? (
              <EmptyState
                icon={Bot}
                title="No rules yet"
                description="Create keyword rules like 'price' or 'rate' so common questions get answered instantly, even at midnight."
                className="py-8"
              />
            ) : (
              <div className="space-y-2">
                {rules.map((rule) => {
                  const kws = keywordsOf(rule);
                  return (
                    <div key={rule.id} className="flex items-start gap-3 rounded-lg border p-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-sm font-medium">{rule.name}</p>
                          <Badge variant="outline" className="border-transparent bg-muted text-muted-foreground">
                            {RULE_CHANNEL_LABEL[rule.channel] ?? rule.channel}
                          </Badge>
                          <Badge variant="outline" className="border-transparent bg-muted text-muted-foreground">
                            {MATCH_TYPE_LABEL[rule.matchType] ?? rule.matchType}
                          </Badge>
                          <span className="text-[10px] text-muted-foreground">P{rule.priority}</span>
                          <span className="text-[10px] text-muted-foreground">{rule.hitCount} hits</span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {kws.slice(0, 4).map((k) => (
                            <span key={k} className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                              {k}
                            </span>
                          ))}
                          {kws.length > 4 ? (
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">+{kws.length - 4}</span>
                          ) : null}
                          {kws.length === 0 ? <span className="text-[10px] text-muted-foreground">No keywords</span> : null}
                        </div>
                        <p className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">{rule.replyText}</p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1.5">
                        <Switch checked={rule.enabled} onCheckedChange={(v) => void toggleRule(rule, v)} aria-label={`Toggle ${rule.name}`} />
                        <div className="flex items-center gap-0.5">
                          <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => openEditor(rule)} aria-label={`Edit ${rule.name}`}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9 text-muted-foreground hover:text-rose-600"
                            onClick={() => void deleteRule(rule)}
                            aria-label={`Delete ${rule.name}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* test box */}
            <Card className="gap-0 rounded-lg p-4">
              <p className="text-sm font-medium">Test the rule engine</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Type what a customer might send and see which rule would fire.</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Input
                  value={testBody}
                  onChange={(e) => setTestBody(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void runTest();
                    }
                  }}
                  placeholder="Customer message, e.g. what is the price?"
                  className="h-9 min-w-[180px] flex-1"
                  aria-label="Customer message to test"
                />
                <Select value={testChannel} onValueChange={(v) => setTestChannel(v)}>
                  <SelectTrigger className="h-9 w-[130px]" aria-label="Test channel">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="WHATSAPP">WhatsApp</SelectItem>
                    <SelectItem value="EMAIL">Email</SelectItem>
                    <SelectItem value="ALL">All channels</SelectItem>
                  </SelectContent>
                </Select>
                <Button size="sm" className="h-9" onClick={() => void runTest()} disabled={testing || !testBody.trim()}>
                  {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Test
                </Button>
              </div>
              {testResult ? (
                <div
                  className={cn(
                    "mt-3 rounded-lg p-2.5 text-sm",
                    testResult.matched
                      ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300"
                      : "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
                  )}
                >
                  {testResult.matched && testResult.rule ? (
                    <>
                      <p className="font-medium">
                        Rule &quot;{testResult.rule.name}&quot; would fire{testResult.rule.aiEnhance ? " (AI enhanced)" : ""}
                      </p>
                      {testResult.replyPreview ? (
                        <p className="mt-1 whitespace-pre-wrap rounded bg-background/70 p-2 text-xs text-muted-foreground">
                          {testResult.replyPreview}
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <p>No rule matched - AI / greeting fallback would handle it.</p>
                  )}
                </div>
              ) : null}
            </Card>
          </div>
        </DialogContent>
      </Dialog>

      {/* Rule create / edit dialog */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="max-h-[85vh] gap-0 overflow-y-auto scrollbar-slim sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit rule" : "New auto-reply rule"}</DialogTitle>
            <DialogDescription>When an inbound message matches, the reply is sent automatically.</DialogDescription>
          </DialogHeader>
          <div className="mt-4 space-y-3.5">
            <div className="space-y-1.5">
              <p className="text-xs font-medium">Rule name</p>
              <Input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Price enquiries"
                aria-label="Rule name"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <p className="text-xs font-medium">Channel</p>
                <Select value={form.channel} onValueChange={(v) => setForm((f) => ({ ...f, channel: v }))}>
                  <SelectTrigger className="w-full" aria-label="Rule channel">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All channels</SelectItem>
                    <SelectItem value="WHATSAPP">WhatsApp</SelectItem>
                    <SelectItem value="EMAIL">Email</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-medium">Match type</p>
                <Select value={form.matchType} onValueChange={(v) => setForm((f) => ({ ...f, matchType: v }))}>
                  <SelectTrigger className="w-full" aria-label="Match type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CONTAINS_ANY">Any keyword</SelectItem>
                    <SelectItem value="CONTAINS_ALL">All keywords</SelectItem>
                    <SelectItem value="REGEX">Regex</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium">{form.matchType === "REGEX" ? "Pattern" : "Keywords"}</p>
              <Input
                value={form.keywords}
                onChange={(e) => setForm((f) => ({ ...f, keywords: e.target.value }))}
                placeholder={form.matchType === "REGEX" ? "order.*status" : "price, rate, kimat"}
                aria-label={form.matchType === "REGEX" ? "Regex pattern" : "Comma separated keywords"}
              />
              <p className="text-[11px] text-muted-foreground">
                {form.matchType === "REGEX" ? "Case-insensitive regular expression." : "Comma separated. Any keyword can trigger when match type is Any."}
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium">Reply text</p>
              <Textarea
                rows={3}
                value={form.replyText}
                onChange={(e) => setForm((f) => ({ ...f, replyText: e.target.value }))}
                placeholder="Hi {{name}}, thanks for your enquiry..."
                aria-label="Reply text"
              />
              <p className="text-[11px] text-muted-foreground">{"{{name}} and {{company}} are filled per lead when sending."}</p>
            </div>
            <MediaPicker value={form.mediaUrl} onChange={(url) => setForm((f) => ({ ...f, mediaUrl: url }))} label="Attach media" idPrefix="rule-media" />
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <p className="text-xs font-medium">Priority</p>
                <Input
                  type="number"
                  min={1}
                  value={form.priority}
                  onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}
                  className="h-9"
                  aria-label="Priority (lower numbers run first)"
                />
              </div>
              <div className="flex items-end justify-between gap-2 rounded-lg border px-3 py-2">
                <p className="text-xs font-medium">Enabled</p>
                <Switch checked={form.enabled} onCheckedChange={(v) => setForm((f) => ({ ...f, enabled: v }))} aria-label="Rule enabled" />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-500" />
                <div>
                  <p className="text-xs font-medium">AI enhance</p>
                  <p className="text-[11px] text-muted-foreground">AI personalises this reply per lead</p>
                </div>
              </div>
              <Switch checked={form.aiEnhance} onCheckedChange={(v) => setForm((f) => ({ ...f, aiEnhance: v }))} aria-label="AI enhance" />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" className="h-9" onClick={() => setEditorOpen(false)}>
                Cancel
              </Button>
              <Button className="h-9" onClick={() => void saveRule()} disabled={savingRule}>
                {savingRule ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {editing ? "Save changes" : "Create rule"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* New chat dialog */}
      <Dialog open={newChatOpen} onOpenChange={setNewChatOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New conversation</DialogTitle>
            <DialogDescription>Message a lead, or WhatsApp any number - even if it is not a lead.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div role="tablist" aria-label="Who to message" className="inline-flex rounded-lg border bg-muted/40 p-0.5">
              {(
                [
                  ["lead", "Lead"],
                  ["number", "Any number"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={newMode === id}
                  onClick={() => setNewMode(id)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    newMode === id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {newMode === "number" ? (
              <div className="space-y-1.5">
                <Label htmlFor="new-chat-phone">WhatsApp number</Label>
                <Input
                  id="new-chat-phone"
                  type="tel"
                  inputMode="tel"
                  autoFocus
                  placeholder="98765 43210 or +971 50 123 4567"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void createChat();
                  }}
                />
                <p className="text-[11px] text-muted-foreground">
                  10-digit Indian numbers get +91 automatically; add the country code for other countries. If they
                  reply, they are added to your leads automatically.
                </p>
              </div>
            ) : (
              <>
                <Input
                  value={leadSearchInput}
                  onChange={(e) => setLeadSearchInput(e.target.value)}
                  placeholder="Search leads: name, company, phone..."
                  aria-label="Search leads"
                />
                <Select value={newContactId} onValueChange={(v) => setNewContactId(v)}>
                  <SelectTrigger className="w-full" aria-label="Select contact">
                    <SelectValue placeholder={contactsApi.loading ? "Searching..." : "Choose a lead"} />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {contacts.length === 0 ? (
                      <div className="px-2 py-3 text-xs text-muted-foreground">No leads found.</div>
                    ) : (
                      contacts.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                          {c.company ? ` - ${c.company}` : ""}
                          {c.phone ? ` - ${c.phone}` : ""}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
                <Select value={newChannel} onValueChange={(v) => setNewChannel(v as "WHATSAPP" | "EMAIL")}>
                  <SelectTrigger className="w-full" aria-label="Select channel">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="WHATSAPP">WhatsApp</SelectItem>
                    <SelectItem value="EMAIL">Email</SelectItem>
                  </SelectContent>
                </Select>
              </>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" className="h-9" onClick={() => setNewChatOpen(false)}>
                Cancel
              </Button>
              <Button className="h-9" onClick={() => void createChat()} disabled={!canStartChat || creatingChat}>
                {creatingChat ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Start chat
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
