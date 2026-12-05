// Pure Exercise <-> frontmatter mapping. No Obsidian imports so it is unit-testable.

import { parseMedia } from "./media";
import { coerceISO } from "./dates";
import { Exercise, Mechanics, MeasurementType } from "./types";

export const EXERCISE_TAG = "brewin-exercise";

const MEASUREMENTS: MeasurementType[] = ["weighted-reps", "bodyweight-reps", "timed-hold", "cardio-distance"];

export function asMeasurement(v: unknown): MeasurementType {
  const s = String(v ?? "").toLowerCase().trim();
  return (MEASUREMENTS as string[]).includes(s) ? (s as MeasurementType) : "weighted-reps";
}

function asMechanics(v: unknown): Mechanics | null {
  const s = String(v ?? "").toLowerCase().trim();
  return s === "compound" || s === "isolation" ? (s) : null;
}

function asStr(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

export function asStringList(v: unknown): string[] {
  if (v == null || v === "") return [];
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  return [String(v).trim()].filter(Boolean);
}

export function exerciseFromFrontmatter(fm: Record<string, unknown>, path: string, basename: string): Exercise {
  const name = typeof fm.name === "string" && fm.name.trim() ? fm.name.trim() : basename;
  return {
    path,
    name,
    measurementType: asMeasurement(fm.measurement_type),
    muscleGroup: asStr(fm.muscle_group),
    secondaryMuscles: asStringList(fm.secondary_muscles),
    equipment: asStr(fm.equipment),
    mechanics: asMechanics(fm.mechanics),
    exerciseType: asStr(fm.exercise_type),
    perSide: fm.per_side === true || /^(true|yes)$/i.test(asStr(fm.per_side)),
    holdSec: positiveSeconds(fm.hold_seconds),
    media: parseMedia(fm.media),
    created: coerceISO(fm.created),
    modified: coerceISO(fm.modified),
  };
}

export function applyExerciseToFrontmatter(fm: Record<string, unknown>, ex: Exercise): void {
  ensureTag(fm, EXERCISE_TAG);
  fm.measurement_type = ex.measurementType;
  fm.muscle_group = ex.muscleGroup;
  fm.secondary_muscles = ex.secondaryMuscles;
  fm.equipment = ex.equipment;
  if (ex.mechanics) fm.mechanics = ex.mechanics;
  else delete fm.mechanics;
  fm.exercise_type = ex.exerciseType;
  // Both are written only when they say something, so other exercises' notes are left as they were.
  if (ex.perSide) fm.per_side = true;
  else delete fm.per_side;
  if (ex.holdSec != null) fm.hold_seconds = ex.holdSec;
  else delete fm.hold_seconds;
  if (ex.media.length) fm.media = ex.media;
  else delete fm.media;
}

/** The exercise type that marks a stretch: only these go into a cool-down. */
export const STRETCH_TYPE = "Stretch";

export function isStretch(ex: Pick<Exercise, "exerciseType">): boolean {
  return ex.exerciseType.trim().toLowerCase() === STRETCH_TYPE.toLowerCase();
}

function positiveSeconds(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

export function ensureTag(fm: Record<string, unknown>, tag: string): void {
  const cur = asStringList(fm.tags).map((t) => t.replace(/^#/, ""));
  if (!cur.includes(tag)) cur.push(tag);
  fm.tags = cur;
}
