import { test } from "node:test";
import assert from "node:assert/strict";
import { exerciseSeries, routineSeries, lastPerformance, setsForExercise } from "../src/progression";
import { LoggedSet, Session } from "../src/types";

const blank: Omit<LoggedSet, "exercise"> = {
  reps: null, weight: null, rpe: null, duration: null, distance: null, time: null, ascent: null, hr: null, done: true,
};
const s = (exercise: string, o: Partial<LoggedSet>): LoggedSet => ({ exercise, ...blank, ...o });

function session(date: string, routine: string, sets: LoggedSet[], totalTime = 0): Session {
  return {
    path: date, date, routine, plan: null, status: "complete", sets,
    vitals: { avgHr: null, maxHr: null, calories: null, trainingEffect: null, totalTime },
    created: null, modified: null,
  };
}

const sessions: Session[] = [
  session("2026-07-15", "Upper", [s("Bench", { reps: 5, weight: 60 }), s("Bench", { reps: 5, weight: 60 })], 40),
  session("2026-07-22", "Upper", [s("Bench", { reps: 5, weight: 65 })], 45),
  session("2026-07-08", "Upper", [s("Bench", { reps: 8, weight: 55 })], 38),
];

test("exerciseSeries is sorted by date and picks the top-set metric", () => {
  const weight = exerciseSeries(sessions, "Bench", "weight");
  assert.deepEqual(weight.map((p) => p.label), ["2026-07-08", "2026-07-15", "2026-07-22"]);
  assert.deepEqual(weight.map((p) => p.y), [55, 60, 65]);
});

test("exerciseSeries volume sums the sets in a session", () => {
  const vol = exerciseSeries(sessions, "Bench", "volume");
  // 2026-07-15 has two sets of 5x60 = 300+300 = 600
  const jul15 = vol.find((p) => p.label === "2026-07-15");
  assert.equal(jul15?.y, 600);
});

test("routineSeries plots per-session volume and duration", () => {
  const vol = routineSeries(sessions, "Upper", "volume");
  assert.equal(vol.length, 3);
  const dur = routineSeries(sessions, "Upper", "duration");
  assert.deepEqual(dur.map((p) => p.y), [38, 40, 45]);
});

test("lastPerformance returns the latest session strictly before a date", () => {
  const last = lastPerformance(sessions, "Bench", "2026-07-22");
  assert.equal(last.length, 2); // the 2026-07-15 session
  assert.equal(last[0].weight, 60);
  assert.deepEqual(lastPerformance(sessions, "Bench", "2026-07-08"), []);
});

test("setsForExercise ignores unrelated and empty sets", () => {
  const sess = session("2026-07-01", "Upper", [s("Bench", { reps: 5, weight: 60 }), s("Squat", { reps: 5, weight: 100 }), s("Bench", {})]);
  assert.equal(setsForExercise(sess, "Bench").length, 1);
});

// A day of ten-rep tally sets either side of a 40-rep test: the workout chart must not dip to 10,
// and the tally gets a chart of its own — the day's total.
const tallyDay = (date: string, reps: number[]): Session => ({
  ...session(date, "", reps.map((r) => s("Push-up", { reps: r }))),
  routine: null,
  kind: "tally",
  status: "active",
});
const withTallies: Session[] = [
  session("2026-10-05", "PT Test", [s("Push-up", { reps: 40 })]),
  tallyDay("2026-10-06", [10, 10, 12]),
  tallyDay("2026-10-07", [10, 10]),
  session("2026-10-12", "PT Test", [s("Push-up", { reps: 42 })]),
];

test("tally days never draw on a workout chart", () => {
  const top = exerciseSeries(withTallies, "Push-up", "reps");
  assert.deepEqual(top.map((p) => [p.label, p.y]), [["2026-10-05", 40], ["2026-10-12", 42]]);
  const volume = exerciseSeries(withTallies, "Push-up", "volume");
  assert.deepEqual(volume.map((p) => p.label), ["2026-10-05", "2026-10-12"]);
});

test("the Daily tally chart is each tally day's total, and only that", () => {
  const daily = exerciseSeries(withTallies, "Push-up", "tally");
  assert.deepEqual(daily.map((p) => [p.label, p.y]), [["2026-10-06", 32], ["2026-10-07", 20]]);
});

test("lastPerformance skips a tally: last time is the last workout", () => {
  const last = lastPerformance(withTallies, "Push-up", "2026-10-12");
  assert.deepEqual(last.map((x) => x.reps), [40]);
});
