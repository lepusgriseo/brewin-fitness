// Tallying small sets through a day — ten push-ups every waking hour, say. Pure, no Obsidian imports.
//
// A day's tally is one session note of kind "tally", one set per entry with the time it was
// logged. That keeps it real data — it charts with everything else — while `sessionCounts` and
// `benchmarkFor` keep it out of plan adherence and out of "last time" for workouts.

import { sameLink } from "./links";
import { LoggedSet, MeasurementType, Session } from "./types";

export const TALLY_LABEL = "Daily Tally";

export type TallyField = "reps" | "duration" | "distance";

/** What a tally adds up: reps for rep exercises, seconds for holds, kilometres for cardio. */
export function tallyField(type: MeasurementType): TallyField {
  switch (type) {
    case "weighted-reps":
    case "bodyweight-reps":
      return "reps";
    case "timed-hold":
      return "duration";
    case "cardio-distance":
      return "distance";
  }
}

export function defaultTallyAmount(type: MeasurementType): number {
  return tallyField(type) === "reps" ? 10 : tallyField(type) === "duration" ? 30 : 1;
}

function tallySetsOf(session: Session | null | undefined, exercise: string): LoggedSet[] {
  if (!session || session.kind !== "tally") return [];
  return session.sets.filter((s) => sameLink(s.exercise, exercise));
}

/** The amount the button offers: whatever you tallied last time for it, else the default. */
export function tallyAmount(sessions: Session[], exercise: string, type: MeasurementType): number {
  const field = tallyField(type);
  const tallies = sessions.filter((s) => s.kind === "tally").sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  for (const s of tallies) {
    const sets = tallySetsOf(s, exercise);
    for (let i = sets.length - 1; i >= 0; i--) {
      const v = sets[i][field];
      if (typeof v === "number" && v > 0) return v;
    }
  }
  return defaultTallyAmount(type);
}

export interface TallyDay {
  total: number;
  sets: number;
  /** "HH:MM" of the most recent set, or null. */
  last: string | null;
  /** Hours of the day (0–23) with at least one set. */
  hours: Set<number>;
}

export function tallyDay(session: Session | null | undefined, exercise: string, type: MeasurementType): TallyDay {
  const field = tallyField(type);
  const sets = tallySetsOf(session, exercise);
  const hours = new Set<number>();
  let total = 0;
  let last: string | null = null;
  for (const s of sets) {
    const v = s[field];
    if (typeof v === "number") total += v;
    if (s.at) {
      hours.add(Number(s.at.slice(0, s.at.indexOf(":"))));
      if (!last || s.at > last) last = s.at;
    }
  }
  return { total: Math.round(total * 100) / 100, sets: sets.length, last, hours };
}

/** Waking hours "06:00"–"22:00" → [6, 7, …, 21]: the hours a set can fall in (end exclusive). */
export function wakingHours(start: string, end: string): number[] {
  const s = Number(start.split(":")[0]);
  const e = Number(end.split(":")[0]);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return [];
  return Array.from({ length: e - s }, (_, i) => s + i);
}

export type HourState = "done" | "missed" | "now" | "upcoming";

/**
 * One cell per waking hour: done if a set was logged in it, otherwise missed (past), now, or
 * upcoming. On a day other than today, nothing is "now" or "upcoming".
 */
export function hourStrip(day: TallyDay, hours: number[], nowMinutes: number, isToday: boolean): { hour: number; state: HourState }[] {
  const current = Math.floor(nowMinutes / 60);
  return hours.map((hour) => ({
    hour,
    state: day.hours.has(hour)
      ? "done"
      : !isToday || hour < current
        ? "missed"
        : hour === current
          ? "now"
          : "upcoming",
  }));
}

/** The day's total for each date given — a week's worth, for the "how is the trial going" row. */
export function totalsByDay(sessions: Session[], exercise: string, type: MeasurementType, dates: string[]): number[] {
  const byDate = new Map(sessions.filter((s) => s.kind === "tally").map((s) => [s.date, s]));
  return dates.map((d) => tallyDay(byDate.get(d), exercise, type).total);
}

/** A tally entry: the amount in its field, stamped with the time it was logged. */
export function tallySet(exercise: string, type: MeasurementType, amount: number, at: string): LoggedSet {
  const field = tallyField(type);
  return {
    exercise,
    reps: field === "reps" ? amount : null,
    weight: null,
    rpe: null,
    duration: field === "duration" ? amount : null,
    distance: field === "distance" ? amount : null,
    time: null,
    ascent: null,
    hr: null,
    done: true,
    at,
  };
}

/** "HH:MM" in local time. */
export function clockNow(now: Date = new Date()): string {
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

/** An amount in its own unit: "10", "30s", "1.5 km". */
export function formatTally(v: number, type: MeasurementType): string {
  const f = tallyField(type);
  if (f === "duration") return v >= 60 ? `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, "0")}` : `${Math.round(v)}s`;
  if (f === "distance") return `${Math.round(v * 100) / 100} km`;
  return String(Math.round(v));
}
