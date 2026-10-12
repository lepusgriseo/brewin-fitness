import { test } from "node:test";
import assert from "node:assert/strict";
import { emptySchedule, isRestDay, routineForDate, slotsForDate, weekdayKey } from "../src/schedule";
import { Plan } from "../src/types";

test("weekdayKey maps ISO dates to Monday-first keys", () => {
  assert.equal(weekdayKey("2026-07-20"), "monday"); // 2026-07-20 is a Monday
  assert.equal(weekdayKey("2026-07-25"), "saturday");
  assert.equal(weekdayKey("2026-07-26"), "sunday");
  assert.equal(weekdayKey("not-a-date"), null);
});

const plan: Plan = {
  path: "p", name: "P",
  schedule: {
    ...emptySchedule(),
    monday: "Heavy Upper A",
    wednesday: "rest",
    saturday: "Zone 2 Run",
  },
  created: null, modified: null,
};

test("routineForDate resolves via the weekday map", () => {
  assert.equal(routineForDate(plan, "2026-07-20"), "Heavy Upper A"); // Monday
  assert.equal(routineForDate(plan, "2026-07-22"), "rest"); // Wednesday
  assert.equal(routineForDate(plan, "2026-07-25"), "Zone 2 Run"); // Saturday
  assert.equal(routineForDate(plan, "2026-07-21"), null); // Tuesday unset
  assert.equal(routineForDate(null, "2026-07-20"), null);
});

// ── several sessions in one day ───────────────────────────────────────────────

const twoADay = (): Plan => ({
  path: "P/Military.md",
  name: "Military AM + PM",
  schedule: {
    monday: ["PT Test", "Lower A"],
    tuesday: ["Smoke Session", "Press"],
    wednesday: "Ruck",
    thursday: ["Ladders", "rest"],
    friday: "rest",
    saturday: null,
    sunday: ["rest"],
  },
  created: null,
  modified: null,
});

test("a day can hold a morning and an evening session, in order", () => {
  const p = twoADay();
  assert.deepEqual(slotsForDate(p, "2026-10-12"), ["PT Test", "Lower A"]); // a Monday
  assert.deepEqual(slotsForDate(p, "2026-10-14"), ["Ruck"], "a single value still works");
  assert.deepEqual(slotsForDate(p, "2026-10-15"), ["Ladders"], "a 'rest' slot is not a routine");
});

test("the first slot is what single-session callers get", () => {
  const p = twoADay();
  assert.equal(routineForDate(p, "2026-10-12"), "PT Test");
  assert.equal(routineForDate(p, "2026-10-16"), "rest", "a pure rest day still reports rest");
  assert.equal(routineForDate(p, "2026-10-17"), null);
});

test("rest means rest, and empty means empty", () => {
  const p = twoADay();
  assert.equal(isRestDay(p, "2026-10-16"), true, "Friday says rest");
  assert.equal(isRestDay(p, "2026-10-18"), true, "a list holding only rest is still a rest day");
  assert.equal(isRestDay(p, "2026-10-17"), false, "Saturday is unset, which is not the same as rest");
  assert.equal(isRestDay(p, "2026-10-15"), false, "a day with a session is not a rest day");
  assert.equal(isRestDay(null, "2026-10-12"), false);
});
