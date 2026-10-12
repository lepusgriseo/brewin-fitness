import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultTallyAmount, formatTally, hourStrip, tallyAmount, tallyDay, tallyField, tallySet, totalsByDay, wakingHours } from "../src/tally";
import { LoggedSet, Session } from "../src/types";

const tallySession = (date: string, sets: LoggedSet[]): Session => ({
  path: `S/${date} Daily Tally.md`, kind: "tally", date, routine: null, plan: null, status: "active", sets,
  vitals: { avgHr: null, maxHr: null, calories: null, trainingEffect: null, totalTime: null }, created: date, modified: date,
});
const push = (at: string, reps = 10) => tallySet("Push-up", "bodyweight-reps", reps, at);
const squat = (at: string, reps = 10) => tallySet("Squat", "bodyweight-reps", reps, at);

test("each kind of exercise tallies in its own unit", () => {
  assert.equal(tallyField("bodyweight-reps"), "reps");
  assert.equal(tallyField("weighted-reps"), "reps");
  assert.equal(tallyField("timed-hold"), "duration");
  assert.equal(tallyField("cardio-distance"), "distance");
  assert.deepEqual(["bodyweight-reps", "timed-hold", "cardio-distance"].map((t) => defaultTallyAmount(t as never)), [10, 30, 1]);
  const hold = tallySet("Plank", "timed-hold", 45, "09:00");
  assert.deepEqual([hold.reps, hold.duration, hold.at, hold.done], [null, 45, "09:00", true]);
});

test("a day adds up, per exercise", () => {
  const s = tallySession("2026-10-12", [push("07:05"), squat("07:06"), push("08:02"), push("09:10", 12), squat("09:11")]);
  const p = tallyDay(s, "Push-up", "bodyweight-reps");
  assert.deepEqual([p.total, p.sets, p.last, [...p.hours].sort((a, b) => a - b)], [32, 3, "09:10", [7, 8, 9]]);
  const q = tallyDay(s, "squat", "bodyweight-reps");
  assert.deepEqual([q.total, q.sets], [20, 2], "matched the way exercise names match everywhere else");
  assert.equal(tallyDay(null, "Push-up", "bodyweight-reps").total, 0);
});

test("the button offers what you tallied last time", () => {
  const sessions = [tallySession("2026-10-11", [push("20:00", 12)]), tallySession("2026-10-12", [push("07:00", 15)])];
  assert.equal(tallyAmount(sessions, "Push-up", "bodyweight-reps"), 15, "the most recent set, today's");
  assert.equal(tallyAmount(sessions, "Squat", "bodyweight-reps"), 10, "never tallied: the default");
  const workout: Session = { ...tallySession("2026-10-12", [push("07:00", 40)]), kind: "workout" };
  assert.equal(tallyAmount([workout], "Push-up", "bodyweight-reps"), 10, "a workout set is not a tally amount");
});

test("waking hours, and the hour strip for an hourly trial", () => {
  assert.deepEqual(wakingHours("06:00", "10:00"), [6, 7, 8, 9]);
  assert.deepEqual(wakingHours("22:00", "06:00"), [], "an inverted range is nothing, not a guess");
  const day = tallyDay(tallySession("2026-10-12", [push("06:10"), push("08:30")]), "Push-up", "bodyweight-reps");
  const strip = hourStrip(day, wakingHours("06:00", "11:00"), 9 * 60 + 15, true);
  assert.deepEqual(strip.map((h) => h.state), ["done", "missed", "done", "now", "upcoming"]);
  const yesterday = hourStrip(day, wakingHours("06:00", "09:00"), 9 * 60, false);
  assert.deepEqual(yesterday.map((h) => h.state), ["done", "missed", "done"], "no 'now' on another day");
});

test("a week's totals, for seeing how the trial is going", () => {
  const sessions = [tallySession("2026-10-12", [push("07:00"), push("08:00")]), tallySession("2026-10-13", [push("07:00", 12)])];
  assert.deepEqual(totalsByDay(sessions, "Push-up", "bodyweight-reps", ["2026-10-12", "2026-10-13", "2026-10-14"]), [20, 12, 0]);
});

test("amounts print in their own units", () => {
  assert.equal(formatTally(10, "bodyweight-reps"), "10");
  assert.equal(formatTally(45, "timed-hold"), "45s");
  assert.equal(formatTally(90, "timed-hold"), "1:30");
  assert.equal(formatTally(1.5, "cardio-distance"), "1.5 km");
});
