// Pure aggregates + PR detection. PRs are DERIVED from the logged sets, never
// stored, so editing a session can never leave a stale record behind. No Obsidian imports.

import { sameLink } from "./links";
import { e1rmForSet, inferMeasurement, setPace, setVolume } from "./setMetrics";
import { round1 } from "./oneRepMax";
import { LoggedSet, Plan, ScheduleValue, Session } from "./types";
import { routineForDate, WEEKDAYS } from "./schedule";
import { parseISO, formatISO, addDays } from "./dates";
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

export interface Adherence {
  scheduled: number;
  completed: number;
  ratio: number; // 0..1
}

/**
 * How many scheduled (non-rest) training days in [startISO, endISO] have a logged
 * session, versus how many were scheduled. Inclusive range.
 */
export function planAdherence(plan: Plan, sessions: Session[], startISO: string, endISO: string): Adherence {
  const start = parseISO(startISO);
  const end = parseISO(endISO);
  if (!start || !end || start > end) return { scheduled: 0, completed: 0, ratio: 0 };

  const logged = new Set(sessions.map((s) => s.date));
  let scheduled = 0;
  let completed = 0;

  for (let d = start; d <= end; d = addDays(d, 1)) {
    const iso = formatISO(d);
    const val: ScheduleValue = routineForDate(plan, iso);
    if (!val || val === "rest") continue;
    scheduled++;
    if (logged.has(iso)) completed++;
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

/** Count of distinct non-rest training days a plan schedules per week. */
export function trainingDaysPerWeek(plan: Plan): number {
  return WEEKDAYS.filter((d) => {
    const v = plan.schedule[d];
    return !!v && v !== "rest";
  }).length;
}

/** True when a specific set is the record-setting set for a kind (used for chart dots). */
export function isPR(records: PR[], dateISO: string, kind: PRKind, value: number): boolean {
  return records.some((r) => r.kind === kind && r.dateISO === dateISO && Math.abs(r.value - round1(value)) < 1e-6);
}
