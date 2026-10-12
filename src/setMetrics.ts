// The single source of measurement-type polymorphism. Every place that needs to
// interpret a logged set (volume, headline metric, pace, formatting) goes through
// here, so adding a MeasurementType means editing exactly one file. No Obsidian imports.

import { epley, round1 } from "./oneRepMax";
import { LoggedSet, MeasurementType } from "./types";

const n = (v: number | null | undefined): number => (typeof v === "number" && isFinite(v) ? v : 0);

/** Best-effort measurement type from the fields a set actually carries. */
export function inferMeasurement(set: LoggedSet): MeasurementType {
  if (set.distance != null || set.time != null) return "cardio-distance";
  if (set.duration != null) return "timed-hold";
  if (set.weight != null && set.reps != null) return "weighted-reps";
  return "bodyweight-reps";
}

function typeOf(set: LoggedSet, type?: MeasurementType): MeasurementType {
  return type ?? inferMeasurement(set);
}

/** A tonnage-like "work done" figure for one set, comparable within its type. */
export function setVolume(set: LoggedSet, type?: MeasurementType): number {
  switch (typeOf(set, type)) {
    case "weighted-reps":
      return n(set.reps) * n(set.weight);
    case "bodyweight-reps":
      // "0 kg" means no added load, not a zero multiplier — it was zeroing whole sessions.
      return n(set.reps) * (n(set.weight) > 0 ? n(set.weight) : 1);
    case "timed-hold":
      return n(set.duration);
    case "cardio-distance":
      return n(set.distance);
  }
}

/** The headline number shown/plotted for a single set. */
export function primaryMetric(set: LoggedSet, type?: MeasurementType): number {
  switch (typeOf(set, type)) {
    case "weighted-reps":
      return n(set.weight);
    case "bodyweight-reps":
      return n(set.reps);
    case "timed-hold":
      return n(set.duration);
    case "cardio-distance":
      return n(set.distance);
  }
}

/** Estimated 1RM for a set (only meaningful for weighted reps); 0 otherwise. */
export function e1rmForSet(set: LoggedSet): number {
  return epley(n(set.weight), n(set.reps));
}

/** Pace in minutes per km, or null when distance/time are missing. */
export function setPace(set: LoggedSet): number | null {
  const dist = n(set.distance);
  const secs = n(set.time);
  if (dist <= 0 || secs <= 0) return null;
  return secs / 60 / dist;
}

/** Format min/km pace as "M:SS". */
export function formatPace(minPerKm: number): string {
  const total = Math.round(minPerKm * 60);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function fmtDuration(secs: number): string {
  const s = Math.round(secs);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r ? `${m}m ${r}s` : `${m}m`;
}

/** Human-readable one-liner for a logged set. */
export function formatSet(set: LoggedSet, type?: MeasurementType): string {
  switch (typeOf(set, type)) {
    case "weighted-reps":
      return `${n(set.reps)} × ${round1(n(set.weight))}`;
    case "bodyweight-reps":
      return n(set.weight) > 0 ? `${n(set.reps)} reps +${round1(n(set.weight))}` : `${n(set.reps)} reps`;
    case "timed-hold":
      return n(set.weight) > 0 ? `${fmtDuration(n(set.duration))} +${round1(n(set.weight))}` : fmtDuration(n(set.duration));
    case "cardio-distance": {
      const pace = setPace(set);
      const dist = `${Math.round(n(set.distance) * 100) / 100} km`;
      const vest = n(set.weight) > 0 ? ` +${round1(n(set.weight))}` : "";
      return (pace != null ? `${dist} @ ${formatPace(pace)}/km` : dist) + vest;
    }
  }
}

/** Which input fields the session logger should show for a measurement type. */
export function fieldsFor(type: MeasurementType): Array<keyof LoggedSet> {
  switch (type) {
    case "weighted-reps":
      return ["reps", "weight", "rpe"];
    case "bodyweight-reps":
      return ["reps", "weight"];
    case "timed-hold":
      return ["duration", "weight"];
    case "cardio-distance":
      // `weight` is here for the weighted ruck, whose progression variable is the vest rather than
      // the distance. A plain run simply leaves it blank.
      return ["distance", "time", "weight", "ascent", "hr"];
  }
}
