import { test } from "node:test";
import assert from "node:assert/strict";
import { fitnessRange } from "../src/rangeSummary";
import { emptySchedule } from "../src/schedule";
import { Activity } from "../src/activity";
import { LoggedSet, Plan, Session } from "../src/types";

const blank: Omit<LoggedSet, "exercise"> = {
  reps: null, weight: null, rpe: null, duration: null, distance: null, time: null, ascent: null, hr: null, done: true,
};
const s = (exercise: string, o: Partial<LoggedSet>): LoggedSet => ({ exercise, ...blank, ...o });
const sess = (date: string, sets: LoggedSet[], o: Partial<Session> = {}): Session => ({
  path: `${date} ${o.kind ?? "R"}`, date, routine: "R", plan: null, status: "complete", sets,
  vitals: { avgHr: null, maxHr: null, calories: null, trainingEffect: null, totalTime: null },
  created: null, modified: null, ...o,
});
const act = (date: string, label: string, distanceKm: number | null, durationMin: number): Activity => ({
  path: `${date} ${label}`, date, typeKey: label.toLowerCase(), label, title: label, source: "garmin", startTime: null,
  durationMin, distanceKm, avgHr: null, maxHr: null, calories: null, elevationGainM: null, avgSpeedKmh: null,
  paceMinKm: null, aerobicTe: null, anaerobicTe: null, trainingLoad: null, activityId: null,
});
// Mon/Wed/Fri, created on Wednesday 15 July.
const plan: Plan = {
  path: "p", name: "P",
  schedule: { ...emptySchedule(), monday: "A", wednesday: "B", friday: "A", sunday: "rest" },
  created: "2026-07-15", modified: null,
};

// The week of Mon 20 July 2026, reviewed on Saturday the 25th.
const FROM = "2026-07-20";
const TO = "2026-07-26";
const TODAY = "2026-07-25";

test("fitnessRange: adherence over finished days only, and not before the plan existed", () => {
  const sessions = [sess("2026-07-20", [s("Bench", { reps: 5, weight: 60 })]), sess("2026-07-24", [s("Bench", { reps: 5, weight: 62.5 })])];
  const w = fitnessRange({ from: FROM, to: TO, today: TODAY, plan, sessions, activities: [] });
  assert.deepEqual(w.plan, { path: "p", name: "P", from: FROM, to: "2026-07-24", adherence: { scheduled: 3, completed: 2, ratio: 2 / 3 } });

  // The week the plan was created in counts from its creation.
  const first = fitnessRange({ from: "2026-07-13", to: "2026-07-19", today: TODAY, plan, sessions: [], activities: [] });
  assert.equal(first.plan!.from, "2026-07-15");
  assert.equal(first.plan!.adherence.scheduled, 2); // Wed + Fri

  // A week entirely before the plan has nothing scheduled, not 0 %.
  const before = fitnessRange({ from: "2026-07-06", to: "2026-07-12", today: TODAY, plan, sessions: [], activities: [] });
  assert.equal(before.plan!.adherence.scheduled, 0);
  assert.equal(fitnessRange({ from: FROM, to: TO, today: TODAY, plan: null, sessions, activities: [] }).plan, null);
});

test("fitnessRange: workouts and tallies are counted apart", () => {
  const sessions = [
    sess("2026-07-20", [s("Bench", { reps: 5, weight: 60 }), s("Bench", { reps: 5, weight: 60, done: false })]),
    sess("2026-07-21", [s("Push-up", { reps: 10, at: "09:00" }), s("Push-up", { reps: 12, at: "11:00" }), s("Plank", { duration: 60 })], { kind: "tally" }),
    sess("2026-07-22", [s("Push-up", { reps: 10 }), s("Push-up", { reps: 15, done: false })], { kind: "tally" }),
    sess("2026-07-27", [s("Bench", { reps: 5, weight: 60 })]),
  ];
  const w = fitnessRange({ from: FROM, to: TO, today: TODAY, plan: null, sessions, activities: [] });
  assert.deepEqual(w.sessions.map((x) => [x.date, x.sets, x.setsDone, x.volume]), [["2026-07-20", 2, 2, 600]]);
  assert.deepEqual(w.tally, [
    { exercise: "Push-up", field: "reps", amount: 32, sets: 3, days: 2 },
    { exercise: "Plank", field: "duration", amount: 60, sets: 1, days: 1 },
  ]);
});

test("fitnessRange: activities grouped by type, most frequent first", () => {
  const activities = [act("2026-07-20", "Run", 5.04, 30), act("2026-07-22", "Run", 2.41, 12.4), act("2026-07-23", "Walk", 8.65, 95), act("2026-07-27", "Run", 10, 60)];
  const w = fitnessRange({ from: FROM, to: TO, today: TODAY, plan: null, sessions: [], activities });
  assert.deepEqual(w.activities, [
    { label: "Run", count: 2, distanceKm: 7.5, durationMin: 42 },
    { label: "Walk", count: 1, distanceKm: 8.7, durationMin: 95 },
  ]);
});

test("fitnessRange: a record must beat an earlier best — a first-ever set is not one", () => {
  const sessions = [
    sess("2026-07-13", [s("Bench", { reps: 5, weight: 60 })]),
    sess("2026-07-20", [s("Bench", { reps: 5, weight: 62.5 }), s("Pull-up", { reps: 8 })]), // Pull-up's first ever
    sess("2026-07-24", [s("Bench", { reps: 5, weight: 65 }), s("Pull-up", { reps: 10 })]), // Pull-up beats a best set this week
    sess("2026-07-31", [s("Bench", { reps: 5, weight: 70 })]), // after the range
  ];
  const w = fitnessRange({ from: FROM, to: TO, today: TODAY, plan: null, sessions, activities: [] });
  assert.deepEqual(
    w.records.filter((r) => r.kind !== "e1rm").map((r) => [r.date, r.exercise, r.kind, r.value, r.previous]),
    [["2026-07-24", "Bench", "weight", 65, 60]]
  );
});

test("fitnessRange: how many finished workouts a cool-down followed", () => {
  const held = [{ exercise: "Wall Calf Stretch", seconds: null, left: 40, right: 40 }];
  const sessions = [
    sess("2026-07-20", [s("Bench", { reps: 5, weight: 60 })], { cooldown: held }),
    sess("2026-07-21", [s("Push-up", { reps: 10 })], { kind: "daily" }),
    sess("2026-07-22", [s("Push-up", { reps: 10, at: "09:00" })], { kind: "tally" }),
  ];
  assert.deepEqual(fitnessRange({ from: FROM, to: TO, today: TODAY, plan: null, sessions, activities: [] }).cooldown, { done: 1, of: 2 });
});
