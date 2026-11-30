// What a stretch of days held in training, for the weekly and monthly review notes: how much of
// the plan was logged, the sessions, the through-the-day tallies, the activities by type, and
// any personal record set. A record here is a best that beat an earlier best — a first-ever set
// is where an exercise starts, not a record.
// Pure: no Obsidian imports.

import { Activity } from "./activity";
import { shiftISO } from "./dates";
import { hasResult } from "./logging";
import { Adherence, personalRecords, planAdherence, PRKind, sessionVolume } from "./stats";
import { dailyRange, DailyRange } from "./daily";
import { cooldownCount } from "./cooldown";
import { Plan, Session, Weekday } from "./types";

export interface FitnessRange {
  from: string;
  to: string;
  /**
   * The active plan and how much of it was logged. A plan keeps no history of the plans before
   * it, so adherence covers only the part of the range since the plan was created, and only days
   * that are over (today is not missed yet). Null with no active plan.
   */
  plan: { path: string; name: string; from: string; to: string; adherence: Adherence } | null;
  /** The daily workout outside the plan: days done of days due. Null when there is none. */
  daily: DailyRange | null;
  /** Workouts in the range, by date. Tallies are under `tally`, the daily workout under `daily`. */
  sessions: { path: string; date: string; routine: string | null; complete: boolean; sets: number; setsDone: number; volume: number }[];
  /** Tally totals per exercise: reps, seconds or km, whichever the exercise is measured in. */
  tally: { exercise: string; field: "reps" | "duration" | "distance"; amount: number; sets: number; days: number }[];
  /** Activities (Garmin or by hand) grouped by type, most frequent first. */
  activities: { label: string; count: number; distanceKm: number; durationMin: number }[];
  /** Records set in the range: the best in the range against the best before it. */
  records: { date: string; exercise: string; kind: PRKind; value: number; previous: number }[];
  /** Finished workouts (daily ones included, tallies not) and how many a cool-down followed. */
  cooldown: { done: number; of: number };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function fitnessRange(o: {
  from: string;
  to: string;
  today: string;
  plan: Plan | null;
  sessions: Session[];
  activities: Activity[];
  /** The daily workout's routine name and days; absent means none is set. */
  daily?: { routine: string | null; days: Weekday[] };
}): FitnessRange {
  const inRange = (d: string) => d >= o.from && d <= o.to;
  const workouts = o.sessions.filter((s) => s.kind !== "tally");

  let plan: FitnessRange["plan"] = null;
  if (o.plan) {
    const created = o.plan.created?.slice(0, 10) ?? null;
    const since = created && created > o.from ? created : o.from;
    const yesterday = shiftISO(o.today, -1) ?? o.today;
    const until = o.to < yesterday ? o.to : yesterday;
    plan = {
      path: o.plan.path,
      name: o.plan.name,
      from: since,
      to: until,
      adherence: since <= until ? planAdherence(o.plan, o.sessions, since, until) : { scheduled: 0, completed: 0, ratio: 0 },
    };
  }

  const sessions = workouts
    .filter((s) => s.kind !== "daily" && inRange(s.date))
    .sort((a, b) => a.date.localeCompare(b.date) || a.path.localeCompare(b.path))
    .map((s) => ({
      path: s.path,
      date: s.date,
      routine: s.routine,
      complete: s.status === "complete",
      sets: s.sets.length,
      setsDone: s.sets.filter((x) => x.done || hasResult(x)).length,
      volume: Math.round(sessionVolume(s)),
    }));

  const tallies = new Map<string, { field: "reps" | "duration" | "distance"; amount: number; sets: number; days: Set<string> }>();
  for (const s of o.sessions) {
    if (s.kind !== "tally" || !inRange(s.date)) continue;
    for (const x of s.sets) {
      if (!x.done) continue;
      const field = x.reps != null ? "reps" : x.duration != null ? "duration" : "distance";
      const t = tallies.get(x.exercise) ?? { field, amount: 0, sets: 0, days: new Set<string>() };
      t.amount += Number(x[field] ?? 0);
      t.sets++;
      t.days.add(s.date);
      tallies.set(x.exercise, t);
    }
  }
  const tally = [...tallies]
    .map(([exercise, t]) => ({ exercise, field: t.field, amount: round1(t.amount), sets: t.sets, days: t.days.size }))
    .sort((a, b) => b.sets - a.sets || a.exercise.localeCompare(b.exercise));

  const byLabel = new Map<string, { count: number; distanceKm: number; durationMin: number }>();
  for (const a of o.activities) {
    if (!inRange(a.date)) continue;
    const b = byLabel.get(a.label) ?? { count: 0, distanceKm: 0, durationMin: 0 };
    b.count++;
    b.distanceKm += a.distanceKm ?? 0;
    b.durationMin += a.durationMin ?? 0;
    byLabel.set(a.label, b);
  }
  const activities = [...byLabel]
    .map(([label, b]) => ({ label, count: b.count, distanceKm: round1(b.distanceKm), durationMin: Math.round(b.durationMin) }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const records: FitnessRange["records"] = [];
  const upToEnd = workouts.filter((s) => s.date <= o.to);
  const exercises = new Set(workouts.filter((s) => inRange(s.date)).flatMap((s) => s.sets.map((x) => x.exercise)));
  for (const exercise of [...exercises].sort()) {
    const prs = personalRecords(upToEnd, exercise);
    for (const kind of new Set(prs.map((p) => p.kind))) {
      const ofKind = prs.filter((p) => p.kind === kind);
      const before = ofKind.filter((p) => p.dateISO < o.from).pop();
      const within = ofKind.filter((p) => inRange(p.dateISO)).pop();
      if (before && within) records.push({ date: within.dateISO, exercise, kind, value: within.value, previous: before.value });
    }
  }
  records.sort((a, b) => a.date.localeCompare(b.date) || a.exercise.localeCompare(b.exercise));

  const daily = dailyRange(o.sessions, o.from, o.to, o.today, o.daily?.days ?? [], o.daily?.routine ?? null);
  const cooldown = cooldownCount(o.sessions, o.from, o.to);
  return { from: o.from, to: o.to, plan, daily, sessions, tally, activities, records, cooldown };
}
