// Routine presets to start from: strength, hypertrophy and a calisthenics foundation. Pure, no
// Obsidian imports. Each slot names exercises to try in order, so a preset fits whatever the library
// calls them ("Barbell Back Squat" or plain "Squat"); a slot with none in the library is left out and
// named, never invented.

import type { RoutineExercise } from "./types";

export interface PresetSlot {
  /** Exercise names to try, best first. */
  try: string[];
  sets: number;
  reps?: string;
  /** Seconds, for a hold. */
  hold?: number;
  rest: number;
}

export interface Preset {
  id: "strength" | "hypertrophy" | "calisthenics";
  name: string;
  /** What it's for, in one line. */
  about: string;
  slots: PresetSlot[];
}

export const PRESETS: Preset[] = [
  {
    id: "strength",
    name: "Strength 5×5",
    about: "Heavy compound lifts, few reps, long rests. Add weight when every set hits 5.",
    slots: [
      { try: ["Barbell Back Squat", "Squat"], sets: 5, reps: "5", rest: 180 },
      { try: ["Barbell Bench Press", "Bench Press"], sets: 5, reps: "5", rest: 180 },
      { try: ["Barbell Row", "Bent Over Row With Barbell"], sets: 5, reps: "5", rest: 180 },
      { try: ["Overhead Barbell Press", "Military Press", "Barbell Shoulder Press"], sets: 3, reps: "5", rest: 180 },
      { try: ["Barbell Deadlift", "Deadlift"], sets: 1, reps: "5", rest: 180 },
    ],
  },
  {
    id: "hypertrophy",
    name: "Hypertrophy full body",
    about: "Moderate weight for 8–12 reps, shorter rests, more exercises. Add reps, then weight.",
    slots: [
      { try: ["Barbell Back Squat", "Squat", "Leg Press"], sets: 3, reps: "8-12", rest: 120 },
      { try: ["Dumbbell Bench Press", "Barbell Bench Press", "Bench Press"], sets: 3, reps: "8-12", rest: 90 },
      { try: ["Lat Pulldown", "Pull-up", "Barbell Row"], sets: 3, reps: "8-12", rest: 90 },
      { try: ["Romanian Deadlift"], sets: 3, reps: "8-12", rest: 120 },
      { try: ["Dumbbell Shoulder Press", "Overhead Barbell Press"], sets: 3, reps: "10-12", rest: 90 },
      { try: ["Dumbbell Biceps Curl", "Barbell Biceps Curl", "Curl"], sets: 2, reps: "10-15", rest: 60 },
      { try: ["Overhead Dumbbell Triceps Extension", "Triceps Extension", "Lying Ez Bar Triceps Extension"], sets: 2, reps: "10-15", rest: 60 },
    ],
  },
  {
    id: "calisthenics",
    name: "Calisthenics foundation",
    about: "Bodyweight basics for every pattern. Make a slot a ladder to move up to harder versions.",
    slots: [
      { try: ["Squat", "Bodyweight Squat"], sets: 3, reps: "15", rest: 60 },
      { try: ["Push-up", "Incline Push-up"], sets: 3, reps: "8-12", rest: 90 },
      { try: ["Inverted Row", "Ring Row", "Underhand Table Row"], sets: 3, reps: "8-12", rest: 90 },
      { try: ["Reverse Lunge", "Lunge", "Split Squat"], sets: 3, reps: "10", rest: 60 },
      { try: ["Pike Push-up"], sets: 3, reps: "6-10", rest: 90 },
      { try: ["Glute Bridge"], sets: 3, reps: "15", rest: 60 },
      { try: ["Plank"], sets: 3, hold: 30, rest: 60 },
      { try: ["Dead Bug", "Hollow Body Hold"], sets: 3, reps: "10", rest: 60 },
    ],
  },
];

export interface ResolvedPreset {
  rows: RoutineExercise[];
  /** The first name of each slot nothing in the library matched. */
  missing: string[];
}

/** The preset's rows, using the library's own names (matched case-insensitively). */
export function resolvePreset(preset: Preset, library: readonly string[]): ResolvedPreset {
  const byLower = new Map(library.map((n) => [n.toLowerCase(), n]));
  const rows: RoutineExercise[] = [];
  const missing: string[] = [];
  for (const slot of preset.slots) {
    const found = slot.try.map((n) => byLower.get(n.toLowerCase())).find((n): n is string => !!n);
    if (!found || rows.some((r) => r.exercise === found)) {
      if (!found) missing.push(slot.try[0]);
      continue;
    }
    rows.push({
      exercise: found,
      targetSets: slot.sets,
      targetReps: slot.reps ?? null,
      targetWeight: null,
      targetRpe: null,
      targetRest: slot.rest,
      targetTempo: null,
      targetDuration: slot.hold ?? null,
      targetDistance: null,
    });
  }
  return { rows, missing };
}
