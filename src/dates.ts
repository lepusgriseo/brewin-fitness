// Pure date helpers. All internal math is done on UTC-midnight Date objects so
// there is never any DST/timezone drift; "today" is derived from the local
// calendar day then pinned to UTC midnight. No Obsidian imports.
// (Trimmed copy of the shared Brewin date helpers — plugins can't import each other.)

/** Parse "YYYY-MM-DD" (optionally with trailing time) into a UTC-midnight Date, or null. */
export function parseISO(s: string | null | undefined): Date | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s).trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return new Date(Date.UTC(y, mo - 1, d));
}

/** Format a UTC-midnight Date as "YYYY-MM-DD". */
export function formatISO(d: Date): string {
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const da = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${da}`;
}

/** Coerce an arbitrary frontmatter value (Date | string | number) into an ISO date string or null. */
export function coerceISO(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date) return formatISO(new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())));
  const d = parseISO(String(v));
  return d ? formatISO(d) : null;
}

/** Local calendar "today" as a UTC-midnight Date. Pass an override for deterministic tests. */
export function todayUTC(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

export function todayISO(now: Date = new Date()): string {
  return formatISO(todayUTC(now));
}

const MS_DAY = 86400000;

export function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * MS_DAY);
}

/** 0=Sun … 6=Sat */
export function dayOfWeek(d: Date): number {
  return d.getUTCDay();
}

/** Whole days from a→b (b−a). */
export function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / MS_DAY);
}

/** Shift an ISO date by `days`, or null if unparseable. */
export function shiftISO(iso: string, days: number): string | null {
  const d = parseISO(iso);
  return d ? formatISO(addDays(d, days)) : null;
}

export function isBefore(a: string, b: string): boolean {
  return a < b; // ISO strings compare lexicographically == chronologically
}
export function isAfter(a: string, b: string): boolean {
  return a > b;
}

/** The 7 dates of the week containing `d`, starting at `weekStart` (0=Sun,1=Mon). */
export function weekDates(d: Date, weekStart: number): Date[] {
  const dow = dayOfWeek(d);
  const back = (dow - weekStart + 7) % 7;
  const start = addDays(d, -back);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Weekday header labels ordered from `weekStart`. */
export function weekdayHeaders(weekStart: number): string[] {
  const base = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return Array.from({ length: 7 }, (_, i) => base[(weekStart + i) % 7]);
}
