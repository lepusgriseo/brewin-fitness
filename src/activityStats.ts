// Pure aggregation for the activities dashboard section + progression tab. No Obsidian imports.

import { Activity, paceSecPerKm } from "./activity";
import { formatISO, parseISO, weekDates } from "./dates";
import { ChartPoint } from "./types";

export type ActivityMetric = "distance" | "duration" | "pace" | "avgHr" | "trainingLoad" | "count";

export const ACTIVITY_METRICS: { key: ActivityMetric; label: string; lowerIsBetter?: boolean }[] = [
  { key: "distance", label: "Distance (km)" },
  { key: "duration", label: "Duration (min)" },
  { key: "pace", label: "Pace (min/km)", lowerIsBetter: true },
  { key: "avgHr", label: "Avg HR" },
  { key: "trainingLoad", label: "Training load" },
  { key: "count", label: "Sessions / week" },
];

/** Distinct activity labels present in the data, most-frequent first. */
export function activityTypes(activities: Activity[]): string[] {
  const counts = new Map<string, number>();
  for (const a of activities) counts.set(a.label, (counts.get(a.label) ?? 0) + 1);
  return [...counts.entries()].sort((x, y) => y[1] - x[1]).map(([k]) => k);
}

export interface WeekSummary {
  count: number;
  distanceKm: number;
  durationMin: number;
  calories: number;
  trainingLoad: number;
  /** Average of the activities that logged one; null when none did. */
  avgHr: number | null;
  byLabel: { label: string; count: number; distanceKm: number }[];
  /** This week's activities, most recent first — the dashboard lists these directly. */
  activities: Activity[];
}

const EMPTY_WEEK: WeekSummary = {
  count: 0, distanceKm: 0, durationMin: 0, calories: 0, trainingLoad: 0, avgHr: null,
  byLabel: [], activities: [],
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/** This-week (containing `todayISO`) rollup for the dashboard. */
export function weeklyActivitySummary(
  activities: Activity[],
  todayISO: string,
  weekStart: number,
): WeekSummary {
  const today = parseISO(todayISO);
  if (!today) return EMPTY_WEEK;
  const week = weekDates(today, weekStart).map(formatISO);
  const lo = week[0];
  const hi = week[6];

  const inWeek = activities.filter((a) => a.date >= lo && a.date <= hi);
  if (!inWeek.length) return EMPTY_WEEK;

  const byLabel = new Map<string, { count: number; distanceKm: number }>();
  let distanceKm = 0;
  let durationMin = 0;
  let calories = 0;
  let trainingLoad = 0;
  let hrSum = 0;
  let hrCount = 0;
  for (const a of inWeek) {
    distanceKm += a.distanceKm ?? 0;
    durationMin += a.durationMin ?? 0;
    calories += a.calories ?? 0;
    trainingLoad += a.trainingLoad ?? 0;
    if (a.avgHr != null) {
      hrSum += a.avgHr;
      hrCount += 1;
    }
    const b = byLabel.get(a.label) ?? { count: 0, distanceKm: 0 };
    b.count += 1;
    b.distanceKm += a.distanceKm ?? 0;
    byLabel.set(a.label, b);
  }
  return {
    count: inWeek.length,
    distanceKm: round1(distanceKm),
    durationMin: Math.round(durationMin),
    calories: Math.round(calories),
    trainingLoad: Math.round(trainingLoad),
    avgHr: hrCount ? Math.round(hrSum / hrCount) : null,
    byLabel: [...byLabel.entries()]
      .map(([label, v]) => ({ label, count: v.count, distanceKm: round1(v.distanceKm) }))
      .sort((x, y) => y.count - x.count),
    activities: [...inWeek].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
  };
}

/**
 * One point per day of the week containing `todayISO` (Mon..Sun or Sun..Sat per
 * `weekStart`), summing `metric` across activities on that day — zero-filled so the
 * chart always shows all 7 days. `label` = short weekday name, for the chart's
 * default x-axis/tooltip formatting.
 */
export function weekDailyPoints(
  activities: Activity[],
  todayISO: string,
  weekStart: number,
  metric: "distanceKm" | "durationMin" | "count",
): ChartPoint[] {
  const today = parseISO(todayISO);
  if (!today) return [];
  const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const perDay = new Map<string, number>();
  for (const a of activities) {
    const v = metric === "count" ? 1 : a[metric] ?? 0;
    perDay.set(a.date, (perDay.get(a.date) ?? 0) + v);
  }
  return weekDates(today, weekStart).map((d) => {
    const iso = formatISO(d);
    return { x: d.getTime(), y: round1(perDay.get(iso) ?? 0), label: WD[d.getUTCDay()] };
  });
}

function metricValue(a: Activity, metric: ActivityMetric): number | null {
  switch (metric) {
    case "distance":
      return a.distanceKm;
    case "duration":
      return a.durationMin;
    case "pace": {
      const p = paceSecPerKm(a);
      return p == null ? null : Math.round((p / 60) * 100) / 100; // minutes/km
    }
    case "avgHr":
      return a.avgHr;
    case "trainingLoad":
      return a.trainingLoad;
    case "count":
      return 1;
  }
}

/**
 * Chart series. `count`, `distance` and `duration` are summed per ISO week (one
 * point per week); the rest are one point per activity. `label` filters to a type,
 * or null for all. x = epoch ms.
 */
export function activitySeries(
  activities: Activity[],
  label: string | null,
  metric: ActivityMetric,
  weekStart: number,
): ChartPoint[] {
  const rows = activities
    .filter((a) => (label ? a.label === label : true))
    .filter((a) => parseISO(a.date))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const perWeek = metric === "count" || metric === "distance" || metric === "duration";
  if (!perWeek) {
    const out: ChartPoint[] = [];
    for (const a of rows) {
      const v = metricValue(a, metric);
      if (v == null) continue;
      out.push({ x: parseISO(a.date)!.getTime(), y: v, label: a.date });
    }
    return out;
  }

  const buckets = new Map<string, number>();
  for (const a of rows) {
    const d = parseISO(a.date)!;
    const monday = formatISO(weekDates(d, weekStart)[0]);
    buckets.set(monday, (buckets.get(monday) ?? 0) + (metricValue(a, metric) ?? 0));
  }
  return [...buckets.entries()]
    .sort()
    .map(([wk, y]) => ({ x: parseISO(wk)!.getTime(), y: Math.round(y * 10) / 10, label: wk }));
}
