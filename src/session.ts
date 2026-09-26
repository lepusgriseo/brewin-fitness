// Pure Session <-> frontmatter mapping. No Obsidian imports so it is unit-testable.
// Logged sets live as a frontmatter YAML list of objects, and vitals as a nested
// object — both round-trip through Obsidian's processFrontMatter.

import { coerceISO } from "./dates";
import { parseWikiLink, toWikiLink } from "./links";
import { ensureTag } from "./exercise";
import { LoggedSet, Session, SessionStatus, SessionVitals } from "./types";

export const SESSION_TAG = "brewin-session";

function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}

function asStatus(v: unknown): SessionStatus {
  const s = String(v ?? "planned").toLowerCase();
  return s === "active" || s === "complete" ? (s as SessionStatus) : "planned";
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
  };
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

export function sessionFromFrontmatter(fm: Record<string, unknown>, path: string, basename: string): Session {
  const list = Array.isArray(fm.sets) ? fm.sets : [];
  const sets = list.map(setFromObject).filter((s): s is LoggedSet => s != null);
  return {
    path,
    date: coerceISO(fm.date) ?? basename.slice(0, 10),
    routine: parseWikiLink(fm.routine),
    plan: parseWikiLink(fm.plan),
    status: asStatus(fm.status),
    sets,
    vitals: vitalsFrom(fm.vitals),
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
  fm.date = session.date;
  if (session.routine) fm.routine = toWikiLink(session.routine);
  if (session.plan) fm.plan = toWikiLink(session.plan);
  fm.status = session.status;
  fm.sets = session.sets.map(setToObject);
  fm.vitals = vitalsToObject(session.vitals);
}
