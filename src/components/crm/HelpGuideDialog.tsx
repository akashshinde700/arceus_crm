"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Users,
  CalendarCheck,
  MessageCircle,
  LayoutDashboard,
  Star,
} from "lucide-react";
import { cn } from "@/lib/utils";

const STEPS: {
  icon: React.ComponentType<{ className?: string }>;
  cls: string;
  title: string;
  body: string;
}[] = [
  {
    icon: Users,
    cls: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400",
    title: "1. Leads - save every client here",
    body: "New enquiries come in from IndiaMART, a CSV file, or \"Add Lead\". They always land on the Leads page with the caller's name on them.",
  },
  {
    icon: CalendarCheck,
    cls: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400",
    title: "2. Follow-ups - your daily work list",
    body: "Every morning open Follow-ups. It opens on whatever needs you first (Overdue, then Today) and callers see their own list by default. Work from the top: call, email or WhatsApp the lead, then tick it done. Postponed? Snooze it. The My leads tab lists your own leads - plan the next follow-up for any lead that has none.",
  },
  {
    icon: MessageCircle,
    cls: "bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-400",
    title: "3. Inbox, WhatsApp & Email - talk from one place",
    body: "Chat with clients inside the CRM. The reminder for the next step stays in Follow-ups, so nothing is forgotten and the whole team sees it.",
  },
  {
    icon: LayoutDashboard,
    cls: "bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-400",
    title: "4. Dashboard - only what matters today",
    body: "Simple view shows today's plan and 3 key numbers - that is all you need for daily work. Use \"Full\" when you want charts, pipeline and reports.",
  },
];

export function HelpGuideDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>How to use this CRM - 4 simple steps</DialogTitle>
          <DialogDescription>Read this once and you know the whole flow.</DialogDescription>
        </DialogHeader>
        <ol className="space-y-4">
          {STEPS.map((s) => (
            <li key={s.title} className="flex items-start gap-3">
              <span
                className={cn(
                  "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                  s.cls
                )}
                aria-hidden="true"
              >
                <s.icon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium">{s.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-500/30 dark:bg-emerald-500/10">
          <Star
            className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
            aria-hidden="true"
          />
          <p className="text-xs leading-relaxed text-emerald-800 dark:text-emerald-200">
            <span className="font-semibold">One team, one place:</span> log every follow-up here in
            the CRM - not in a personal WhatsApp chat or a notebook. Then everyone sees the same,
            up-to-date list and nothing gets lost.
          </p>
        </div>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Got it</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
