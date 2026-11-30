// Pure Routine <-> frontmatter mapping. No Obsidian imports so it is unit-testable.

import { coerceISO } from "./dates";
import { parseWikiLink, toWikiLink } from "./links";
import { ensureTag } from "./exercise";
import { Routine, RoutineExercise } from "./types";

export const ROUTINE_TAG = "brewin-routine";

function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}

function str(v: unknown): string | null {
  if (v == null || v === "") return null;
  return String(v).trim() || null;
}

function exerciseEntry(raw: unknown): RoutineExercise | null {
  if (raw == null) return null;
  // Tolerate a bare wikilink string as a target-less entry.
  if (typeof raw === "string") {
    const name = parseWikiLink(raw);
    return name ? blank(name) : null;
  }
  const o = raw as Record<string, unknown>;
  const name = parseWikiLink(o.exercise);
  if (!name) return null;
  return {
    exercise: name,
    targetSets: num(o.target_sets),
    targetReps: str(o.target_reps),
    targetWeight: num(o.target_weight),
    targetRpe: num(o.target_rpe),
    targetRest: num(o.target_rest),
    targetTempo: str(o.target_tempo),
    targetDuration: num(o.target_duration),
    targetDistance: num(o.target_distance),
    ...ladderOf(o.ladder),
  };
}

/** `ladder:` as a list of links; left off the entry entirely when there is none. */
function ladderOf(raw: unknown): { ladder?: string[] } {
  if (!Array.isArray(raw)) return {};
  const rungs = raw.map(parseWikiLink).filter((n): n is string => !!n);
  return rungs.length ? { ladder: rungs } : {};
}

function blank(name: string): RoutineExercise {
  return {
    exercise: name,
    targetSets: null,
    targetReps: null,
    targetWeight: null,
    targetRpe: null,
    targetRest: null,
    targetTempo: null,
    targetDuration: null,
    targetDistance: null,
  };
}

export function routineFromFrontmatter(fm: Record<string, unknown>, path: string, basename: string): Routine {
  const name = typeof fm.name === "string" && fm.name.trim() ? fm.name.trim() : basename;
  const list = Array.isArray(fm.exercises) ? fm.exercises : [];
  const exercises = list.map(exerciseEntry).filter((e): e is RoutineExercise => e != null);
  return {
    path,
    name,
    exercises,
    created: coerceISO(fm.created),
    modified: coerceISO(fm.modified),
  };
}

/** Serialize a routine exercise to a snake_case plain object, dropping null fields. */
export function routineExerciseToObject(re: RoutineExercise): Record<string, unknown> {
  const o: Record<string, unknown> = { exercise: toWikiLink(re.exercise) };
  if (re.targetSets != null) o.target_sets = re.targetSets;
  if (re.targetReps != null) o.target_reps = re.targetReps;
  if (re.targetWeight != null) o.target_weight = re.targetWeight;
  if (re.targetRpe != null) o.target_rpe = re.targetRpe;
  if (re.targetRest != null) o.target_rest = re.targetRest;
  if (re.targetTempo != null) o.target_tempo = re.targetTempo;
  if (re.targetDuration != null) o.target_duration = re.targetDuration;
  if (re.targetDistance != null) o.target_distance = re.targetDistance;
  if (re.ladder?.length) o.ladder = re.ladder.map(toWikiLink);
  return o;
}

export function applyRoutineToFrontmatter(fm: Record<string, unknown>, routine: Routine): void {
  ensureTag(fm, ROUTINE_TAG);
  fm.exercises = routine.exercises.map(routineExerciseToObject);
}
