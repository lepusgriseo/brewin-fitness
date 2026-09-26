import { test } from "node:test";
import assert from "node:assert/strict";
import { weekdayKey, routineForDate, emptySchedule } from "../src/schedule";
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
