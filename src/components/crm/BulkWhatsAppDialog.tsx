"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Loader2, Megaphone, Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ContactPicker, MAX_RECIPIENTS } from "@/components/crm/AudiencePicker";
import {
  CampaignLine,
  GroupList,
  OwnerSelect,
  SenderCard,
  defaultAudience,
  useAudienceSummary,
  useLeadGroups,
  type AudienceFilter,
} from "@/components/crm/CampaignAudience";
import { MediaPicker } from "@/components/crm/MediaPicker";
import { CATEGORY_META, LeadTypeChips } from "@/components/crm/shared";
import { useToast } from "@/hooks/use-toast";
import { apiFetch } from "@/lib/crm-client";
import { useCrmStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/**
 * Bulk WhatsApp in four steps (like a broadcast in TeleCRM):
 *   1. Number   - goes out from the starter's own WhatsApp (link it here)
 *   2. Leads    - whose leads, lead types, group of 400 (with its history)
 *                 or hand-picked leads; live count, max 500
 *   3. Message  - template / text / media with {{name}} variables
 *   4. Confirm  - summary, then start (or queue behind the number's running campaign)
 */

const STEPS = ["Number", "Leads", "Message", "Confirm"] as const;
const MESSAGE_LIMIT = 1024;
const VARIABLES = ["{{name}}", "{{company}}", "{{city}}", "{{machine}}"];

export interface BulkTemplate {
  key: string;
  label: string;
  text: string;
}

interface StartResponse {
  id: string;
  total: number;
  note: string;
  waitingFor?: { id: string; name: string } | null;
}

/** Rough send time at the anti-ban pace (12-120s, about 66s a message). */
function paceText(n: number): string {
  const minutes = Math.round((n * 66) / 60);
  if (minutes < 60) return `about ${Math.max(1, minutes)} min`;
  const hours = minutes / 60;
  return `about ${hours < 10 ? hours.toFixed(1) : Math.round(hours)} hours`;
}

export function BulkWhatsAppDialog({
  open,
  onOpenChange,
  templates = [],
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templates?: BulkTemplate[];
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        {open && <BulkWizard onClose={() => onOpenChange(false)} templates={templates} />}
      </DialogContent>
    </Dialog>
  );
}

function BulkWizard({ onClose, templates }: { onClose: () => void; templates: BulkTemplate[] }) {
  const { toast } = useToast();
  const isAdmin = useCrmStore((s) => s.isAdmin);
  const bumpDataVersion = useCrmStore((s) => s.bumpDataVersion);

  const [step, setStep] = useState(0);
  const [senderReady, setSenderReady] = useState(false);
  const [senderLabel, setSenderLabel] = useState("");
  const onSender = useCallback((ready: boolean, label: string) => {
    setSenderReady(ready);
    setSenderLabel(label);
  }, []);

  const [mode, setMode] = useState<"filter" | "selected">("filter");
  const [audience, setAudience] = useState<AudienceFilter>(() => defaultAudience(isAdmin));
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [media, setMedia] = useState("");
  const [sending, setSending] = useState(false);

  const filterMode = mode === "filter";
  const summary = useAudienceSummary("WHATSAPP", filterMode ? audience : null);
  const groupsApi = useLeadGroups("WHATSAPP", audience.scope, audience.categories, filterMode);
  const groups = groupsApi.data;
  const wholeCount = groups ? groups.totals.ready : null;
  const count = filterMode ? summary.total : pickedIds.length;

  // more than one campaign can carry: start on the suggested group
  // (only from the groups of the scope on screen, not a stale answer for the previous one)
  useEffect(() => {
    if (!groups || audience.groupNo !== null || groups.totals.ready <= MAX_RECIPIENTS || groups.next === null) return;
    if (groups.scope !== audience.scope && audience.scope !== "me") return;
    const next = groups.next;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- suggestion arrives from the groups API payload (async); effect applies it only while groupNo is null so it fires at most once per fetched payload.
    setAudience((a) => (a.groupNo === null ? { ...a, groupNo: next } : a));
  }, [groups, audience.groupNo, audience.scope]);

  const selectedGroup = groups?.groups.find((g) => g.no === audience.groupNo) ?? null;
  const typeLabel = audience.categories.map((c) => CATEGORY_META[c].label).join(", ");
  const audienceLabel = filterMode
    ? [audience.groupNo ? `Group ${audience.groupNo}` : null, groups?.scopeLabel ?? (audience.scope === "me" ? "My leads" : "All leads"), typeLabel || null]
        .filter(Boolean)
        .join(" · ")
    : `${pickedIds.length} hand-picked lead${pickedIds.length === 1 ? "" : "s"}`;

  const canNext = [
    senderReady,
    count !== null && count > 0 && count <= MAX_RECIPIENTS,
    message.trim().length > 0 && message.length <= MESSAGE_LIMIT,
    true,
  ];

  const start = async () => {
    if (sending || !canNext[0] || !canNext[1] || !canNext[2]) return;
    setSending(true);
    try {
      const resp = await apiFetch<StartResponse>("/api/campaigns", {
        method: "POST",
        body: JSON.stringify({
          name: `WhatsApp - ${audienceLabel}`.slice(0, 180),
          channel: "WHATSAPP",
          body: message.trim(),
          mediaUrl: media || undefined,
          audience: filterMode
            ? { scope: audience.scope, categories: audience.categories, groupNo: audience.groupNo ?? undefined }
            : { contactIds: pickedIds },
        }),
      });
      toast({
        title: resp.waitingFor ? `Campaign queued - ${resp.total} leads` : `Campaign started - ${resp.total} leads`,
        description: resp.note,
      });
      bumpDataVersion();
      onClose();
    } catch (e) {
      toast({ title: "Could not start the campaign", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Megaphone className="h-4 w-4 text-emerald-600" />
          Bulk WhatsApp campaign
        </DialogTitle>
        <DialogDescription>One message to many leads, sent one by one with a random 12-120s gap so WhatsApp does not see a bot.</DialogDescription>
      </DialogHeader>

      <ol className="flex items-center gap-1" aria-label="Steps">
        {STEPS.map((label, i) => (
          <li key={label} className="flex flex-1 items-center gap-1.5">
            <button
              type="button"
              onClick={() => i < step && setStep(i)}
              disabled={i >= step}
              aria-current={i === step ? "step" : undefined}
              className={cn(
                "flex items-center gap-1.5 text-xs font-medium",
                i === step ? "text-primary" : i < step ? "text-foreground hover:underline" : "text-muted-foreground"
              )}
            >
              <span
                className={cn(
                  "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px]",
                  i < step ? "border-primary bg-primary text-primary-foreground" : i === step ? "border-primary text-primary" : "border-muted-foreground/30"
                )}
              >
                {i < step ? <Check className="h-3.5 w-3.5" /> : i + 1}
              </span>
              <span className="hidden sm:inline">{label}</span>
            </button>
            {i < STEPS.length - 1 && <span className={cn("h-px flex-1", i < step ? "bg-primary" : "bg-border")} aria-hidden />}
          </li>
        ))}
      </ol>

      <div className="scrollbar-slim max-h-[62vh] space-y-4 overflow-y-auto pr-1">
        {step === 0 && <SenderCard onReady={onSender} />}

        {step === 1 && (
          <div className="space-y-3">
            <div role="tablist" aria-label="How to choose leads" className="inline-flex rounded-lg border bg-muted/40 p-0.5">
              {(
                [
                  ["filter", "Filter & groups"],
                  ["selected", "Pick leads"],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => setMode(m)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    mode === m ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {filterMode ? (
              <>
                <OwnerSelect channel="WHATSAPP" value={audience.scope} onChange={(scope) => setAudience({ ...audience, scope, groupNo: null })} />
                <div className="grid gap-1.5">
                  <Label>Lead type</Label>
                  <LeadTypeChips value={audience.categories} onChange={(categories) => setAudience({ ...audience, categories })} counts={summary.byCategory} sending />
                </div>
                <div className="grid gap-1.5">
                  <Label>Group (400 leads each)</Label>
                  <GroupList
                    data={groups}
                    loading={groupsApi.loading}
                    value={audience.groupNo}
                    onPick={(groupNo) => setAudience({ ...audience, groupNo })}
                    wholeCount={wholeCount}
                  />
                </div>
              </>
            ) : (
              <ContactPicker channel="WHATSAPP" selectedIds={pickedIds} onChange={setPickedIds} />
            )}

            <CountBar count={count} />
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            {templates.length > 0 && (
              <div className="grid gap-1.5">
                <Label>Start from a template</Label>
                <div className="flex flex-wrap gap-1.5">
                  {templates.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setMessage(t.text)}
                      className="rounded-full border bg-card px-2.5 py-1 text-xs font-medium hover:bg-accent"
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="bulk-wa-message">Message</Label>
                <span className={cn("text-xs tabular-nums", message.length > MESSAGE_LIMIT ? "font-medium text-rose-600" : "text-muted-foreground")}>
                  {message.length}/{MESSAGE_LIMIT}
                </span>
              </div>
              <Textarea
                id="bulk-wa-message"
                className="min-h-[140px] resize-y"
                placeholder="Hi {{name}}, sharing our latest catalog..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
              <div className="flex flex-wrap gap-1.5">
                {VARIABLES.map((v) => (
                  <button
                    key={v}
                    type="button"
                    className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    onClick={() => setMessage((m) => `${m}${m && !m.endsWith(" ") ? " " : ""}${v}`)}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
            <MediaPicker idPrefix="bulk-wa" label="Attach media (optional)" value={media} onChange={setMedia} />
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3 text-sm">
            <dl className="divide-y rounded-lg border">
              <SummaryRow label="From">{senderLabel || "-"}</SummaryRow>
              <SummaryRow label="To">
                <span className="font-medium">{audienceLabel}</span>
                <span className="block text-xs text-muted-foreground">
                  {count ?? "..."} lead{count === 1 ? "" : "s"} - Not-interested leads are always skipped
                </span>
              </SummaryRow>
              {filterMode && selectedGroup && (
                <SummaryRow label="This group">
                  {selectedGroup.campaigns[0] ? (
                    <span className="text-xs">
                      Last got <CampaignLine c={selectedGroup.campaigns[0]} />
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Never sent before</span>
                  )}
                </SummaryRow>
              )}
              <SummaryRow label="Pace">
                <span className="text-xs">One message every 12-120 seconds - {count ? paceText(count) : "-"} in total</span>
              </SummaryRow>
            </dl>
            <div className="rounded-lg border bg-emerald-50/60 p-3 dark:bg-emerald-500/5">
              <p className="mb-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300">Message</p>
              <p className="whitespace-pre-wrap text-sm">{message.trim()}</p>
              {media && <p className="mt-2 truncate text-xs text-muted-foreground">Attachment: {media}</p>}
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-t pt-3">
        <Button type="button" variant="outline" onClick={() => (step === 0 ? onClose() : setStep(step - 1))} disabled={sending}>
          {step === 0 ? "Cancel" : (
            <>
              <ChevronLeft className="h-4 w-4" /> Back
            </>
          )}
        </Button>
        {step < STEPS.length - 1 ? (
          <Button type="button" onClick={() => setStep(step + 1)} disabled={!canNext[step]}>
            {step === 1 ? `Select ${count ?? "..."} lead${count === 1 ? "" : "s"}` : "Next"}
            <ChevronRight className="h-4 w-4" />
          </Button>
        ) : (
          <Button type="button" className="bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => void start()} disabled={sending || !canNext[1] || !canNext[2]}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
            {sending ? "Starting..." : `Start campaign (${count ?? "..."})`}
          </Button>
        )}
      </div>
    </>
  );
}

function CountBar({ count }: { count: number | null }) {
  const over = (count ?? 0) > MAX_RECIPIENTS;
  return (
    <p
      role={over ? "alert" : undefined}
      className={cn("rounded-lg px-3 py-2 text-xs", over ? "bg-amber-50 font-medium text-amber-800 dark:bg-amber-500/10 dark:text-amber-300" : "bg-muted/50 text-muted-foreground")}
    >
      {count === null
        ? "Counting..."
        : over
          ? `${count.toLocaleString("en-IN")} leads - max ${MAX_RECIPIENTS} per campaign (protects your number from a ban). Pick a group of 400.`
          : `${count.toLocaleString("en-IN")} lead${count === 1 ? "" : "s"} with a WhatsApp number will get this message.`}
    </p>
  );
}

function SummaryRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 px-3 py-2">
      <dt className="w-20 shrink-0 text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}
