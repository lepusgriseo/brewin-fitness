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

test("blank is never a result; zero is one only for reps", () => {
  // A max pull-up test you cannot yet do a rep of is a starting point: 0 → 1 is progress to show.
  assert.equal(bestOf([set({ reps: 0 }), set({ reps: null })], "reps"), 0);
  assert.equal(verdict(1, 0, false, "reps"), "better");
  assert.equal(delta(1, 0, "reps"), 1);
  // For load, time and holds, 0 means nothing was entered.
  assert.equal(bestOf([set({ weight: 0 })], "weight"), null);
  assert.equal(verdict(0, 42, false), null, "without a field, zero still reads as empty");
  assert.equal(verdict(null, 42, false, "reps"), null, "an empty box is never a failure");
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

// ── 1.5.0: matching, blanks, and runs over a different distance ─────────────

test("exercise names match the way the rest of the plugin matches them", () => {
  const sessions = [session("2026-10-05", [set({ exercise: "[[Push-up Test]]", reps: 42 })])];
  const b = benchmarkFor(sessions, "push-up test", "bodyweight-reps", false, "2026-10-12");
  assert.equal(b.target, 42, "a wikilink and a lowercase name are the same exercise");
});

test("a session where the exercise was never filled in is not 'last time'", () => {
  const sessions = [
    session("2026-09-28", [set({ exercise: "Pull-up Test", reps: 6 })]),
    session("2026-10-05", [set({ exercise: "Pull-up Test" })]), // started, never entered
  ];
  const b = benchmarkFor(sessions, "Pull-up Test", "bodyweight-reps", false, "2026-10-12");
  assert.equal(b.lastDate, "2026-09-28");
  assert.equal(b.target, 6);
});

test("a run over the prescribed course compares on time", () => {
  const sessions = [session("2026-10-12", [set({ exercise: "Timed Run", distance: 2.04, time: 601 })])];
  const b = benchmarkFor(sessions, "Timed Run", "cardio-distance", true, "2026-10-19", 2.04);
  assert.equal(b.field, "time");
  assert.equal(b.target, 601, "beat 10:01 on the same 2.04 km route");
});

test("a run over a different distance compares on pace instead", () => {
  // Today's real data: 2.04 km in 10:01, against a routine prescribing 2.414 km.
  const sessions = [session("2026-10-12", [set({ exercise: "Timed Run", distance: 2.04, time: 601 })])];
  const b = benchmarkFor(sessions, "Timed Run", "cardio-distance", true, "2026-10-19", 2.414);
  assert.equal(b.field, "pace");
  assert.equal(b.lowerIsBetter, true);
  assert.ok(Math.abs((b.target ?? 0) - 601 / 2.04) < 1e-9, "seconds per km");
});

test("a time record only counts on the same course", () => {
  const sessions = [
    session("2026-09-21", [set({ exercise: "Timed Run", distance: 2.414, time: 700 })]), // longer course, slower time
    session("2026-10-05", [set({ exercise: "Timed Run", distance: 2.04, time: 640 })]),
    session("2026-10-12", [set({ exercise: "Timed Run", distance: 2.04, time: 601 })]),
  ];
  const b = benchmarkFor(sessions, "Timed Run", "cardio-distance", true, "2026-10-19", 2.04);
  assert.equal(b.field, "time");
  assert.equal(b.best, 601);
  assert.equal(b.bestDate, "2026-10-12", "the 2.414 km run is not a 2.04 km record");
});

test("the dashboard trend: today's test against the previous one", async () => {
  const { testTrend } = await import("../src/comparison");
  const sessions = [
    session("2026-10-05", [set({ exercise: "Push-up Test", reps: 30 }), set({ exercise: "Timed Run", distance: 2.04, time: 640 })]),
    session("2026-10-12", [set({ exercise: "Push-up Test", reps: 27 }), set({ exercise: "Timed Run", distance: 2.04, time: 601 })]),
  ];
  const push = testTrend(sessions, "Push-up Test", "bodyweight-reps", "2026-10-13")!;
  assert.deepEqual([push.latest, push.previous, push.verdict], [27, 30, "worse"]);
  const run = testTrend(sessions, "Timed Run", "cardio-distance", "2026-10-13")!;
  assert.equal(run.field, "time", "same course both weeks");
  assert.deepEqual([run.latest, run.previous, run.verdict], [601, 640, "better"]);
  assert.equal(testTrend([], "Plank", "timed-hold", "2026-10-13"), null);
  const once = testTrend([sessions[1]], "Push-up Test", "bodyweight-reps", "2026-10-13")!;
  assert.deepEqual([once.latest, once.previous, once.verdict], [27, null, null], "a first test has nothing to compare to");
});

test("benchmark values print in their own units", async () => {
  const { formatBeat } = await import("../src/comparison");
  assert.equal(formatBeat(42, "reps"), "42");
  assert.equal(formatBeat(60, "weight"), "60 kg");
  assert.equal(formatBeat(601, "time"), "10:01");
  assert.equal(formatBeat(72, "duration"), "1:12");
  assert.equal(formatBeat(601 / 2.04, "pace"), "4:55/km");
  assert.equal(formatBeat(2.04, "distance"), "2.04 km");
});

test("tally sets are never 'last time' for a workout", () => {
  const tally = { ...session("2026-10-11", [set({ exercise: "Push-up", reps: 10 })]), kind: "tally" as const };
  const workout = session("2026-10-05", [set({ exercise: "Push-up", reps: 25 })]);
  const b = benchmarkFor([workout, tally], "Push-up", "bodyweight-reps", false, "2026-10-12");
  assert.equal(b.lastDate, "2026-10-05", "the hourly tens are not the number to beat");
  assert.equal(b.target, 25);
});

// ── Within a routine ─────────────────────────────────────────────────────────
const inRoutine = (date: string, routine: string | null, sets: LoggedSet[]): Session => ({ ...session(date, sets), routine });

test("last time is this routine's last session, not the exercise's last appearance anywhere", () => {
  const history = [
    inRoutine("2026-10-06", "AM Smoke Session", [set({ exercise: "Push-up", reps: 12 }), set({ exercise: "Push-up", reps: 10 })]),
    inRoutine("2026-09-18", null, [set({ exercise: "Push-up", reps: 50 })]), // a Garmin strength workout
    inRoutine("2026-10-09", "AM PT Test", [set({ exercise: "Push-up", reps: 40 })]),
  ];
  const b = benchmarkFor(history, "Push-up", "bodyweight-reps", false, "2026-10-13", null, "AM Smoke Session");
  assert.equal(b.lastDate, "2026-10-06");
  assert.equal(b.target, 12);
  assert.equal(b.best, 12, "the best is this routine's best too, not the 50 from elsewhere");
  assert.equal(b.routine, "AM Smoke Session");
});

test("a routine's first session has nothing to beat", () => {
  const history = [inRoutine("2026-09-18", null, [set({ exercise: "Squat", reps: 100 })])];
  const b = benchmarkFor(history, "Squat", "bodyweight-reps", false, "2026-10-13", null, "[[AM Smoke Session]]");
  assert.deepEqual([b.lastDate, b.target, b.best], [null, null, null]);
});

test("an ad-hoc session (no routine) still compares against any session", () => {
  const history = [inRoutine("2026-09-18", null, [set({ exercise: "Squat", reps: 100 })]), inRoutine("2026-10-06", "AM Smoke Session", [set({ exercise: "Squat", reps: 20 })])];
  const b = benchmarkFor(history, "Squat", "bodyweight-reps", false, "2026-10-13");
  assert.equal(b.lastDate, "2026-10-06");
  assert.equal(b.best, 100);
});

test("isNewBest: beats the best ever, either direction; never on a first ever session", async () => {
  const { isNewBest } = await import("../src/comparison");
  const set = (o: Record<string, number>) => ({ exercise: "X", reps: null, weight: null, rpe: null, duration: null, distance: null, time: null, ascent: null, hr: null, done: true, ...o });
  assert.equal(isNewBest([set({ reps: 16 }), set({ reps: 12 })], "reps", false, 15), true);
  assert.equal(isNewBest([set({ reps: 15 })], "reps", false, 15), false);
  assert.equal(isNewBest([set({ time: 590 })], "time", true, 600), true);
  assert.equal(isNewBest([set({ reps: 40 })], "reps", false, null), false);
  assert.equal(isNewBest([], "reps", false, 10), false);
});
