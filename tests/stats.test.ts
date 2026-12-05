import { test } from "node:test";
import assert from "node:assert/strict";
import { personalRecords, recordBoard, sessionVolume, planAdherence, trainingDaysPerWeek, missedSessionsInWindow } from "../src/stats";
import { emptySchedule } from "../src/schedule";
import { LoggedSet, Plan, Session } from "../src/types";

const blank: Omit<LoggedSet, "exercise"> = {
  reps: null, weight: null, rpe: null, duration: null, distance: null, time: null, ascent: null, hr: null, done: true,
};
const s = (exercise: string, o: Partial<LoggedSet>): LoggedSet => ({ exercise, ...blank, ...o });
const sess = (date: string, sets: LoggedSet[]): Session => ({
  path: date, date, routine: "R", plan: null, status: "complete", sets,
  vitals: { avgHr: null, maxHr: null, calories: null, trainingEffect: null, totalTime: null },
  created: null, modified: null,
});

test("personalRecords: new max weight sets a PR, ties do not", () => {
  const sessions = [
    sess("2026-07-01", [s("Bench", { reps: 5, weight: 60 })]),
    sess("2026-07-08", [s("Bench", { reps: 5, weight: 60 })]), // tie -> no weight PR
    sess("2026-07-15", [s("Bench", { reps: 5, weight: 65 })]), // new PR
  ];
  const weightPRs = personalRecords(sessions, "Bench").filter((p) => p.kind === "weight");
  assert.deepEqual(weightPRs.map((p) => p.value), [60, 65]);
});

test("personalRecords: reps PR for bodyweight and pace PR for cardio", () => {
  const bw = personalRecords(
    [sess("2026-07-01", [s("Pullup", { reps: 8 })]), sess("2026-07-08", [s("Pullup", { reps: 10 })])],
    "Pullup"
  );
  assert.deepEqual(bw.filter((p) => p.kind === "reps").map((p) => p.value), [8, 10]);

  const cardio = personalRecords(
    [sess("2026-07-01", [s("Run", { distance: 5, time: 1600 })]), sess("2026-07-08", [s("Run", { distance: 5, time: 1500 })])],
    "Run"
  );
  // faster pace on the second run is a PR
  assert.equal(cardio.filter((p) => p.kind === "pace").length, 2);
});

test("sessionVolume totals every set", () => {
  assert.equal(sessionVolume(sess("2026-07-01", [s("Bench", { reps: 5, weight: 60 }), s("Squat", { reps: 5, weight: 100 })])), 300 + 500);
});

const plan: Plan = {
  path: "p", name: "P",
  schedule: { ...emptySchedule(), monday: "A", wednesday: "B", friday: "A", sunday: "rest" },
  created: null, modified: null,
};

test("trainingDaysPerWeek counts non-rest days", () => {
  assert.equal(trainingDaysPerWeek(plan), 3);
});

test("planAdherence compares scheduled vs logged in range", () => {
  // Week of 2026-07-20 (Mon) .. 2026-07-26 (Sun): scheduled Mon/Wed/Fri = 3
  const sessions = [sess("2026-07-20", [s("A", { reps: 5, weight: 50 })]), sess("2026-07-22", [s("B", { reps: 5, weight: 50 })])];
  const a = planAdherence(plan, sessions, "2026-07-20", "2026-07-26");
  assert.equal(a.scheduled, 3);
  assert.equal(a.completed, 2);
  assert.ok(Math.abs(a.ratio - 2 / 3) < 1e-9);
});

// ── missedSessionsInWindow ──────────────────────────────────────────────────

test("missedSessionsInWindow counts scheduled-but-unlogged days strictly before today", () => {
  // today = 2026-07-27 (Mon); trailing 7 days = 2026-07-20..2026-07-26, scheduled Mon/Wed/Fri = 3
  const sessions = [sess("2026-07-20", [s("A", { reps: 5, weight: 50 })])]; // only Monday logged
  assert.equal(missedSessionsInWindow(plan, sessions, "2026-07-27", 7), 2); // Wed + Fri missed
});

test("missedSessionsInWindow excludes today itself", () => {
  // Nothing logged for today (2026-07-27, a Monday, scheduled) — shouldn't count since it's not over.
  assert.equal(missedSessionsInWindow(plan, [], "2026-07-27", 0), 0);
});

test("missedSessionsInWindow with no active plan is 0, not an error", () => {
  assert.equal(missedSessionsInWindow(null, [], "2026-07-27", 7), 0);
});

test("missedSessionsInWindow is 0 when everything scheduled was logged", () => {
  const sessions = [
    sess("2026-07-20", [s("A", { reps: 5, weight: 50 })]),
    sess("2026-07-22", [s("A", { reps: 5, weight: 50 })]),
    sess("2026-07-24", [s("A", { reps: 5, weight: 50 })]),
  ];
  assert.equal(missedSessionsInWindow(plan, sessions, "2026-07-27", 7), 0);
});

test("personalRecords: tally sets are not best efforts", () => {
  const tally: Session = { ...sess("2026-10-06", [s("Squat", { reps: 15 })]), kind: "tally", routine: null };
  const prs = personalRecords([sess("2026-10-01", [s("Squat", { reps: 12 })]), tally], "Squat");
  assert.deepEqual(prs.map((p) => [p.dateISO, p.value]), [["2026-10-01", 12]]);
});

test("recordBoard: each exercise's bests, newest record first, tally sets left out", () => {
  const rows = recordBoard([
    sess("2026-07-01", [s("Bench", { reps: 5, weight: 60 }), s("Pullup", { reps: 8 })]),
    sess("2026-07-08", [s("Bench", { reps: 3, weight: 70 }), s("Plank", { duration: 60 })]),
    sess("2026-07-15", [s("Pullup", { reps: 10 })]),
    { ...sess("2026-07-20", [s("Pullup", { reps: 30 })]), kind: "tally" },
  ]);
  assert.deepEqual(rows.map((r) => [r.exercise, r.latest]), [["Pullup", "2026-07-15"], ["Bench", "2026-07-08"], ["Plank", "2026-07-08"]]);
  assert.deepEqual(rows[1].records.map((r) => [r.kind, r.value]), [["weight", 70], ["e1rm", 77]]);
  assert.deepEqual(rows[0].records.map((r) => [r.kind, r.value, r.dateISO]), [["reps", 10, "2026-07-15"]]);
  assert.deepEqual(recordBoard([]), []);
});
