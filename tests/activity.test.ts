import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Activity,
  activityFromFrontmatter,
  formatPaceSec,
  labelFor,
  paceSecPerKm,
  renderManualActivity,
} from "../src/activity";
import { activitySeries, activityTypes, weekDailyPoints, weeklyActivitySummary } from "../src/activityStats";

const GARMIN_FM = {
  tags: ["garmin-activity"],
  date: "2026-09-09",
  activity_type: "running",
  activity_label: "Run",
  title: "Lewisham Running",
  start_time: "2026-09-09 12:15:20",
  duration_min: 23.3,
  distance_km: 3.82,
  avg_hr: 150,
  max_hr: 175,
  calories: 307,
  elevation_gain_m: 73,
  avg_speed_kmh: 9.8,
  pace_min_km: "6:06",
  aerobic_te: 3.5,
  training_load: 86,
  activity_id: 24296111493,
};

test("activityFromFrontmatter reads a garmin-sync note", () => {
  const a = activityFromFrontmatter(GARMIN_FM, "Activities/x.md", "2026-09-09 Run 3.82km");
  assert.equal(a.date, "2026-09-09");
  assert.equal(a.label, "Run");
  assert.equal(a.source, "garmin");
  assert.equal(a.distanceKm, 3.82);
  assert.equal(a.avgHr, 150);
  assert.equal(a.trainingLoad, 86);
  assert.equal(a.activityId, 24296111493);
});

test("source: manual is recognised; missing label falls back", () => {
  const a = activityFromFrontmatter(
    { tags: ["garmin-activity"], date: "2026-09-08", activity_type: "mystery_sport", source: "manual" },
    "p.md",
    "2026-09-08 Mystery Sport",
  );
  assert.equal(a.source, "manual");
  assert.equal(a.label, "Mystery Sport");
});

test("labelFor known + unknown", () => {
  assert.equal(labelFor("strength_training"), "Strength");
  assert.equal(labelFor("foo_bar"), "Foo Bar");
});

test("paceSecPerKm parses the string, else derives from speed", () => {
  const base = activityFromFrontmatter(GARMIN_FM, "p", "b");
  assert.equal(paceSecPerKm(base), 366); // "6:06"
  const noStr: Activity = { ...base, paceMinKm: null, avgSpeedKmh: 12 };
  assert.equal(paceSecPerKm(noStr), 300); // 3600/12
  assert.equal(formatPaceSec(366), "6:06");
});

const A = (date: string, label: string, o: Partial<Activity> = {}): Activity => ({
  path: date, date, typeKey: label.toLowerCase(), label, title: label, source: "garmin",
  startTime: null, durationMin: null, distanceKm: null, avgHr: null, maxHr: null, calories: null,
  elevationGainM: null, avgSpeedKmh: null, paceMinKm: null, aerobicTe: null, anaerobicTe: null,
  trainingLoad: null, activityId: null, ...o,
});

test("weeklyActivitySummary rolls up the week containing today", () => {
  const acts = [
    A("2026-09-07", "Run", { distanceKm: 5, durationMin: 30, calories: 300, avgHr: 140, trainingLoad: 40 }),
    A("2026-09-09", "Run", { distanceKm: 4, durationMin: 25, calories: 250, avgHr: 150, trainingLoad: 35 }),
    A("2026-09-08", "Ride", { distanceKm: 20, durationMin: 45, calories: 400, trainingLoad: 60 }), // no HR
    A("2026-08-30", "Run", { distanceKm: 10, durationMin: 60 }), // previous week
  ];
  const wk = weeklyActivitySummary(acts, "2026-09-09", 1); // Mon-start week 09-07..09-13
  assert.equal(wk.count, 3);
  assert.equal(wk.distanceKm, 29);
  assert.equal(wk.durationMin, 100);
  assert.equal(wk.calories, 950);
  assert.equal(wk.trainingLoad, 135);
  assert.equal(wk.avgHr, 145); // average of the two that logged one; Ride's null is excluded
  assert.deepEqual(wk.byLabel.map((b) => b.label), ["Run", "Ride"]);
  // most-recent first
  assert.deepEqual(wk.activities.map((a) => a.date), ["2026-09-09", "2026-09-08", "2026-09-07"]);
});

test("weeklyActivitySummary: an empty week returns zeroes, not a crash", () => {
  const wk = weeklyActivitySummary([A("2026-08-01", "Run")], "2026-09-09", 1);
  assert.deepEqual(wk, {
    count: 0, distanceKm: 0, durationMin: 0, calories: 0, trainingLoad: 0, avgHr: null,
    byLabel: [], activities: [],
  });
});

test("weekDailyPoints zero-fills all 7 days and sums same-day activities", () => {
  const acts = [
    A("2026-09-07", "Run", { distanceKm: 5 }),
    A("2026-09-07", "Strength", { distanceKm: 0 }),
    A("2026-09-09", "Run", { distanceKm: 4 }),
  ];
  const pts = weekDailyPoints(acts, "2026-09-09", 1, "distanceKm");
  assert.equal(pts.length, 7);
  assert.deepEqual(pts.map((p) => p.label), ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  assert.equal(pts[0].y, 5); // Monday 09-07
  assert.equal(pts[2].y, 4); // Wednesday 09-09
  assert.equal(pts[1].y, 0); // Tuesday — zero-filled
});

test("activityTypes ranks by frequency", () => {
  assert.deepEqual(
    activityTypes([A("1", "Run"), A("2", "Ride"), A("3", "Run"), A("4", "Run")]),
    ["Run", "Ride"],
  );
});

test("activitySeries: per-activity for pace, per-week sum for distance", () => {
  const acts = [
    A("2026-09-07", "Run", { distanceKm: 5, avgSpeedKmh: 10 }),
    A("2026-09-09", "Run", { distanceKm: 4, avgSpeedKmh: 12 }),
    A("2026-09-15", "Run", { distanceKm: 6, avgSpeedKmh: 11 }),
  ];
  const dist = activitySeries(acts, "Run", "distance", 1);
  assert.equal(dist.length, 2); // two ISO weeks
  assert.equal(dist[0].y, 9); // 5 + 4
  assert.equal(dist[1].y, 6);

  const pace = activitySeries(acts, "Run", "pace", 1);
  assert.equal(pace.length, 3); // one per activity
  assert.equal(pace[0].y, 6); // 3600/10 = 360s = 6.0 min/km
});

test("renderManualActivity produces the garmin-activity schema", () => {
  const md = renderManualActivity(
    {
      date: "2026-09-10", typeKey: "running", title: "Evening jog",
      durationMin: 30, distanceKm: 5, avgHr: 145, maxHr: 160, calories: 300,
      elevationGainM: 20, aerobicTe: 3, note: "felt good",
    },
    "Brewin Fitness",
    "2026-09-10T19:00:00",
  );
  assert.match(md, /tags:\n {2}- garmin-activity/);
  assert.match(md, /source: manual/);
  assert.match(md, /distance_km: 5/);
  assert.match(md, /avg_speed_kmh: 10/);
  assert.match(md, /pace_min_km: "6:00"/);
  assert.match(md, /# 2026-09-10 Run 5km/);
  assert.match(md, /felt good/);
});
