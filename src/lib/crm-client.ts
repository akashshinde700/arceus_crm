"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Requests that wait for an AI answer: the server gives the AI up to 90s. */
export const AI_TIMEOUT_MS = 120_000;
/** Long admin jobs (enrichment passes) that run while the button waits. */
export const LONG_JOB_TIMEOUT_MS = 300_000;

export type ApiFetchOptions = RequestInit & {
  /** How long to wait before giving up (default 20s). */
  timeoutMs?: number;
};

/** Small fetch helper with JSON + error handling.
 * Adds a 20s timeout (override with `timeoutMs`, e.g. AI calls) so buttons
 * never hang forever on flaky mobile networks, and a friendly message when
 * the device is offline. */
export async function apiFetch<T>(url: string, options?: ApiFetchOptions): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("You are offline. Check your internet connection and try again.");
  }
  const { timeoutMs = 20_000, ...init } = options ?? {};
  const timeoutSignal = typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(timeoutMs) : undefined;
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
    ...(timeoutSignal && !init.signal ? { signal: timeoutSignal } : {}),
  }).catch((e: unknown) => {
    if (e instanceof DOMException && e.name === "TimeoutError") {
      throw new Error(
        timeoutMs > 20_000
          ? "This is taking longer than usual. Please try again in a minute."
          : "Request timed out. Please try again."
      );
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      throw new Error("You are offline. Check your internet connection and try again.");
    }
    throw new Error(e instanceof Error ? e.message : "Network request failed");
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(json?.error || `Request failed (${res.status})`);
  }
  return json as T;
}

/** Simple data hook with loading state + manual refetch */
export function useApi<T>(url: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(Boolean(url));
  const [error, setError] = useState<string | null>(null);

  // Only the newest request may write state: a slow response for an old
  // search/filter must never overwrite the result of a newer one.
  const latest = useRef(0);

  const refetch = useCallback(async () => {
    const ticket = ++latest.current;
    if (!url) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setError(null);
      const result = await apiFetch<T>(url);
      if (ticket === latest.current) setData(result);
    } catch (e) {
      if (ticket === latest.current) setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    const t = setTimeout(() => {
      void refetch();
    }, 0);
    return () => clearTimeout(t);
  }, [refetch, ...deps]);

  return { data, loading, error, refetch, setData };
}

/** Format currency (INR default) */
export function formatMoney(value: number, currency = "INR"): string {
  if (currency === "INR") {
    if (value >= 10000000) return `₹${(value / 10000000).toFixed(2)}Cr`;
    if (value >= 100000) return `₹${(value / 100000).toFixed(2)}L`;
    if (value >= 1000) return `₹${(value / 1000).toFixed(1)}K`;
    return `₹${Math.round(value)}`;
  }
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) + ", " + d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
}

export function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(iso);
}

export function dueLabel(iso: string): { text: string; tone: "overdue" | "today" | "soon" | "later" } {
  const now = new Date();
  const due = new Date(iso);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDue = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const dayDiff = Math.round((startOfDue.getTime() - startOfToday.getTime()) / 86400000);
  if (dayDiff < 0) return { text: `Overdue by ${Math.abs(dayDiff)}d`, tone: "overdue" };
  if (dayDiff === 0) return { text: `Today, ${due.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}`, tone: "today" };
  if (dayDiff === 1) return { text: "Tomorrow", tone: "soon" };
  if (dayDiff <= 7) return { text: `In ${dayDiff} days`, tone: "soon" };
  return { text: formatDate(iso), tone: "later" };
}

export function initials(name: string): string {
  return name
    .split(" ")
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/** Build wa.me deep link (works on desktop + mobile) */
export function waLink(phone: string, message: string): string {
  const digits = phone.replace(/[^0-9]/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

/** Fill {{name}} etc. templates */
export function fillTemplate(tpl: string, contact?: { name?: string | null; company?: string | null } | null): string {
  if (!contact) return tpl;
  return tpl
    .replace(/\{\{\s*name\s*\}\}/g, contact.name?.split(" ")[0] || "there")
    .replace(/\{\{\s*company\s*\}\}/g, contact.company || "your company");
}
