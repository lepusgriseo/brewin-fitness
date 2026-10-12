import assert from "node:assert/strict";
import { test } from "node:test";
import {
  exerciseProgress,
  fillForDone,
  formatClock,
  isPerformed,
  parseClock,
  parseNum,
  primaryFields,
  requiredField,
  secondaryFields,
  showSecondaryByDefault,
  stepValue,
  suggestion,
  targetRepsValue,
} from "../src/logging";
import { LoggedSet, RoutineExercise } from "../src/types";

const set = (p: Partial<LoggedSet>): LoggedSet => ({
  exercise: "X", reps: null, weight: null, rpe: null, duration: null,
  distance: null, time: null, ascent: null, hr: null, done: false, ...p,
});
const target = (p: Partial<RoutineExercise>): RoutineExercise => ({
  exercise: "X", targetSets: null, targetReps: null, targetWeight: null, targetRpe: null,
  targetRest: null, targetTempo: null, targetDuration: null, targetDistance: null, ...p,
});

test("a target only yields a rep count when it actually states one", () => {
  // The bug this replaces: "max in 2 min" used to seed a PT test with 2 reps.
  assert.equal(targetRepsValue("max in 2 min"), null);
  assert.equal(targetRepsValue("max strict"), null);
  assert.equal(targetRepsValue("40 sec"), null);
  assert.equal(targetRepsValue("60–90 min conversational"), null);
  assert.equal(targetRepsValue("AMRAP"), null);
  assert.equal(targetRepsValue("1–10–1"), null, "a ladder is a shape, not a count");
  assert.equal(targetRepsValue("5"), 5);
  assert.equal(targetRepsValue("8-12"), 8, "the floor of a range");
  assert.equal(targetRepsValue("8–12"), 8);
  assert.equal(targetRepsValue("10 each"), 10);
  assert.equal(targetRepsValue("50 total"), 50);
  assert.equal(targetRepsValue("1–10–1 (100 reps)"), 100, "an explicit rep total wins over the shape");
  assert.equal(targetRepsValue(""), null);
  assert.equal(targetRepsValue(null), null);
});

test("times are typed as a clock and stored as seconds", () => {
  assert.equal(parseClock("10:01"), 601, "today's run, as read off the watch");
  assert.equal(parseClock("1:12"), 72);
  assert.equal(parseClock("0:40"), 40);
  assert.equal(parseClock("1:02:05"), 3725);
  assert.equal(parseClock("601"), 601, "a bare number is still seconds");
  assert.equal(parseClock(" 10 : 01 "), 601);
  assert.equal(parseClock("10.01"), 601, "a phone's decimal key as the separator");
  assert.equal(parseClock("10:75"), null, "seconds must be a real clock field");
  assert.equal(parseClock("abc"), null);
  assert.equal(parseClock(""), null);
  assert.equal(formatClock(601), "10:01");
  assert.equal(formatClock(72), "1:12");
  assert.equal(formatClock(40), "0:40");
  assert.equal(formatClock(3725), "1:02:05");
});

test("numbers from a phone keyboard", () => {
  assert.equal(parseNum("2,5"), 2.5);
  assert.equal(parseNum("27"), 27);
  assert.equal(parseNum(""), null);
  assert.equal(parseNum("x"), null);
});

test("a stepper on an empty box starts from the suggestion", () => {
  assert.equal(stepValue(null, 42, 1), 43, "'+' on a blank set means one more than last time");
  assert.equal(stepValue(null, 42, -1), 41);
  assert.equal(stepValue(45, 42, 1), 46, "an entered value wins over the suggestion");
  assert.equal(stepValue(null, null, 2.5), 2.5);
  assert.equal(stepValue(1, null, -2.5), 0, "never below zero");
  assert.equal(stepValue(2.5, null, 0.1), 2.6, "no float noise");
});

test("the visible boxes are the ones that matter for each kind of exercise", () => {
  // Bodyweight shows only reps; the added-load box is what people were filling with zeros.
  assert.deepEqual(primaryFields("bodyweight-reps"), ["reps"]);
  assert.deepEqual(secondaryFields("bodyweight-reps"), ["weight"]);
  assert.deepEqual(primaryFields("cardio-distance"), ["distance", "time"]);
  assert.deepEqual(secondaryFields("cardio-distance"), ["weight", "ascent", "hr"]);
  assert.deepEqual(primaryFields("weighted-reps"), ["weight", "reps"]);
  assert.equal(requiredField("timed-hold"), "duration");
});

test("suggestions come from the same set last time, then the last set, then the target", () => {
  const prev = [set({ reps: 9 }), set({ reps: 7 })];
  assert.equal(suggestion("reps", 1, prev, null), 9);
  assert.equal(suggestion("reps", 2, prev, null), 7);
  assert.equal(suggestion("reps", 3, prev, null), 7, "an extra set suggests last time's final set");
  assert.equal(suggestion("reps", 1, [], target({ targetReps: "8-12" })), 8);
  assert.equal(suggestion("reps", 1, [], target({ targetReps: "max in 2 min" })), null);
  assert.equal(suggestion("weight", 1, [set({ weight: 0 })], null), null, "0 kg last time means no load, not a suggestion");
});

