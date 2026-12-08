"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Check,
  Copy,
  Loader2,
  MessageSquareText,
  Play,
  Send,
  Sparkles,
} from "lucide-react";

import { EmptyState, PageHeader } from "@/components/crm/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { AI_TIMEOUT_MS, apiFetch, timeAgo, useApi } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
import type { AiAgent, AiChatMessage } from "@/lib/types";
import { cn } from "@/lib/utils";

/* ------------------------------- agent card ------------------------------- */

function AgentCard({
  agent,
  selected,
  onSelect,
  onToggle,
  toggling,
}: {
  agent: AiAgent;
  selected: boolean;
  onSelect: () => void;
  onToggle: (enabled: boolean) => void;
  toggling?: boolean;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
      aria-pressed={selected}
      className={cn(
        "flex w-full cursor-pointer items-center gap-3 rounded-xl border p-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50",
        selected
          ? "border-emerald-300 bg-emerald-50/70 shadow-sm dark:border-emerald-500/40 dark:bg-emerald-500/10"
          : "bg-card hover:bg-accent/50"
      )}
    >
      <span
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg shadow-inner"
        style={{ backgroundColor: `${agent.color}1f`, color: agent.color }}
        aria-hidden="true"
      >
        {agent.emoji}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm font-semibold">{agent.name}</span>
          <span
            className={cn(
              "h-1.5 w-1.5 shrink-0 rounded-full",
              agent.enabled ? "bg-emerald-500" : "bg-zinc-400"
            )}
            aria-hidden="true"
          />
        </span>
        <span className="block truncate text-[11px] text-muted-foreground">{agent.role}</span>
        <span className="mt-0.5 block text-[10px] text-muted-foreground/80">
          {agent.tasksDone} task{agent.tasksDone === 1 ? "" : "s"} done
        </span>
      </span>
      <span
        className="flex shrink-0 flex-col items-center gap-1"
        onClick={(e) => e.stopPropagation()}
        role="group"
        aria-label={`${agent.name} power switch`}
      >
        <Switch
          checked={agent.enabled}
          onCheckedChange={onToggle}
          disabled={toggling}
          aria-label={`Toggle ${agent.name}`}
        />
      </span>
    </div>
  );
}

/* ------------------------------ chat messages ----------------------------- */

