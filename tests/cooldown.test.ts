import { test } from "node:test";
import assert from "node:assert/strict";
import { cooldownCount, describeStep, focusOf, muscleFamilies, musclesWorked, pickCooldown } from "../src/cooldown";
import { planSeconds } from "../src/guided";
import { Exercise, LoggedSet, MeasurementType, Session } from "../src/types";

const ex = (name: string, muscle: string, secondary: string[] = [], o: Partial<Exercise> = {}): Exercise => ({
  path: `${name}.md`, name, measurementType: "bodyweight-reps" as MeasurementType, muscleGroup: muscle, secondaryMuscles: secondary,
  equipment: "Bodyweight", mechanics: null, exerciseType: "Calisthenics", perSide: false, holdSec: null, media: [], created: null, modified: null, ...o,
});
const stretch = (name: string, muscle: string, secondary: string[] = [], o: Partial<Exercise> = {}) =>
  ex(name, muscle, secondary, { exerciseType: "Stretch", measurementType: "timed-hold", ...o });
const set = (exercise: string, o: Partial<LoggedSet> = {}): LoggedSet => ({
  exercise, reps: null, weight: null, rpe: null, duration: null, distance: null, time: null, ascent: null, hr: null, done: false, ...o,
});
const sess = (date: string, o: Partial<Session> = {}): Session => ({
  path: `${date} ${o.routine ?? "R"}.md`, date, routine: "R", plan: null, status: "complete", sets: [],
  vitals: { avgHr: null, maxHr: null, calories: null, trainingEffect: null, totalTime: null }, created: null, modified: null, ...o,
});

const catalog = [
  ex("Squat", "Quads", ["Glutes", "Hamstrings"]),
  ex("Push-up", "Chest", ["Triceps", "Front delts"]),
  ex("Pull-up", "Back", ["Biceps", "Lats"]),
  stretch("Standing Quad Stretch", "Quads", ["Hip flexors"], { perSide: true, holdSec: 45 }),
  stretch("Standing Hamstring Stretch", "Hamstrings", [], { perSide: true }),
  stretch("Figure-Four Stretch", "Glutes", [], { perSide: true }),
  stretch("Doorway Chest Stretch", "Chest", ["Shoulders"]),
  stretch("Kneeling Lat Stretch", "Back", ["Lats", "Triceps"]),
  stretch("Wall Calf Stretch", "Calves", [], { perSide: true, holdSec: 40 }),
];
const byName = (n: string) => catalog.find((e) => e.name.toLowerCase() === n.toLowerCase()) ?? null;

test("muscleFamilies: the vault's free-text muscles fall into families", () => {
  assert.deepEqual(muscleFamilies("Lats"), ["back"]);
  assert.deepEqual(muscleFamilies("Rear delts"), ["shoulders"]);
  assert.deepEqual(muscleFamilies("Hip flexors"), ["hip flexors"]);
  assert.deepEqual(muscleFamilies("Legs"), ["quads", "hamstrings", "glutes", "calves"]);
  assert.deepEqual(muscleFamilies("Full Body"), []);
  assert.deepEqual(muscleFamilies(" "), []);
});

test("musclesWorked: only exercises performed count, 2 for the main muscle and 1 for each other", () => {
  const s = sess("2026-11-30", { sets: [set("Squat", { reps: 10 }), set("Squat"), set("Push-up"), set("Standing Quad Stretch", { duration: 30 })] });
  const w = musclesWorked(s, byName);
  assert.deepEqual([...w].sort(), [["glutes", 1], ["hamstrings", 1], ["quads", 2]]);
  assert.deepEqual(focusOf(w), ["quads", "glutes", "hamstrings"]);
});

test("musclesWorked: a family counts once per exercise, however many of its muscles are listed", () => {
  const rdl = ex("Romanian Deadlift", "Hamstrings", ["Lats", "Lower Back", "Traps", "Upper Back", "Glutes"]);
  const w = musclesWorked(sess("d", { sets: [set("Romanian Deadlift", { reps: 8, weight: 80 })] }), (n) => (n === "Romanian Deadlift" ? rdl : null));
  assert.deepEqual([...w].sort(), [["back", 1], ["glutes", 1], ["hamstrings", 2], ["traps", 1]]);
});

test("pickCooldown: a leg day gets leg stretches first, spread over the muscles rather than doubled up", () => {
  const w = musclesWorked(sess("d", { sets: [set("Squat", { reps: 10 })] }), byName);
  const steps = pickCooldown(w, catalog, { minutes: 5, holdSec: 30 });
  assert.deepEqual(steps.map((s) => s.exercise), ["Standing Quad Stretch", "Figure-Four Stretch", "Standing Hamstring Stretch"]);
  assert.deepEqual(steps[0], { exercise: "Standing Quad Stretch", holdSec: 45, perSide: true });
  assert.ok(planSeconds(steps) <= 5 * 60);
});

test("pickCooldown: the length caps it, but one stretch always fits", () => {
  const w = musclesWorked(sess("d", { sets: [set("Squat", { reps: 10 }), set("Push-up", { reps: 10 }), set("Pull-up", { reps: 5 })] }), byName);
  const long = pickCooldown(w, catalog, { minutes: 20, holdSec: 30 });
  const short = pickCooldown(w, catalog, { minutes: 1, holdSec: 30 });
  assert.ok(long.length > 3);
  assert.equal(short.length, 1);
  // Nothing the session didn't touch: no calf stretch after squats, push-ups and pull-ups.
  assert.equal(long.some((s) => s.exercise === "Wall Calf Stretch"), false);
});

test("pickCooldown: with no muscles to go on it gives a general one; with no stretches, none", () => {
  const general = pickCooldown(new Map(), catalog, { minutes: 5, holdSec: 30 });
  assert.ok(general.length >= 2);
  assert.deepEqual(pickCooldown(new Map([["quads", 2]]), catalog.filter((e) => e.exerciseType !== "Stretch"), { minutes: 5, holdSec: 30 }), []);
});

test("cooldownCount: finished workouts and daily workouts in the range, never tallies", () => {
  const done = [{ exercise: "Wall Calf Stretch", seconds: null, left: 40, right: 40 }];
  const sessions = [
    sess("2026-11-23", { cooldown: done }),
    sess("2026-11-24", { kind: "daily" }),
    sess("2026-11-25", { kind: "tally" }),
    sess("2026-11-26", { status: "active" }),
    sess("2026-11-30", { cooldown: [{ exercise: "X", seconds: null, left: null, right: null }] }), // nothing held
    sess("2026-12-01", { cooldown: done }),
  ];
  assert.deepEqual(cooldownCount(sessions, "2026-11-23", "2026-11-30"), { done: 1, of: 3 });
});

test("describeStep: seconds, minutes, and each side", () => {
  assert.equal(describeStep({ holdSec: 30, perSide: true }), "30 s each side");
  assert.equal(describeStep({ holdSec: 90, perSide: false }), "1:30");
});