test("ticking an empty set fills it with the expected values", () => {
  const prev = [set({ reps: 42 })];
  assert.deepEqual(fillForDone("bodyweight-reps", 1, prev, null), { reps: 42 });
  assert.deepEqual(fillForDone("bodyweight-reps", 1, [set({ reps: 8, weight: 6 })], null), { reps: 8, weight: 6 }, "the vest carries over");
  assert.deepEqual(fillForDone("weighted-reps", 1, [set({ reps: 5, weight: 60 })], null), { weight: 60, reps: 5 });
  assert.deepEqual(fillForDone("timed-hold", 1, [], target({ targetDuration: 40 })), { duration: 40 });
  // Nothing to fill from: the caller focuses the box rather than logging an empty set.
  assert.equal(fillForDone("bodyweight-reps", 1, [], target({ targetReps: "max in 2 min" })), null);
  // A run's time is never invented.
  assert.equal(fillForDone("cardio-distance", 1, [set({ distance: 2.04, time: 601 })], null), null);
});

test("what counts as performed", () => {
  assert.equal(isPerformed(set({ reps: 0 }), "bodyweight-reps"), true, "0 on a max test is a real result");
  assert.equal(isPerformed(set({ weight: 60 }), "weighted-reps"), false, "a load with no reps is not a set");
  assert.equal(isPerformed(set({ distance: 2.414 }), "cardio-distance"), false, "the course alone is not a run");
  assert.equal(isPerformed(set({ distance: 2.414, time: 744 }), "cardio-distance"), true);
  assert.equal(isPerformed(set({}), "timed-hold"), false);
  assert.deepEqual(exerciseProgress([set({ reps: 5 }), set({}), set({ done: true })], "bodyweight-reps"), { done: 2, total: 3 });
});

test("secondary boxes appear only when they were actually used", () => {
  assert.equal(showSecondaryByDefault([], [set({ reps: 3, weight: 0 })], "bodyweight-reps", "Bodyweight"), false);
  assert.equal(showSecondaryByDefault([], [set({ reps: 3, weight: 6 })], "bodyweight-reps", "Bodyweight"), true, "the August pull-ups carried 6 kg");
  assert.equal(showSecondaryByDefault([], [], "cardio-distance", "Weight vest"), true, "a ruck's vest load is the point of it");
  assert.equal(showSecondaryByDefault([], [set({ hr: 159 })], "cardio-distance", "None"), true);
});

test("a new session seeds no results — only a fixed distance", async () => {
  const { seedSets } = await import("../src/session");
  const sets = seedSets({
    path: "r.md", name: "AM PT Test", created: null, modified: null,
    exercises: [
      target({ exercise: "Push-up Test", targetSets: 1, targetReps: "max in 2 min" }),
      target({ exercise: "Timed Run (1.5 mi)", targetSets: 1, targetDistance: 2.414 }),
      target({ exercise: "Plank", targetSets: 4, targetDuration: 40 }),
    ],
  });
  assert.equal(sets.length, 6, "one blank set per target set");
  assert.equal(sets[0].reps, null, "'max in 2 min' must not arrive as 2 reps");
  assert.equal(sets[1].distance, 2.414, "the course length is a parameter, so it is filled");
  assert.equal(sets[1].time, null);
  assert.ok(sets.slice(2).every((s) => s.duration == null), "a hold target is a suggestion, not a result");
});

test("load is suggested from the set before it today", () => {
  const prev = [set({ weight: 57.5, reps: 5 }), set({ weight: 57.5, reps: 5 })];
  const today = [set({ weight: 60, reps: 5 })];
  assert.equal(suggestion("weight", 2, prev, null, today), 60, "same bar as set one, not last week's");
  assert.equal(suggestion("weight", 1, prev, null, today), 57.5, "the first set still starts from last time");
  assert.equal(suggestion("reps", 2, prev, null, today), 5);
  assert.deepEqual(fillForDone("weighted-reps", 2, prev, null, today), { weight: 60, reps: 5 });
});

test("a seeded course distance is not a result", async () => {
  const { hasResult } = await import("../src/logging");
  const seeded = set({ exercise: "Timed Run (1.5 mi)", distance: 2.414 });
  assert.equal(hasResult(seeded), false, "the fresh PT test read '1/5 exercises' because of this");
  assert.equal(isPerformed(seeded, "cardio-distance"), false);
  assert.equal(hasResult(set({ distance: 2.04, time: 601 })), true);
  assert.equal(hasResult(set({ reps: 0 })), true, "zero reps is still an entered result");
});

test("a fixed-distance test pre-fills the course actually run last time", async () => {
  const { seedSets } = await import("../src/session");
  const routine = { path: "r.md", name: "AM PT Test", created: null, modified: null,
    exercises: [target({ exercise: "Timed Run (1.5 mi)", targetSets: 1, targetDistance: 2.414 })] };
  assert.equal(seedSets(routine, () => 2.04)[0].distance, 2.04, "the user's real route, not the prescription");
  assert.equal(seedSets(routine, () => null)[0].distance, 2.414, "first time: the prescription");
});

test("a run's distance keeps its precision", async () => {
  const { formatSet } = await import("../src/setMetrics");
  assert.equal(formatSet(set({ distance: 2.04, time: 601 }), "cardio-distance"), "2.04 km @ 4:55/km");
});
