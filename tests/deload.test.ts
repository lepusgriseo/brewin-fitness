import { test } from "node:test";
import assert from "node:assert/strict";
import { deloadCheck } from "../src/deload";
import type { LoggedSet, RoutineExercise, Session } from "../src/types";

const set = (exercise: string, reps: number, rpe: number | null = null): LoggedSet => ({
  exercise, reps, weight: 60, rpe, duration: null, distance: null, time: null, ascent: null, hr: null, done: true,
});
const session = (date: string, sets: LoggedSet[]): Session => ({ date, routine: "Upper", status: "complete", sets } as unknown as Session);
const target = (reps: string) => ({ exercise: "", targetReps: reps } as RoutineExercise);
const fives = () => target("5");

test("deloadCheck: a rising share of missed reps suggests a lighter week, naming the lifts", () => {
  const sessions = [
    session("2026-11-10", [set("Squat", 5), set("Squat", 5), set("Bench", 5), set("Bench", 5)]),
    session("2026-11-17", [set("Squat", 5), set("Squat", 5), set("Bench", 5), set("Bench", 5)]),
    session("2026-11-24", [set("Squat", 4), set("Squat", 3), set("Bench", 5), set("Bench", 4)]),
    session("2026-12-01", [set("Squat", 4), set("Squat", 5), set("Bench", 5), set("Bench", 5)]),
  ];
  const r = deloadCheck(sessions, fives, "2026-12-05");
  assert.equal(r.suggest, true);
  assert.match(r.reasons[0], /4 of 8 sets fell short.*50%, up from 0%/);
  assert.deepEqual(r.stalling, ["Squat", "Bench"]);
  assert.deepEqual(r.weeks.map((w) => w.start), ["2026-11-08", "2026-11-15", "2026-11-22", "2026-11-29"]);
});

test("deloadCheck: too few sets, or no rise, suggests nothing", () => {
  const few = [session("2026-12-01", [set("Squat", 3), set("Squat", 3)])];
  assert.equal(deloadCheck(few, fives, "2026-12-05").suggest, false);
  const steady = ["2026-11-10", "2026-11-17", "2026-11-24", "2026-12-01"].map((d) => session(d, [set("Squat", 4), set("Squat", 5), set("Squat", 5), set("Squat", 5)]));
  assert.equal(deloadCheck(steady, fives, "2026-12-05").suggest, false);
});

test("deloadCheck: high and rising RPE suggests one; unfinished and tally sessions are ignored", () => {
  const sessions = [
    session("2026-11-12", [set("Row", 8, 7), set("Row", 8, 7.5)]),
    session("2026-11-26", [set("Row", 8, 9), set("Row", 8, 9)]),
    session("2026-12-02", [set("Row", 8, 9), set("Row", 8, 9.5)]),
    { ...session("2026-12-03", [set("Row", 1, 10)]), status: "active" } as Session,
  ];
  const r = deloadCheck(sessions, () => null, "2026-12-05");
  assert.equal(r.suggest, true);
  assert.match(r.reasons[0], /RPE 9\.1 .* up from 7\.3/);
});
