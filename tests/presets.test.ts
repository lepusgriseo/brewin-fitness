import { test } from "node:test";
import assert from "node:assert/strict";
import { PRESETS, resolvePreset } from "../src/presets";

const strength = PRESETS.find((p) => p.id === "strength")!;
const cali = PRESETS.find((p) => p.id === "calisthenics")!;

test("resolvePreset: the library's own names, the first that exists per slot", () => {
  const r = resolvePreset(strength, ["squat", "Bench Press", "Barbell Row", "Military Press", "Barbell Deadlift"]);
  assert.deepEqual(r.rows.map((x) => x.exercise), ["squat", "Bench Press", "Barbell Row", "Military Press", "Barbell Deadlift"]);
  assert.deepEqual(r.missing, []);
  assert.equal(r.rows[0].targetSets, 5);
  assert.equal(r.rows[0].targetRest, 180);
});

test("resolvePreset: missing slots are left out and named; holds get a duration, not reps", () => {
  const r = resolvePreset(cali, ["Push-up", "Plank"]);
  assert.deepEqual(r.rows.map((x) => x.exercise), ["Push-up", "Plank"]);
  assert.equal(r.rows[1].targetDuration, 30);
  assert.equal(r.rows[1].targetReps, null);
  assert.deepEqual(r.missing, ["Squat", "Inverted Row", "Reverse Lunge", "Pike Push-up", "Glute Bridge", "Dead Bug"]);
});

test("resolvePreset: one exercise is never listed twice", () => {
  const hyper = PRESETS.find((p) => p.id === "hypertrophy")!;
  const r = resolvePreset(hyper, ["Barbell Row"]);
  assert.deepEqual(r.rows.map((x) => x.exercise), ["Barbell Row"]);
});
