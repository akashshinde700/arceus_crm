import type { NextRequest } from "next/server";

/**
 * Tiny in-memory failure limiter for credential endpoints (login, API-secret
 * login, password change). Counts FAILED attempts per key in a sliding window;
 * a success clears the key. Per process - the app runs as a single PM2
 * process, which is enough to stop online password guessing.
 */

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 8;
const failures = new Map<string, number[]>();

export function clientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for") || "";
  return fwd.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
}

function recent(key: string): number[] {
  const now = Date.now();
  const list = (failures.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length) failures.set(key, list);
  else failures.delete(key);
  return list;
}

/** Seconds until the key may try again, or 0 when it is not blocked. */
export function retryAfterSec(key: string): number {
  const list = recent(key);
  if (list.length < MAX_FAILURES) return 0;
  return Math.max(1, Math.ceil((list[0] + WINDOW_MS - Date.now()) / 1000));
}

export function recordFailure(key: string): void {
  const list = recent(key);
  list.push(Date.now());
  failures.set(key, list);
  // keep memory bounded under a spray of random keys
  if (failures.size > 5000) {
    const oldest = failures.keys().next().value;
    if (oldest) failures.delete(oldest);
  }
}

export function clearFailures(key: string): void {
  failures.delete(key);
}
