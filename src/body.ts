// Body weight and measurements over time, beside training volume: two charts over the same weeks,
// one above the other (never one chart with two y-axes). Pure, no Obsidian imports.
//
// The numbers live in day notes' frontmatter, where garmin-sync writes weight from a Garmin scale and
// "Log body measurements" writes by hand: weight_kg, body_fat_pct, and tape measurements in cm.

import { sessionVolume } from "./stats";
import type { Session } from "./types";

export interface BodyMeasure {
  key: string;
  label: string;
  unit: "kg" | "%" | "cm";
}

export const BODY_MEASURES: BodyMeasure[] = [
  { key: "weight_kg", label: "Weight", unit: "kg" },
  { key: "body_fat_pct", label: "Body fat", unit: "%" },
  { key: "waist_cm", label: "Waist", unit: "cm" },
  { key: "chest_cm", label: "Chest", unit: "cm" },
  { key: "hips_cm", label: "Hips", unit: "cm" },
  { key: "arm_cm", label: "Arm", unit: "cm" },
  { key: "thigh_cm", label: "Thigh", unit: "cm" },
];

export const KG_TO_LB = 2.20462;

export interface DayValues {
  date: string;
  fm: Record<string, unknown>;
}

/** A measure's readings in [from, to], oldest first. Zero or unreadable values are skipped. */
export function bodyReadings(days: readonly DayValues[], key: string, from: string, to: string): { date: string; value: number }[] {
  const out: { date: string; value: number }[] = [];
  for (const d of days) {
    if (d.date < from || d.date > to) continue;
    const v = d.fm[key];
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
    if (Number.isFinite(n) && n > 0) out.push({ date: d.date, value: n });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

const DAY = 86400000;
const ms = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** The first day of the week `date` is in (weekStart: 0 Sunday, 1 Monday). */
export function weekStartOf(date: string, weekStart: number): string {
  const t = ms(date);
  const dow = new Date(t).getUTCDay();
  return iso(t - ((dow - weekStart + 7) % 7) * DAY);
}

/** Each week's first day, from the week holding `from` to the one holding `to`. */
export function weeksBetween(from: string, to: string, weekStart: number): string[] {
  const out: string[] = [];
  for (let t = ms(weekStartOf(from, weekStart)); t <= ms(to) && out.length < 600; t += 7 * DAY) out.push(iso(t));
  return out;
}

/** The last reading in each week, or null for a week without one. */
export function lastPerWeek(readings: readonly { date: string; value: number }[], weeks: readonly string[], weekStart: number): (number | null)[] {
  const byWeek = new Map<string, number>();
  for (const r of readings) byWeek.set(weekStartOf(r.date, weekStart), r.value); // oldest first, so the last wins
  return weeks.map((w) => byWeek.get(w) ?? null);
}

/** Training volume (weight × reps) of each week's finished sessions; tallies left out. */
export function volumePerWeek(sessions: readonly Session[], weeks: readonly string[], weekStart: number): number[] {
  const index = new Map(weeks.map((w, i) => [w, i]));
  const out = weeks.map(() => 0);
  for (const s of sessions) {
    if (s.status !== "complete" || s.kind === "tally") continue;
    const i = index.get(weekStartOf(s.date, weekStart));
    if (i !== undefined) out[i] += sessionVolume(s);
  }
  return out.map((v) => Math.round(v));
}

/** From the first week to the last: how much a measure changed, or null with fewer than two readings. */
export function change(values: readonly (number | null)[]): number | null {
  const seen = values.filter((v): v is number => v != null);
  return seen.length > 1 ? Math.round((seen[seen.length - 1] - seen[0]) * 10) / 10 : null;
}
