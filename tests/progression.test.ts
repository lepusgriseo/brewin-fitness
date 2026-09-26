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
