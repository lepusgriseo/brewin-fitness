import { test } from "node:test";
import assert from "node:assert/strict";
import { exerciseFromFrontmatter, applyExerciseToFrontmatter } from "../src/exercise";
import { routineFromFrontmatter, applyRoutineToFrontmatter } from "../src/routine";
import { planFromFrontmatter, applyPlanToFrontmatter } from "../src/plan";
import { sessionFromFrontmatter, applySessionToFrontmatter } from "../src/session";

test("exercise round-trips through frontmatter", () => {
  const fm: Record<string, unknown> = {
    measurement_type: "weighted-reps",
    muscle_group: "Quads",
    secondary_muscles: ["Glutes", "Lower Back"],
    equipment: "Barbell",
    mechanics: "compound",
    exercise_type: "Strength",
  };
  const ex = exerciseFromFrontmatter(fm, "path.md", "Barbell Back Squat");
  assert.equal(ex.name, "Barbell Back Squat");
  assert.equal(ex.measurementType, "weighted-reps");
  assert.deepEqual(ex.secondaryMuscles, ["Glutes", "Lower Back"]);

  const out: Record<string, unknown> = { tags: [] };
  applyExerciseToFrontmatter(out, ex);
  assert.deepEqual((out.tags as string[]).includes("brewin-exercise"), true);
  assert.equal(out.muscle_group, "Quads");
});

test("routine parses the exercises list and drops null targets on write", () => {
  const fm: Record<string, unknown> = {
    exercises: [
      { exercise: "[[Barbell Back Squat]]", target_sets: 3, target_reps: "5", target_weight: 100 },
      { exercise: "[[Weighted Plank]]", target_sets: 3, target_duration: 45 },
      "[[Treadmill Run]]",
    ],
  };
  const r = routineFromFrontmatter(fm, "p.md", "Heavy Upper A");
  assert.equal(r.exercises.length, 3);
  assert.equal(r.exercises[0].exercise, "Barbell Back Squat");
  assert.equal(r.exercises[0].targetSets, 3);
  assert.equal(r.exercises[2].targetSets, null);

  const out: Record<string, unknown> = {};
  applyRoutineToFrontmatter(out, r);
  const first = (out.exercises as Record<string, unknown>[])[0];
  assert.equal(first.exercise, "[[Barbell Back Squat]]");
  assert.equal(first.target_weight, 100);
  assert.equal("target_rpe" in first, false); // null dropped
});

test("plan schedule maps weekdays to routines / rest / empty", () => {
  const fm: Record<string, unknown> = {
    schedule: { monday: "[[Heavy Upper A]]", wednesday: "rest", friday: "" },
  };
  const p = planFromFrontmatter(fm, "p.md", "5-Day");
  assert.equal(p.schedule.monday, "Heavy Upper A");
  assert.equal(p.schedule.wednesday, "rest");
  assert.equal(p.schedule.friday, null);
  assert.equal(p.schedule.tuesday, null);

  const out: Record<string, unknown> = {};
  applyPlanToFrontmatter(out, p);
  const sched = out.schedule as Record<string, string>;
  assert.equal(sched.monday, "[[Heavy Upper A]]");
  assert.equal(sched.wednesday, "rest");
  assert.equal(sched.friday, "");
});

test("session parses sets list and vitals object, round-trips", () => {
  const fm: Record<string, unknown> = {
    date: "2026-07-25",
    routine: "[[Heavy Upper A]]",
    status: "complete",
    sets: [
      { exercise: "[[Barbell Back Squat]]", reps: 5, weight: 100, done: true },
      { exercise: "[[Treadmill Run]]", distance: 5, time: 1500, ascent: 40, done: true },
    ],
    vitals: { avg_hr: 138, max_hr: 172, calories: 610 },
  };
  const s = sessionFromFrontmatter(fm, "p.md", "2026-07-25 Heavy Upper A");
  assert.equal(s.date, "2026-07-25");
  assert.equal(s.routine, "Heavy Upper A");
  assert.equal(s.sets.length, 2);
  assert.equal(s.sets[0].weight, 100);
  assert.equal(s.vitals.avgHr, 138);

  const out: Record<string, unknown> = {};
  applySessionToFrontmatter(out, s);
  assert.equal((out.sets as unknown[]).length, 2);
  const v = out.vitals as Record<string, unknown>;
  assert.equal(v.avg_hr, 138);
  assert.equal("training_effect" in v, false); // null dropped
});

