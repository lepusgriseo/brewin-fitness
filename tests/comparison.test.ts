import assert from "node:assert/strict";
import { test } from "node:test";
import {
  beatenToday,
  beatField,
  benchmarkFor,
  bestOf,
  delta,
  lowerIsBetter,
  previousSet,
  verdict,
} from "../src/comparison";
import { LoggedSet, Session } from "../src/types";

const set = (p: Partial<LoggedSet>): LoggedSet => ({
  exercise: "X", reps: null, weight: null, rpe: null, duration: null,
  distance: null, time: null, ascent: null, hr: null, done: true, ...p,
});

const session = (date: string, sets: LoggedSet[]): Session => ({
  path: `S/${date}.md`, date, routine: "PT Test", plan: "Military AM",
  status: "complete", sets, vitals: { avgHr: null, maxHr: null, calories: null, trainingEffect: null, totalTime: null },
  created: date, modified: date,
});

test("the field you compete on depends on the measurement, and on whether distance is fixed", () => {
  assert.equal(beatField("weighted-reps"), "weight");
  assert.equal(beatField("bodyweight-reps"), "reps");
  assert.equal(beatField("timed-hold"), "duration");
  // A ruck has no prescribed distance: going further is the improvement.
  assert.equal(beatField("cardio-distance", false), "distance");
  // A 1.5-mile test has the distance fixed, so the clock is the score.
  assert.equal(beatField("cardio-distance", true), "time");
});

test("only elapsed time counts down", () => {
  assert.equal(lowerIsBetter("time"), true);
  for (const f of ["weight", "reps", "duration", "distance"] as const) {
    assert.equal(lowerIsBetter(f), false, `${f} should be higher-is-better`);
  }
});

test("the push-up test reports last week's sets, the number to beat, and the all-time best", () => {
  const sessions = [
    session("2026-09-28", [set({ exercise: "Push-up Test", reps: 38 })]),
    session("2026-10-05", [set({ exercise: "Push-up Test", reps: 42 })]),
    session("2026-09-21", [set({ exercise: "Push-up Test", reps: 47 })]), // out of order on purpose
  ];
  const b = benchmarkFor(sessions, "Push-up Test", "bodyweight-reps", false, "2026-10-12");
  assert.equal(b.lastDate, "2026-10-05", "the most recent earlier session, not the first in the array");
  assert.equal(b.target, 42, "the number to beat is last time's best");
  assert.equal(b.best, 47);
  assert.equal(b.bestDate, "2026-09-21", "a personal best can be older than last week");
});

test("for a fixed-distance run the best time is the lowest, not the highest", () => {
  const sessions = [
    session("2026-09-28", [set({ exercise: "Timed Run", distance: 2.414, time: 780 })]), // 13:00
    session("2026-10-05", [set({ exercise: "Timed Run", distance: 2.414, time: 735 })]), // 12:15
  ];
  const b = benchmarkFor(sessions, "Timed Run", "cardio-distance", true, "2026-10-12");
  assert.equal(b.field, "time");
  assert.equal(b.target, 735, "beating last week means going under 12:15");
  assert.equal(b.best, 735);
  // Running it slower is worse even though the number is bigger.
  assert.equal(verdict(760, 735, true), "worse");
  assert.equal(verdict(700, 735, true), "better");
});

test("today's own numbers are never the thing you are chasing", () => {
  const sessions = [
    session("2026-10-05", [set({ exercise: "Plank", duration: 120 })]),
    session("2026-10-12", [set({ exercise: "Plank", duration: 200 })]), // today
    session("2026-10-19", [set({ exercise: "Plank", duration: 999 })]), // a future-dated note
  ];
  const b = benchmarkFor(sessions, "Plank", "timed-hold", false, "2026-10-12");
  assert.equal(b.lastDate, "2026-10-05");
  assert.equal(b.target, 120);
  assert.equal(b.best, 120, "neither today nor a later date may set the record");
});

test("sets line up by position, so set two is judged against set two", () => {
  const sessions = [session("2026-10-05", [
    set({ exercise: "Pull-up", reps: 9 }),
    set({ exercise: "Pull-up", reps: 7 }),
  ])];
  const b = benchmarkFor(sessions, "Pull-up", "bodyweight-reps", false, "2026-10-12");
  assert.equal(previousSet(b, 1)?.reps, 9);
  assert.equal(previousSet(b, 2)?.reps, 7);
  assert.equal(previousSet(b, 3), null, "a third set today has nothing to compare against");
});

test("an exercise never done before gives an empty benchmark rather than throwing", () => {
  const b = benchmarkFor([], "Nordic Curl", "bodyweight-reps", false, "2026-10-12");
  assert.deepEqual([b.lastDate, b.target, b.best, b.lastSets.length], [null, null, null, 0]);
  assert.equal(verdict(10, null, false), null);
  assert.equal(delta(10, null), null);
});

test("zero and blank are not achievements", () => {
  assert.equal(bestOf([set({ reps: 0 }), set({ reps: null })], "reps"), null);
  assert.equal(verdict(0, 42, false), null, "an empty box must not read as a failure");
  assert.equal(delta(42, 0), null);
});

test("deltas and the beaten flag", () => {
  const sessions = [session("2026-10-05", [set({ exercise: "Sit-up Test", reps: 50 })])];
  const b = benchmarkFor(sessions, "Sit-up Test", "bodyweight-reps", false, "2026-10-12");
  assert.equal(delta(55, b.target), 5);
  assert.equal(delta(45, b.target), -5);
  assert.equal(verdict(50, b.target, false), "same");
  assert.equal(beatenToday([set({ exercise: "Sit-up Test", reps: 55 })], b), true);
  assert.equal(beatenToday([set({ exercise: "Sit-up Test", reps: 50 })], b), false, "matching is not beating");
  assert.equal(beatenToday([], b), false);
});
