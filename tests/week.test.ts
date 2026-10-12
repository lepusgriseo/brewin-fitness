import assert from "node:assert/strict";
import { test } from "node:test";
import { missedSessionsInWindow, planAdherence, sessionCounts, sessionsPerWeek, trainingDaysPerWeek, weekStatus } from "../src/stats";
import { planFromFrontmatter, scheduleYamlLines } from "../src/plan";
import { formatSet, setVolume } from "../src/setMetrics";
import { LoggedSet, Plan, Session } from "../src/types";

const set = (p: Partial<LoggedSet>): LoggedSet => ({
  exercise: "X", reps: null, weight: null, rpe: null, duration: null,
  distance: null, time: null, ascent: null, hr: null, done: false, ...p,
});
const sess = (date: string, routine: string, sets: LoggedSet[] = [set({ reps: 10 })], status: Session["status"] = "active"): Session => ({
  path: `S/${date} ${routine}.md`, date, routine, plan: "Military AM + Strength PM", status, sets,
  vitals: { avgHr: null, maxHr: null, calories: null, trainingEffect: null, totalTime: null },
  created: date, modified: date,
});

// The real plan, as the user has it: two sessions Mon–Thu, one Fri/Sat, rest Sunday.
const plan: Plan = {
  path: "P.md", name: "Military AM + Strength PM", created: null, modified: null,
  schedule: {
    monday: ["AM PT Test", "PM Strength — Lower A (Squat)"],
    tuesday: ["AM Smoke Session", "PM Strength — Press"],
    wednesday: ["AM Ruck & Mobility", "PM Strength — Pull"],
    thursday: ["AM Ladders", "PM Mobility"],
    friday: "AM Murph (Scaled)",
    saturday: "AM Long Ruck",
    sunday: "rest",
  },
};

test("a plan counts sessions, not just days", () => {
  assert.equal(trainingDaysPerWeek(plan), 6);
  assert.equal(sessionsPerWeek(plan), 10);
});

test("logging only the morning session is half a day, not a whole one", () => {
  // Monday 2026-10-12: the PT test was logged, the evening lift was not.
  const a = planAdherence(plan, [sess("2026-10-12", "AM PT Test")], "2026-10-12", "2026-10-12");
  assert.deepEqual([a.scheduled, a.completed], [2, 1]);
});

test("swapping the evening for the bodyweight version still counts", () => {
  const a = planAdherence(plan, [sess("2026-10-12", "AM PT Test"), sess("2026-10-12", "PM Bodyweight — Lower")], "2026-10-12", "2026-10-12");
  assert.deepEqual([a.scheduled, a.completed], [2, 2]);
});

test("a session opened and abandoned is not training", () => {
  assert.equal(sessionCounts(sess("2026-10-12", "AM PT Test", [set({})])), false);
  assert.equal(sessionCounts(sess("2026-10-12", "AM PT Test", [set({})], "complete")), true, "explicitly finished counts");
  const a = planAdherence(plan, [sess("2026-10-12", "AM PT Test", [set({})])], "2026-10-12", "2026-10-12");
  assert.equal(a.completed, 0);
});

test("the shared backlog now sees a missed evening session", () => {
  // Window Mon 12 → Wed 14 (today Thu 15). Logged: Mon AM, Tue AM+PM, Wed AM. Missed: Mon PM, Wed PM.
  const sessions = [
    sess("2026-10-12", "AM PT Test"),
    sess("2026-10-13", "AM Smoke Session"), sess("2026-10-13", "PM Strength — Press"),
    sess("2026-10-14", "AM Ruck & Mobility"),
  ];
  assert.equal(missedSessionsInWindow(plan, sessions, "2026-10-15", 3), 2, "the old day-based count said 0");
});

test("the week strip shows each session's state", () => {
  const sessions = [
    sess("2026-10-12", "AM PT Test"),
    sess("2026-10-13", "AM Smoke Session"),
    sess("2026-10-18", "Easy walk"), // training on the rest day
  ];
  const week = weekStatus(plan, sessions, "2026-10-14", 1); // a Wednesday, Monday-first week
  assert.equal(week.length, 7);
  assert.equal(week[0].date, "2026-10-12", "the week starts on Monday");
  assert.deepEqual(week[0].slots.map((s) => s.state), ["done", "missed"]);
  assert.deepEqual(week[1].slots.map((s) => s.state), ["done", "missed"]);
  assert.deepEqual(week[2].slots.map((s) => s.state), ["today", "today"]);
  assert.equal(week[2].isToday, true);
  assert.deepEqual(week[4].slots.map((s) => s.state), ["upcoming"]);
  assert.equal(week[6].rest, true);
  assert.equal(week[6].extras.length, 1, "the Sunday walk is shown as an extra");
  assert.equal(week[0].slots[0].sessionPath, "S/2026-10-12 AM PT Test.md");
});

test("a Sunday-first week starts on Sunday", () => {
  const week = weekStatus(plan, [], "2026-10-14", 0);
  assert.equal(week[0].date, "2026-10-11");
});

test("a new plan writes a two-session day as a list, which reads back as two sessions", () => {
  const lines = scheduleYamlLines(plan.schedule);
  assert.ok(lines.includes("  monday:"), "a list header, not a quoted string");
  assert.ok(lines.includes('    - "[[AM PT Test]]"'));
  assert.ok(lines.includes('  friday: "[[AM Murph (Scaled)]]"'));
  assert.ok(!lines.some((l) => l.includes("]],[[")), "never the old comma-joined string");
  // Round trip through a minimal YAML reading of those lines.
  const fm = { schedule: { monday: ["[[AM PT Test]]", "[[PM Strength — Lower A (Squat)]]"], friday: "[[AM Murph (Scaled)]]" } };
  const back = planFromFrontmatter(fm, "p.md", "x");
  assert.deepEqual(back.schedule.monday, ["AM PT Test", "PM Strength — Lower A (Squat)"]);
});

test("0 kg of added load is no added load", () => {
  // Today's real PT test: 27 push-ups typed with weight 0 counted as zero volume.
  assert.equal(setVolume(set({ reps: 27, weight: 0 }), "bodyweight-reps"), 27);
  assert.equal(setVolume(set({ reps: 3, weight: 6 }), "bodyweight-reps"), 18);
  assert.equal(formatSet(set({ reps: 27, weight: 0 }), "bodyweight-reps"), "27 reps", "no '+0'");
  assert.equal(formatSet(set({ duration: 72, weight: 0 }), "timed-hold"), "1m 12s");
});

test("an abandoned PT test with only its seeded distance is not training", () => {
  const s = sess("2026-10-12", "AM PT Test", [set({ exercise: "Timed Run", distance: 2.414 })]);
  assert.equal(sessionCounts(s), false);
  const a = planAdherence(plan, [s], "2026-10-12", "2026-10-12");
  assert.equal(a.completed, 0, "the backlog must still count it as missed");
});

test("a day's tally never stands in for a planned session", () => {
  const tally: Session = { ...sess("2026-10-12", "Daily Tally"), kind: "tally", routine: null };
  assert.equal(sessionCounts(tally), false);
  // Monday has two slots; only the tally was logged: nothing is done.
  const a = planAdherence(plan, [tally], "2026-10-12", "2026-10-12");
  assert.equal(a.completed, 0);
  const week = weekStatus(plan, [tally], "2026-10-12", 1);
  assert.equal(week[0].extras.length, 0, "and it is not an unplanned extra either");
});