test("a day with two sessions round-trips, and a single one stays a plain string", () => {
  // AM military + PM lift on the same day; Wednesday has only one session.
  const fm: Record<string, unknown> = {
    schedule: {
      monday: ["[[M-AM Mon PT Test]]", "[[S-PM Mon Lower A]]"],
      wednesday: "[[M-AM Wed Ruck & Mobility]]",
      sunday: "rest",
    },
  };
  const p = planFromFrontmatter(fm, "p.md", "Military AM + PM");
  assert.deepEqual(p.schedule.monday, ["M-AM Mon PT Test", "S-PM Mon Lower A"]);
  assert.equal(p.schedule.wednesday, "M-AM Wed Ruck & Mobility");
  assert.equal(p.schedule.sunday, "rest");

  const out: Record<string, unknown> = {};
  applyPlanToFrontmatter(out, p);
  const sched = out.schedule as Record<string, string | string[]>;
  assert.deepEqual(sched.monday, ["[[M-AM Mon PT Test]]", "[[S-PM Mon Lower A]]"]);
  assert.equal(sched.wednesday, "[[M-AM Wed Ruck & Mobility]]", "one session must not become a list");
  assert.equal(sched.sunday, "rest");
  assert.equal(sched.tuesday, "");
});

test("a one-item list collapses, so editing a day down to one session leaves no list behind", () => {
  const p = planFromFrontmatter({ schedule: { friday: ["[[Murph]]"] } }, "p.md", "X");
  assert.equal(p.schedule.friday, "Murph");
});

test("a stretch keeps each-side and hold; other exercises gain neither key", () => {
  const ex = exerciseFromFrontmatter({ measurement_type: "timed-hold", exercise_type: "Stretch", per_side: true, hold_seconds: 45 }, "p.md", "Standing Quad Stretch");
  assert.equal(ex.perSide, true);
  assert.equal(ex.holdSec, 45);
  const out: Record<string, unknown> = {};
  applyExerciseToFrontmatter(out, ex);
  assert.equal(out.per_side, true);
  assert.equal(out.hold_seconds, 45);

  const plain = exerciseFromFrontmatter({ measurement_type: "bodyweight-reps", per_side: "nonsense", hold_seconds: -3 }, "q.md", "Squat");
  assert.equal(plain.perSide, false);
  assert.equal(plain.holdSec, null);
  const out2: Record<string, unknown> = { per_side: true, hold_seconds: 30 };
  applyExerciseToFrontmatter(out2, plain);
  assert.equal("per_side" in out2, false);
  assert.equal("hold_seconds" in out2, false);
});

test("a session's cool-down round-trips; a session without one gains no key, and a written one is never removed", () => {
  const fm: Record<string, unknown> = {
    date: "2026-11-30",
    status: "complete",
    sets: [],
    cooldown: [
      { exercise: "[[Standing Quad Stretch]]", left: 45, right: 44 },
      { exercise: "[[Child's Pose]]", seconds: 30 },
      { note: "no exercise, so not read" },
    ],
  };
  const s = sessionFromFrontmatter(fm, "p.md", "2026-11-30 R");
  assert.deepEqual(s.cooldown, [
    { exercise: "Standing Quad Stretch", seconds: null, left: 45, right: 44 },
    { exercise: "Child's Pose", seconds: 30, left: null, right: null },
  ]);
  const out: Record<string, unknown> = {};
  applySessionToFrontmatter(out, s);
  assert.deepEqual(out.cooldown, [
    { exercise: "[[Standing Quad Stretch]]", left: 45, right: 44 },
    { exercise: "[[Child's Pose]]", seconds: 30 },
  ]);

  const none = sessionFromFrontmatter({ date: "2026-11-30", sets: [] }, "q.md", "2026-11-30 R");
  assert.equal("cooldown" in none, false);
  const out2: Record<string, unknown> = {};
  applySessionToFrontmatter(out2, none);
  assert.equal("cooldown" in out2, false);
  const kept: Record<string, unknown> = { cooldown: [{ odd: true }] };
  applySessionToFrontmatter(kept, none);
  assert.deepEqual(kept.cooldown, [{ odd: true }]);
});
