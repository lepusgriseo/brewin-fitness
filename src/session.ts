// Pure Session <-> frontmatter mapping. No Obsidian imports so it is unit-testable.
// Logged sets live as a frontmatter YAML list of objects, and vitals as a nested
// object — both round-trip through Obsidian's processFrontMatter.

import { coerceISO } from "./dates";
import { parseWikiLink, toWikiLink } from "./links";
import { ensureTag } from "./exercise";
import { CooldownEntry, LoggedSet, Routine, Session, SessionKind, SessionStatus, SessionVitals } from "./types";

export const SESSION_TAG = "brewin-session";

function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}

function asStatus(v: unknown): SessionStatus {
  const s = String(v ?? "planned").toLowerCase();
  return s === "active" || s === "complete" ? (s) : "planned";
}

function setFromObject(raw: unknown): LoggedSet | null {
  if (raw == null || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const name = parseWikiLink(o.exercise);
  if (!name) return null;
  return {
    exercise: name,
    reps: num(o.reps),
    weight: num(o.weight),
    rpe: num(o.rpe),
    duration: num(o.duration),
    distance: num(o.distance),
    time: num(o.time),
    ascent: num(o.ascent),
    hr: num(o.hr),
    done: o.done === true || String(o.done).toLowerCase() === "true",
    at: typeof o.at === "string" && /^\d{1,2}:\d{2}$/.test(o.at) ? o.at : null,
  };
}

function cooldownEntryFrom(raw: unknown): CooldownEntry | null {
  if (raw == null || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const name = parseWikiLink(o.exercise);
  if (!name) return null;
  return { exercise: name, seconds: num(o.seconds), left: num(o.left), right: num(o.right) };
}

export function cooldownEntryToObject(e: CooldownEntry): Record<string, unknown> {
  const o: Record<string, unknown> = { exercise: toWikiLink(e.exercise) };
  if (e.seconds != null) o.seconds = e.seconds;
  if (e.left != null) o.left = e.left;
  if (e.right != null) o.right = e.right;
  return o;
}

function vitalsFrom(raw: unknown): SessionVitals {
  const o = (raw ?? {}) as Record<string, unknown>;
  return {
    avgHr: num(o.avg_hr),
    maxHr: num(o.max_hr),
    calories: num(o.calories),
    trainingEffect: num(o.training_effect),
    totalTime: num(o.total_time),
  };
}

function kindOf(v: unknown): SessionKind {
  const k = String(v ?? "").toLowerCase();
  return k === "tally" || k === "daily" ? k : "workout";
}

export function sessionFromFrontmatter(fm: Record<string, unknown>, path: string, basename: string): Session {
  const list = Array.isArray(fm.sets) ? fm.sets : [];
  const sets = list.map(setFromObject).filter((s): s is LoggedSet => s != null);
  const cooldown = (Array.isArray(fm.cooldown) ? fm.cooldown : []).map(cooldownEntryFrom).filter((e): e is CooldownEntry => e != null);
  return {
    path,
    kind: kindOf(fm.kind),
    date: coerceISO(fm.date) ?? basename.slice(0, 10),
    routine: parseWikiLink(fm.routine),
    plan: parseWikiLink(fm.plan),
    status: asStatus(fm.status),
    sets,
    vitals: vitalsFrom(fm.vitals),
    ...(cooldown.length ? { cooldown } : {}),
    created: coerceISO(fm.created),
    modified: coerceISO(fm.modified),
  };
}

/** Serialize a logged set to a snake_case plain object, dropping empty fields. */
export function setToObject(set: LoggedSet): Record<string, unknown> {
  const o: Record<string, unknown> = { exercise: toWikiLink(set.exercise) };
  if (set.reps != null) o.reps = set.reps;
  if (set.weight != null) o.weight = set.weight;
  if (set.rpe != null) o.rpe = set.rpe;
  if (set.duration != null) o.duration = set.duration;
  if (set.distance != null) o.distance = set.distance;
  if (set.time != null) o.time = set.time;
  if (set.ascent != null) o.ascent = set.ascent;
  if (set.hr != null) o.hr = set.hr;
  o.done = set.done;
  if (set.at) o.at = set.at;
  return o;
}

export function vitalsToObject(v: SessionVitals): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  if (v.avgHr != null) o.avg_hr = v.avgHr;
  if (v.maxHr != null) o.max_hr = v.maxHr;
  if (v.calories != null) o.calories = v.calories;
  if (v.trainingEffect != null) o.training_effect = v.trainingEffect;
  if (v.totalTime != null) o.total_time = v.totalTime;
  return o;
}

export function applySessionToFrontmatter(fm: Record<string, unknown>, session: Session): void {
  ensureTag(fm, SESSION_TAG);
  if (session.kind === "tally" || session.kind === "daily") fm.kind = session.kind;
  fm.date = session.date;
  if (session.routine) fm.routine = toWikiLink(session.routine);
  if (session.plan) fm.plan = toWikiLink(session.plan);
  fm.status = session.status;
  fm.sets = session.sets.map(setToObject);
  fm.vitals = vitalsToObject(session.vitals);
  // Only a session with a cool-down gets the key, so every other note keeps its exact shape. One
  // already in the note is never removed here: an entry this cannot read is left as it was written.
  if (session.cooldown?.length) fm.cooldown = session.cooldown.map(cooldownEntryToObject);
}

/** Did a cool-down follow this session? */
export function hasCooldown(session: Pick<Session, "cooldown">): boolean {
  return (session.cooldown ?? []).some((e) => (e.seconds ?? 0) + (e.left ?? 0) + (e.right ?? 0) > 0);
}

export function blankSet(exercise: string, seed: Partial<LoggedSet> = {}): LoggedSet {
  return {
    exercise,
    reps: null,
    weight: null,
    rpe: null,
    duration: null,
    distance: null,
    time: null,
    ascent: null,
    hr: null,
    done: false,
    ...seed,
  };
}

/**
 * Expand a routine into one blank set per target set.
 *
 * Nothing is pre-filled except a fixed distance, which is a parameter of the session rather than a
 * result of it. Seeding reps from the target text is what turned "max in 2 min" into a logged 2,
 * and since sets are rarely ticked, a seeded value on a skipped exercise was indistinguishable from
 * one that had been performed. Targets and last time's numbers appear as suggestions in each box.
 */
export function seedSets(routine: Routine, lastCourse: (exercise: string) => number | null = () => null): LoggedSet[] {
  const out: LoggedSet[] = [];
  for (const re of routine.exercises) {
    const count = Math.max(1, re.targetSets ?? 1);
    // The course you actually ran last time beats the one the routine prescribes: the plan says
    // "pick one distance and keep it", and the distance picked in practice was 2.04 km, not 2.414.
    const course = re.targetDistance != null ? lastCourse(re.exercise) ?? re.targetDistance : null;
    const seed: Partial<LoggedSet> = course != null ? { distance: course } : {};
    for (let i = 0; i < count; i++) out.push(blankSet(re.exercise, { ...seed }));
  }
  return out;
}