function ChatBubble({
  msg,
  agent,
}: {
  msg: AiChatMessage;
  agent?: AiAgent;
}) {
  const { toast } = useToast();
  const isUser = msg.role === "user";
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopied(true);
      toast({ title: "Copied", description: "Reply copied - paste it anywhere." });
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast({ title: "Copy failed", variant: "destructive" });
    }
  };

  return (
    <div className={cn("flex items-start gap-2.5", isUser ? "justify-end" : "justify-start")}>
      {!isUser && (
        <span
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm"
          style={{ backgroundColor: `${agent?.color ?? "#10b981"}1f`, color: agent?.color ?? "#10b981" }}
          aria-hidden="true"
        >
          {agent?.emoji ?? "🤖"}
        </span>
      )}
      <div className={cn("group max-w-[85%] sm:max-w-[75%]")}>
        <div
          className={cn(
            "whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-sm",
            isUser
              ? "rounded-br-md bg-primary text-primary-foreground"
              : "rounded-bl-md border bg-card"
          )}
        >
          {msg.content}
        </div>
        <div className={cn("mt-1 flex items-center gap-1.5", isUser ? "justify-end" : "justify-start")}>
          <span className="text-[10px] text-muted-foreground/70">{timeAgo(msg.createdAt)}</span>
          {!isUser && (
            <button
              type="button"
              onClick={copy}
              className="inline-flex min-h-[28px] items-center gap-0.5 rounded px-1.5 text-[10px] text-muted-foreground/70 transition-colors hover:text-foreground"
              aria-label="Copy reply"
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copied ? "Copied" : "Copy"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------- quick chips ------------------------------- */

const QUICK_PROMPTS: Record<string, string[]> = {
  sdr: [
    "Which new leads should I contact first today?",
    "Write an intro WhatsApp message for our newest lead",
    "Qualify the latest leads - who looks serious?",
  ],
  followup: [
    "Which follow-ups are overdue and what should I do?",
    "Write a follow-up WhatsApp for my oldest overdue lead",
    "Which deals are going cold?",
  ],
  analyst: [
    "Give me this week's sales report",
    "Why are deals getting stuck and what do I do?",
    "How is my conversion rate trending?",
  ],
  support: [
    "Draft a reply: customer asks about delivery time",
    "Explain our machine installation process for a client",
    "Write a polite payment reminder email",
  ],
};

/* --------------------------------- view ---------------------------------- */

export function AiTeamView() {
  const { toast } = useToast();
  const dataVersion = useCrmStore((s) => s.dataVersion);

  const agentsApi = useApi<AiAgent[]>("/api/ai/team", [dataVersion]);
  const agents = agentsApi.data ?? [];
  const [selectedKey, setSelectedKey] = useState<string>("sdr");

  const selectedAgent = useMemo(
    () => agents.find((a) => a.key === selectedKey) ?? agents[0] ?? null,
    [agents, selectedKey]
  );
  const activeKey = selectedAgent?.key ?? "sdr";

  const chatApi = useApi<AiChatMessage[]>(`/api/ai/chat?agentKey=${activeKey}`, [activeKey, dataVersion]);
  const messages = chatApi.data ?? [];

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [runningAgents, setRunningAgents] = useState(false);
  const [lastRunSummary, setLastRunSummary] = useState<{ total: number; results: { name: string; tasks: number; detail: string }[] } | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Auto-scroll to newest message
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, sending]);

  async function handleSend() {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setDraft("");
    // optimistic user bubble (immutable update - never mutate hook state)
    const optimistic: AiChatMessage = {
      id: `tmp-${Date.now()}`,
      agentKey: activeKey,
      role: "user",
      content: text,
      createdAt: new Date().toISOString(),
    };
    chatApi.setData([...messages, optimistic]);
    try {
      await apiFetch<{ reply: AiChatMessage }>("/api/ai/chat", {
        method: "POST",
        timeoutMs: AI_TIMEOUT_MS,
        body: JSON.stringify({ agentKey: activeKey, message: text }),
      });
      await chatApi.refetch();
    } catch (e) {
      // drop the unanswered bubble and give the text back so it can be resent
      chatApi.setData(messages);
      setDraft((current) => current || text);
      toast({
        title: "The agent could not reply",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSending(false);
    }
  }

  async function handleToggle(agent: AiAgent, enabled: boolean) {
    setTogglingKey(agent.key);
    try {
      await apiFetch("/api/ai/team", {
        method: "PATCH",
        body: JSON.stringify({ key: agent.key, enabled }),
      });
      toast({
        title: enabled ? `${agent.name} is on duty` : `${agent.name} is resting`,
        description: enabled ? "This AI agent will now help with leads and follow-ups." : "The agent is paused and won't chat until re-enabled.",
      });
      await agentsApi.refetch();
    } catch (e) {
      toast({
        title: "Could not update agent",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setTogglingKey(null);
    }
  }

  async function handleRunAgents() {
    setRunningAgents(true);
    try {
      const res = await apiFetch<{ ok: boolean; totalTasks: number; results: { name: string; tasks: number; detail: string }[] }>("/api/ai/team/run", {
        method: "POST",
        timeoutMs: AI_TIMEOUT_MS,
      });
      setLastRunSummary({ total: res.totalTasks, results: res.results });
      toast({
        title: `AI agents completed ${res.totalTasks} task${res.totalTasks === 1 ? "" : "s"}`,
        description: res.results.filter((r) => r.tasks > 0).map((r) => `${r.name}: ${r.detail}`).join(" | ") || "Nothing to do right now - the crew already caught up.",
      });
      await agentsApi.refetch();
    } catch (e) {
      toast({
        title: "Agent run failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setRunningAgents(false);
    }
  }

  const enabledCount = agents.filter((a) => a.enabled).length;

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader
        title="AI Team"
        description="Your always-on AI workers - they know your live pipeline and can draft messages, qualify leads and analyze sales"
        actions={
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleRunAgents} disabled={runningAgents} className="gap-1.5">
              {runningAgents ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              Run agents now
            </Button>
            <Badge variant="outline" className="gap-1.5 border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
              <Bot className="h-3 w-3" />
              {enabledCount}/{agents.length || 4} agents on duty
            </Badge>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-5">
        {/* LEFT: crew roster */}
        <Card className="gap-4 p-4 sm:gap-6 sm:p-6 lg:col-span-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-emerald-600" />
              Your AI crew
            </CardTitle>
            <CardDescription className="mt-1">
              Each agent has a job. Toggle one off to pause it.
            </CardDescription>
          </div>
          {agentsApi.loading ? (
            <div className="space-y-2">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-16 w-full rounded-xl" />
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {agents.map((a) => (
                <AgentCard
                  key={a.key}
                  agent={a}
                  selected={a.key === activeKey}
                  onSelect={() => setSelectedKey(a.key)}
                  onToggle={(on) => handleToggle(a, on)}
                  toggling={togglingKey === a.key}
                />
              ))}
            </div>
          )}
          {lastRunSummary && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-xs dark:border-emerald-500/30 dark:bg-emerald-500/10" role="status">
              <p className="font-semibold text-emerald-700 dark:text-emerald-300">Last agent run: {lastRunSummary.total} task(s)</p>
              <ul className="mt-1 space-y-0.5 text-muted-foreground">
                {lastRunSummary.results.map((r) => (
                  <li key={r.name}>
                    <span className="font-medium">{r.name}:</span> {r.detail}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="rounded-lg border bg-accent/40 p-3 text-xs leading-relaxed text-muted-foreground">
            <Sparkles className="mr-1 inline h-3 w-3 text-emerald-600" />
            Every agent reads your live CRM - pipeline value, overdue follow-ups, newest leads and campaign status - so answers are always based on real data. They also run automatically every morning after the autopilot digest.
          </p>
        </Card>

        {/* RIGHT: chat inbox */}
        <Card className="flex flex-col gap-0 p-0 lg:col-span-3">
          <div className="flex items-center gap-3 border-b p-4 sm:px-6">
            {selectedAgent ? (
              <>
                <span
                  className="flex h-9 w-9 items-center justify-center rounded-full text-base"
                  style={{ backgroundColor: `${selectedAgent.color}1f`, color: selectedAgent.color }}
                  aria-hidden="true"
                >
                  {selectedAgent.emoji}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">
                    {selectedAgent.name} <span className="font-normal text-muted-foreground">- {selectedAgent.role}</span>
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {selectedAgent.enabled ? "Online - replies with live CRM data" : "Paused - turn the agent on to chat"}
                  </p>
                </div>
              </>
            ) : (
              <Skeleton className="h-9 w-full" />
            )}
          </div>

          <div
            ref={scrollRef}
            className="scrollbar-slim min-h-[320px] max-h-[70dvh] flex-1 space-y-4 overflow-y-auto bg-muted/30 p-4 sm:p-6 lg:max-h-[56vh]"
            aria-live="polite"
          >
            {chatApi.loading ? (
              <div className="space-y-3">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-16 w-3/4 rounded-2xl" />
                ))}
              </div>
            ) : messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                <EmptyState
                  icon={MessageSquareText}
                  title={`Say hello to ${selectedAgent?.name ?? "your AI agent"}`}
                  description="Ask about your pipeline, request a message draft, or use the quick prompts below."
                />
              </div>
            ) : (
              messages.map((m) => (
                <ChatBubble key={m.id} msg={m} agent={selectedAgent ?? undefined} />
              ))
            )}
            {sending && (
              <div className="flex items-start gap-2.5">
                <span
                  className="flex h-8 w-8 items-center justify-center rounded-full"
                  style={{ backgroundColor: `${selectedAgent?.color ?? "#10b981"}1f` }}
                  aria-hidden="true"
                >
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                </span>
                <div className="rounded-2xl rounded-bl-md border bg-card px-3.5 py-2.5 text-sm text-muted-foreground" role="status">
                  {selectedAgent?.name ?? "Agent"} is reading your CRM and thinking... this can take up to a minute.
                </div>
              </div>
            )}
          </div>

          {/* Quick prompts + composer */}
          <div className="space-y-3 border-t p-4 sm:p-6">
            <div className="flex flex-wrap gap-1.5">
              {(QUICK_PROMPTS[activeKey] ?? []).map((q) => (
                <button
                  key={q}
                  type="button"
                  className="rounded-full border bg-background px-3 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 dark:hover:border-emerald-500/40 dark:hover:bg-emerald-500/10 dark:hover:text-emerald-300"
                  onClick={() => setDraft(q)}
                  disabled={sending}
                >
                  {q}
                </button>
              ))}
            </div>
            <div className="flex items-end gap-2">
              <Textarea
                id="ai-chat-input"
                aria-label="Message the AI agent"
                placeholder={
                  selectedAgent?.enabled
                    ? `Ask ${selectedAgent.name} anything about your leads...`
                    : "Enable this agent first to chat"
                }
                className="min-h-[52px] flex-1 resize-none"
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                disabled={!selectedAgent?.enabled || sending}
              />
              <Button
                type="button"
                size="icon"
                className="h-[52px] w-[52px] shrink-0 bg-emerald-600 text-white hover:bg-emerald-700"
                onClick={handleSend}
                disabled={!selectedAgent?.enabled || sending || !draft.trim()}
                aria-label="Send message to AI agent"
              >
                {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
