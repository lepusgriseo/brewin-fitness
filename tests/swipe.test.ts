import { test } from "node:test";
import assert from "node:assert/strict";
import { stepTo, swipeDirection } from "../src/swipe";

test("swipeDirection: left is next, right is previous; short, slanted or slow moves are not swipes", () => {
  assert.equal(swipeDirection(-120, 10, 200), 1);
  assert.equal(swipeDirection(90, -20, 300), -1);
  assert.equal(swipeDirection(-40, 0, 100), 0);
  assert.equal(swipeDirection(-100, 90, 200), 0);
  assert.equal(swipeDirection(-200, 0, 1500), 0);
});

test("stepTo: next and previous, null past the ends", () => {
  const n = ["Squat", "Bench", "Row"];
  assert.equal(stepTo(n, "Squat", 1), "Bench");
  assert.equal(stepTo(n, "Bench", -1), "Squat");
  assert.equal(stepTo(n, "Row", 1), null);
  assert.equal(stepTo(n, "Squat", -1), null);
  assert.equal(stepTo(n, null, 1), "Squat");
  assert.equal(stepTo([], "Squat", 1), null);
});
