// Pure Activity <-> frontmatter mapping. No Obsidian imports so it stays testable.
//
// An "activity" is a cardio/whole-session record from Garmin Connect (written by the
// `garmin-sync` script into `00_Systems/Fitness/Activities/`) OR the same shape entered
// by hand via the New-activity modal when Garmin is unreachable (`source: manual`).
// Deliberately separate from a `#brewin-session` — sessions carry per-set gym logging
// and drive volume/PR/adherence; an activity is one row of aggregate metrics.

import { coerceISO } from "./dates";

export const GARMIN_ACTIVITY_TAG = "garmin-activity";

/** Garmin activityType.typeKey -> readable label (fallback: typeKey title-cased). */
export const ACTIVITY_LABELS: Record<string, string> = {
  running: "Run",
  trail_running: "Trail Run",
  treadmill_running: "Treadmill Run",
  track_running: "Track Run",
  indoor_running: "Indoor Run",
  virtual_run: "Virtual Run",
  cycling: "Ride",
  road_biking: "Road Ride",
  mountain_biking: "MTB Ride",
  gravel_cycling: "Gravel Ride",
  indoor_cycling: "Indoor Ride",
  virtual_ride: "Virtual Ride",
  walking: "Walk",
  casual_walking: "Walk",
  speed_walking: "Walk",
  hiking: "Hike",
  strength_training: "Strength",
  indoor_cardio: "Cardio",
  hiit: "HIIT",
  yoga: "Yoga",
  pilates: "Pilates",
  breathwork: "Breathwork",
  lap_swimming: "Swim",
  open_water_swimming: "Open Water Swim",
  elliptical: "Elliptical",
  stair_climbing: "Stair Climb",
  rowing: "Row",
  indoor_rowing: "Indoor Row",
};

/** Labels for which a min/km pace figure makes sense. */
export const PACE_LABELS = new Set([
  "Run", "Trail Run", "Treadmill Run", "Track Run", "Indoor Run", "Virtual Run", "Walk", "Hike",
]);

export function labelFor(typeKey: string): string {
  return ACTIVITY_LABELS[typeKey] ?? typeKey.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export interface Activity {
  path: string;
  date: string; // ISO YYYY-MM-DD
  typeKey: string; // "running"
  label: string; // "Run"
  title: string;
  source: "garmin" | "manual";
  startTime: string | null;
  durationMin: number | null;
  distanceKm: number | null;
  avgHr: number | null;
  maxHr: number | null;
  calories: number | null;
  elevationGainM: number | null;
  avgSpeedKmh: number | null;
  paceMinKm: string | null; // "6:06" (display); use `paceSecPerKm` for maths
  aerobicTe: number | null;
  anaerobicTe: number | null;
  trainingLoad: number | null;
  activityId: number | null;
}

function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function str(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s || null;
}

/** "6:06" -> 366 seconds/km; null if unparseable. */
export function paceSecPerKm(a: Activity): number | null {
  if (a.paceMinKm) {
    const m = /^(\d+):(\d{1,2})$/.exec(a.paceMinKm.trim());
    if (m) return Number(m[1]) * 60 + Number(m[2]);
  }
  if (a.avgSpeedKmh && a.avgSpeedKmh > 0) return Math.round(3600 / a.avgSpeedKmh);
  return null;
}

/** seconds/km -> "M:SS". */
export function formatPaceSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function activityFromFrontmatter(
  fm: Record<string, unknown>,
  path: string,
  basename: string,
): Activity {
  const typeKey = str(fm.activity_type) ?? "unknown";
  return {
    path,
    date: coerceISO(fm.date) ?? basename.slice(0, 10),
    typeKey,
    label: str(fm.activity_label) ?? labelFor(typeKey),
    title: str(fm.title) ?? basename,
    source: String(fm.source).toLowerCase() === "manual" ? "manual" : "garmin",
    startTime: str(fm.start_time),
    durationMin: num(fm.duration_min),
    distanceKm: num(fm.distance_km),
    avgHr: num(fm.avg_hr),
    maxHr: num(fm.max_hr),
    calories: num(fm.calories),
    elevationGainM: num(fm.elevation_gain_m),
    avgSpeedKmh: num(fm.avg_speed_kmh),
    paceMinKm: str(fm.pace_min_km),
    aerobicTe: num(fm.aerobic_te),
    anaerobicTe: num(fm.anaerobic_te),
    trainingLoad: num(fm.training_load),
    activityId: num(fm.activity_id),
  };
}

export interface NewActivityFields {
  date: string;
  typeKey: string;
  title: string;
  durationMin: number | null;
  distanceKm: number | null;
  avgHr: number | null;
  maxHr: number | null;
  calories: number | null;
  elevationGainM: number | null;
  aerobicTe: number | null;
  note: string;
}

/** Build the `.md` for a hand-entered activity (same schema garmin-sync writes). */
export function renderManualActivity(f: NewActivityFields, hubNote: string, nowISO: string): string {
  const label = labelFor(f.typeKey);
  const speed =
    f.distanceKm && f.durationMin ? Math.round((f.distanceKm / (f.durationMin / 60)) * 10) / 10 : null;
  const pace =
    f.distanceKm && f.durationMin && f.distanceKm > 0
      ? formatPaceSec(Math.round((f.durationMin * 60) / f.distanceKm))
      : null;

  const fm: [string, string | number][] = [
    ["date", `"${f.date}"`],
    ["activity_type", `"${f.typeKey}"`],
    ["activity_label", `"${label}"`],
    ["title", `"${(f.title || label).replace(/"/g, "'")}"`],
    ["source", "manual"],
  ];
  const push = (k: string, v: number | null) => {
    if (v != null) fm.push([k, v]);
  };
  push("duration_min", f.durationMin);
  push("distance_km", f.distanceKm);
  push("avg_hr", f.avgHr);
  push("max_hr", f.maxHr);
  push("calories", f.calories);
  push("elevation_gain_m", f.elevationGainM);
  if (speed != null) fm.push(["avg_speed_kmh", speed]);
  if (pace != null && PACE_LABELS.has(label)) fm.push(["pace_min_km", `"${pace}"`]);
  push("aerobic_te", f.aerobicTe);
  fm.push(["garmin_synced", `"${nowISO}"`]);

  const lines = ["---", `up: "[[${hubNote}]]"`, "tags:", `  - ${GARMIN_ACTIVITY_TAG}`];
  for (const [k, v] of fm) lines.push(`${k}: ${v}`);
  lines.push("---", "");
  const heading = `# ${f.date} ${label}` + (f.distanceKm ? ` ${f.distanceKm}km` : "");
  lines.push(heading, "");
  lines.push("| Metric | Value |", "| --- | --- |", `| Type | ${label} |`);
  if (f.durationMin != null) lines.push(`| Duration | ${f.durationMin} min |`);
  if (f.distanceKm != null) lines.push(`| Distance | ${f.distanceKm} km |`);
  if (f.avgHr != null) lines.push(`| Avg / Max HR | ${f.avgHr} / ${f.maxHr ?? "—"} bpm |`);
  if (pace) lines.push(`| Pace | ${pace} /km |`);
  if (f.calories != null) lines.push(`| Calories | ${f.calories} |`);
  if (f.note.trim()) lines.push("", f.note.trim());
  lines.push("");
  return lines.join("\n");
}
