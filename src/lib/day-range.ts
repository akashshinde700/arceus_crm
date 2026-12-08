/**
 * Calendar-day boundaries in the user's time zone.
 *
 * The server runs in UTC, but the team works in India (UTC+5:30). Using the
 * server's local midnight made "today" start at 05:30 IST, so between
 * midnight and 05:30 the Overdue / Today / Upcoming buckets were a day off,
 * and the AI counted today's follow-ups as overdue.
 *
 * Offsets use the JavaScript `Date#getTimezoneOffset()` convention: minutes to
 * ADD to local time to get UTC. India is -330. The browser sends its own value
 * (`?tz=`) so every user gets their own "today"; the server falls back to
 * CRM_TZ_OFFSET_MINUTES, then India.
 */

export const IST_TZ_OFFSET_MIN = -330;

/** IANA zone for formatting dates in server-side text (AI context, messages). */
export const CRM_TIME_ZONE = "Asia/Kolkata";

const DAY_MS = 86_400_000;

export function configuredTzOffset(): number {
  return envDefault();
}

function envDefault(): number {
  const raw = typeof process !== "undefined" ? process.env?.CRM_TZ_OFFSET_MINUTES : undefined;
  const n = raw === undefined || raw === "" ? NaN : Number(raw);
  return Number.isFinite(n) && Math.abs(n) <= 840 ? Math.trunc(n) : IST_TZ_OFFSET_MIN;
}

/** Parse a `?tz=` value (e.g. "-330"). Anything odd falls back to the default zone. */
export function parseTzOffset(value: string | null | undefined): number {
  if (value === null || value === undefined || value.trim() === "") return envDefault();
  const n = Number(value);
  // real zones are within UTC-12 .. UTC+14
  return Number.isFinite(n) && Math.abs(n) <= 840 ? Math.trunc(n) : envDefault();
}

/** Start of the calendar day that contains `at`, in the given zone, as a UTC instant. */
export function startOfDayInZone(at: Date, tzOffsetMin: number = envDefault()): Date {
  const wall = new Date(at.getTime() - tzOffsetMin * 60_000); // wall-clock time in UTC fields
  wall.setUTCHours(0, 0, 0, 0);
  return new Date(wall.getTime() + tzOffsetMin * 60_000);
}

/** Hour of day (0-23) in the given zone. */
export function hourInZone(at: Date, tzOffsetMin: number = envDefault()): number {
  return new Date(at.getTime() - tzOffsetMin * 60_000).getUTCHours();
}

/** Calendar-day stamp (YYYY-MM-DD) in the given zone - single source of truth for nightly jobs. */
export function dayStampInZone(at: Date = new Date(), tzOffsetMin: number = envDefault()): string {
  return new Date(at.getTime() - tzOffsetMin * 60_000).toISOString().slice(0, 10);
}

/** Today's and tomorrow's midnight in the given zone. */
export function dayBounds(now: Date = new Date(), tzOffsetMin: number = envDefault()) {
  const startOfToday = startOfDayInZone(now, tzOffsetMin);
  return { startOfToday, startOfTomorrow: new Date(startOfToday.getTime() + DAY_MS) };
}
