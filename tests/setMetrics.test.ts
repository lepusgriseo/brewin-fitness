import { test } from "node:test";
import assert from "node:assert/strict";
import { inferMeasurement, primaryMetric, setVolume, setPace, formatSet, e1rmForSet } from "../src/setMetrics";
import { LoggedSet } from "../src/types";

const base: LoggedSet = {
  exercise: "X",
  reps: null, weight: null, rpe: null, duration: null, distance: null, time: null, ascent: null, hr: null,
  done: true,
};

test("infer measurement type from populated fields", () => {
  assert.equal(inferMeasurement({ ...base, reps: 5, weight: 100 }), "weighted-reps");
  assert.equal(inferMeasurement({ ...base, reps: 12 }), "bodyweight-reps");
  assert.equal(inferMeasurement({ ...base, duration: 60 }), "timed-hold");
  assert.equal(inferMeasurement({ ...base, distance: 5, time: 1500 }), "cardio-distance");
});

test("volume dispatches per type", () => {
  assert.equal(setVolume({ ...base, reps: 5, weight: 100 }), 500);
  assert.equal(setVolume({ ...base, reps: 12 }), 12);
  assert.equal(setVolume({ ...base, duration: 45 }), 45);
  assert.equal(setVolume({ ...base, distance: 5, time: 1500 }), 5);
});

test("primary metric per type", () => {
  assert.equal(primaryMetric({ ...base, reps: 5, weight: 100 }, "weighted-reps"), 100);
  assert.equal(primaryMetric({ ...base, reps: 12 }, "bodyweight-reps"), 12);
  assert.equal(primaryMetric({ ...base, duration: 45 }, "timed-hold"), 45);
  assert.equal(primaryMetric({ ...base, distance: 5 }, "cardio-distance"), 5);
});

test("pace is minutes per km, faster is lower", () => {
  const p = setPace({ ...base, distance: 5, time: 1500 }); // 1500s / 5km = 300s/km = 5:00
  assert.ok(p != null && Math.abs(p - 5) < 1e-9);
  assert.equal(setPace({ ...base, distance: 0, time: 100 }), null);
});

test("e1rm only meaningful for weighted reps", () => {
  assert.ok(e1rmForSet({ ...base, reps: 5, weight: 100 }) > 100);
  assert.equal(e1rmForSet({ ...base, reps: 12 }), 0);
});

test("formatSet renders type-appropriate strings", () => {
  assert.equal(formatSet({ ...base, reps: 5, weight: 100 }, "weighted-reps"), "5 × 100");
  assert.equal(formatSet({ ...base, reps: 12 }, "bodyweight-reps"), "12 reps");
  assert.equal(formatSet({ ...base, duration: 45 }, "timed-hold"), "45s");
  assert.equal(formatSet({ ...base, distance: 5, time: 1500 }, "cardio-distance"), "5 km @ 5:00/km");
});
