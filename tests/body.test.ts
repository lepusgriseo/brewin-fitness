import { test } from "node:test";
import assert from "node:assert/strict";
import { bodyReadings, change, lastPerWeek, volumePerWeek, weeksBetween, weekStartOf } from "../src/body";
import type { Session } from "../src/types";

const days = [
  { date: "2026-11-02", fm: { weight_kg: 80.4 } },
  { date: "2026-11-05", fm: { weight_kg: "80.1", waist_cm: 86 } },
  { date: "2026-11-19", fm: { weight_kg: 79.2 } },
  { date: "2026-11-20", fm: { weight_kg: 0 } },
  { date: "2026-12-30", fm: { weight_kg: 70 } },
];

test("weeks: Monday or Sunday starts, every week in the range", () => {
  assert.equal(weekStartOf("2026-11-05", 1), "2026-11-02");
  assert.equal(weekStartOf("2026-11-05", 0), "2026-11-01");
  assert.deepEqual(weeksBetween("2026-11-04", "2026-11-20", 1), ["2026-11-02", "2026-11-09", "2026-11-16"]);
});

test("readings: in range, numbers or numeric text, zeros skipped; the last of each week; the change", () => {
  const r = bodyReadings(days, "weight_kg", "2026-11-01", "2026-11-30");
  assert.deepEqual(r.map((x) => x.value), [80.4, 80.1, 79.2]);
  const weeks = weeksBetween("2026-11-01", "2026-11-22", 1);
  const per = lastPerWeek(r, weeks, 1);
  assert.deepEqual(per, [null, 80.1, null, 79.2]);
  assert.equal(change(per), -0.9);
  assert.equal(change([null, 80]), null);
});

test("volumePerWeek: finished sessions only, tallies left out", () => {
  const set = (weight: number, reps: number) => ({ exercise: "Squat", weight, reps, done: true }) as never;
  const s = (date: string, extra: Partial<Session> = {}) => ({ date, status: "complete", sets: [set(100, 5), set(100, 5)], ...extra }) as unknown as Session;
  const weeks = ["2026-11-02", "2026-11-09"];
  assert.deepEqual(volumePerWeek([s("2026-11-03"), s("2026-11-04", { kind: "tally" }), s("2026-11-10", { status: "active" } as Partial<Session>), s("2026-11-12")], weeks, 1), [1000, 1000]);
});
