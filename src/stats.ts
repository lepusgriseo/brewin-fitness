// Pure aggregates + PR detection. PRs are DERIVED from the logged sets, never
// stored, so editing a session can never leave a stale record behind. No Obsidian imports.

import { sameLink } from "./links";
import { hasResult } from "./logging";
import { e1rmForSet, inferMeasurement, setPace, setVolume } from "./setMetrics";
import { round1 } from "./oneRepMax";
import { Plan, Session } from "./types";
import { dayList, isRestDay, slotsForDate, WEEKDAYS } from "./schedule";
import { parseISO, formatISO, addDays, dayOfWeek } from "./dates";
import { sortByDate } from "./progression";

export type PRKind = "weight" | "e1rm" | "reps" | "hold" | "distance" | "pace";

export interface PR {
  dateISO: string;
  kind: PRKind;
  value: number;
}

/** Total tonnage-ish volume across every set in a session. */
export function sessionVolume(session: Session): number {
  return session.sets.reduce((a, s) => a + setVolume(s), 0);
}

/** Session duration in minutes: prefer logged vitals, else 0. */
export function sessionDuration(session: Session): number {
  return session.vitals.totalTime ?? 0;
}

/**
 * Chronological personal records for one exercise. A set sets a PR when its
 * metric strictly beats every prior set (ties are not PRs). Which kinds apply
 * depends on the inferred measurement type of the sets.
 */
export function personalRecords(sessions: Session[], exerciseName: string): PR[] {
  const out: PR[] = [];
  const best: Partial<Record<PRKind, number>> = {};

  for (const session of sortByDate(sessions)) {
    // A record is a best effort. Tally sets are deliberately easy ones, kept out like they are
    // kept out of "what to beat".
    if (session.kind === "tally") continue;
    for (const set of session.sets) {
      if (!sameLink(set.exercise, exerciseName)) continue;
      const type = inferMeasurement(set);

      const consider = (kind: PRKind, value: number | null, better: (a: number, b: number) => boolean) => {
        if (value == null || !isFinite(value) || value <= 0) return;
        const prev = best[kind];
        if (prev == null || better(value, prev)) {
          best[kind] = value;
          out.push({ dateISO: session.date, kind, value: round1(value) });
        }
      };

      const gt = (a: number, b: number) => a > b;
      const lt = (a: number, b: number) => a < b;

      if (type === "weighted-reps") {
        consider("weight", set.weight, gt);
        consider("e1rm", e1rmForSet(set), gt);
      } else if (type === "bodyweight-reps") {
        consider("reps", set.reps, gt);
      } else if (type === "timed-hold") {
        consider("hold", set.duration, gt);
      } else {
        consider("distance", set.distance, gt);
        consider("pace", setPace(set), lt); // lower is better
      }
    }
  }
  return out;
}

/** The single best value per PR kind for an exercise (for headline "PR" badges). */
export function bestRecords(sessions: Session[], exerciseName: string): Partial<Record<PRKind, PR>> {
  const out: Partial<Record<PRKind, PR>> = {};
  for (const pr of personalRecords(sessions, exerciseName)) out[pr.kind] = pr; // last write wins == best so far
  return out;
}

// ── The records board ──────────────────────────────────────────────────────

/** The order a row lists its records in. */
export const PR_ORDER: PRKind[] = ["weight", "e1rm", "reps", "hold", "distance", "pace"];

export interface RecordRow {
  exercise: string;
  /** The best of each kind this exercise has, in PR_ORDER. */
  records: PR[];
  /** The date of its most recent record. */
  latest: string;
}

/**
 * Every exercise's records, newest record first (then by name): the board's rows. Tally sets don't
 * count, as for personalRecords. Names are as the sets write them, first spelling seen.
 */
export function recordBoard(sessions: Session[]): RecordRow[] {
  const names = new Map<string, string>();
  for (const s of sessions) {
    if (s.kind === "tally") continue;
    for (const set of s.sets) if (hasResult(set) && set.exercise && !names.has(set.exercise.toLowerCase())) names.set(set.exercise.toLowerCase(), set.exercise);
  }
  const rows: RecordRow[] = [];
  for (const name of names.values()) {
    const best = bestRecords(sessions, name);
    const records = PR_ORDER.map((k) => best[k]).filter((r): r is PR => !!r);
    if (!records.length) continue;
    rows.push({ exercise: name, records, latest: records.map((r) => r.dateISO).sort().reverse()[0] });
  }
  return rows.sort((a, b) => b.latest.localeCompare(a.latest) || a.exercise.localeCompare(b.exercise));
}

export interface Adherence {
  scheduled: number;
  completed: number;
  ratio: number; // 0..1
}

/**
 * A session counts once it holds something — or was explicitly finished. A session opened and
 * abandoned without a single value is not training.
 */
export function sessionCounts(s: Session): boolean {
  // A tally is work, but not a session the plan asked for: ten push-ups on the hour must never
  // tick off a missed evening workout in adherence or in the shared backlog. The daily workout
  // sits outside the plan for the same reason: it never fills a slot, and is counted on its own.
  if (s.kind === "tally" || s.kind === "daily") return false;
  return isLogged(s);
}

