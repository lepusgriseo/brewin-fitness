import { test } from "node:test";
import assert from "node:assert/strict";
import { parseISO, formatISO, coerceISO, addDays, shiftISO, dayOfWeek } from "../src/dates";

test("parse/format round-trip", () => {
  const d = parseISO("2026-07-25");
  assert.ok(d);
  assert.equal(formatISO(d!), "2026-07-25");
  assert.equal(parseISO("nope"), null);
});

test("coerceISO handles Date and string", () => {
  assert.equal(coerceISO("2026-07-25"), "2026-07-25");
  assert.equal(coerceISO(new Date(Date.UTC(2026, 6, 25))), "2026-07-25");
  assert.equal(coerceISO(""), null);
});

test("addDays / shiftISO move by whole days with no DST drift", () => {
  assert.equal(formatISO(addDays(parseISO("2026-07-25")!, 7)), "2026-08-01");
  assert.equal(shiftISO("2026-07-25", -1), "2026-07-24");
});

test("dayOfWeek is 0=Sun..6=Sat", () => {
  assert.equal(dayOfWeek(parseISO("2026-07-25")!), 6); // Saturday
});