/** Finished, or holding at least one result: a session opened and abandoned empty is not training. */
export function isLogged(s: Session): boolean {
  return s.status === "complete" || s.sets.some(hasResult);
}

/**
 * How many scheduled *sessions* in [startISO, endISO] were logged, versus how many were scheduled.
 * Inclusive range.
 *
 * Counted per session rather than per day: a day with a morning PT session and an evening lift is
 * two sessions, and logging only the morning one is half a day, not a whole one. Which routine was
 * logged does not matter — swapping the strength evening for the bodyweight one still counts —
 * so a day completes min(slots, sessions logged that day).
 */
export function planAdherence(plan: Plan, sessions: Session[], startISO: string, endISO: string): Adherence {
  const start = parseISO(startISO);
  const end = parseISO(endISO);
  if (!start || !end || start > end) return { scheduled: 0, completed: 0, ratio: 0 };

  const perDay = new Map<string, number>();
  for (const s of sessions) if (sessionCounts(s)) perDay.set(s.date, (perDay.get(s.date) ?? 0) + 1);
  let scheduled = 0;
  let completed = 0;

  for (let d = start; d <= end; d = addDays(d, 1)) {
    const iso = formatISO(d);
    const slots = slotsForDate(plan, iso).length;
    if (!slots) continue;
    scheduled += slots;
    completed += Math.min(slots, perDay.get(iso) ?? 0);
  }
  return { scheduled, completed, ratio: scheduled ? completed / scheduled : 0 };
}

/**
 * Scheduled (non-rest) days in the trailing `windowDays` before `todayISO` — today excluded,
 * since a day isn't "missed" until it's over — with no logged session. A backward-looking
 * sibling to `planAdherence`'s range, purpose-built for "how far behind right now" rather than a
 * historical ratio. Built directly on `planAdherence` so the day-walk logic lives in one place.
 */
export function missedSessionsInWindow(plan: Plan | null, sessions: Session[], todayISO: string, windowDays: number): number {
  if (!plan || windowDays <= 0) return 0;
  const today = parseISO(todayISO);
  if (!today) return 0;
  const end = formatISO(addDays(today, -1));
  const start = formatISO(addDays(today, -windowDays));
  const a = planAdherence(plan, sessions, start, end);
  return a.scheduled - a.completed;
}

/** Count of distinct days a plan schedules any training on. */
export function trainingDaysPerWeek(plan: Plan): number {
  return WEEKDAYS.filter((d) => routinesOn(plan, d).length > 0).length;
}

/** Count of sessions a plan schedules per week — two on a morning-and-evening day. */
export function sessionsPerWeek(plan: Plan): number {
  return WEEKDAYS.reduce((n, d) => n + routinesOn(plan, d).length, 0);
}

function routinesOn(plan: Plan, day: (typeof WEEKDAYS)[number]): string[] {
  return dayList(plan.schedule[day] ?? null).filter((v): v is string => typeof v === "string" && v !== "rest");
}

// ── The week at a glance ─────────────────────────────────────────────────────

export type SlotState = "done" | "missed" | "today" | "upcoming";

export interface DaySlot {
  routine: string;
  state: SlotState;
  /** The session that satisfied it, when there is one. */
  sessionPath: string | null;
}

export interface WeekDay {
  date: string;
  isToday: boolean;
  rest: boolean;
  slots: DaySlot[];
  /** Sessions that day which no slot asked for — an extra, or the only training on a rest day. */
  extras: Session[];
}

/**
 * The seven days of the current week, each with its scheduled sessions and their state.
 *
 * Matching is by routine first, then — so a swapped evening still counts — any leftover session
 * that day fills any leftover slot in order. A session that fills no slot is reported as an extra.
 */
export function weekStatus(plan: Plan | null, sessions: Session[], todayISO: string, firstDayOfWeek: number): WeekDay[] {
  const today = parseISO(todayISO);
  if (!today) return [];
  const back = (dayOfWeek(today) - firstDayOfWeek + 7) % 7;
  const start = addDays(today, -back);
  const out: WeekDay[] = [];
  for (let i = 0; i < 7; i++) {
    const iso = formatISO(addDays(start, i));
    const logged = sessions.filter((s) => s.date === iso && sessionCounts(s));
    const unused = [...logged];
    const routines = plan ? slotsForDate(plan, iso) : [];
    const slots: DaySlot[] = routines.map((routine) => {
      const k = unused.findIndex((s) => sameLink(s.routine, routine));
      const hit = k >= 0 ? unused.splice(k, 1)[0] : null;
      return { routine, state: "missed", sessionPath: hit?.path ?? null };
    });
    for (const slot of slots) {
      if (!slot.sessionPath && unused.length) slot.sessionPath = unused.shift()!.path;
      slot.state = slot.sessionPath ? "done" : iso < todayISO ? "missed" : iso === todayISO ? "today" : "upcoming";
    }
    out.push({ date: iso, isToday: iso === todayISO, rest: !!plan && isRestDay(plan, iso), slots, extras: unused });
  }
  return out;
}

/** True when a specific set is the record-setting set for a kind (used for chart dots). */
export function isPR(records: PR[], dateISO: string, kind: PRKind, value: number): boolean {
  return records.some((r) => r.kind === kind && r.dateISO === dateISO && Math.abs(r.value - round1(value)) < 1e-6);
}
