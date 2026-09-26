import { test } from "node:test";
import assert from "node:assert/strict";
import { epley, estimateLoad } from "../src/oneRepMax";

test("epley: single rep returns the weight", () => {
  assert.equal(epley(100, 1), 100);
  assert.equal(epley(100, 0), 100);
});

test("epley: multi-rep adds the standard increment", () => {
  assert.ok(Math.abs(epley(100, 5) - 116.6667) < 0.01);
  assert.ok(Math.abs(epley(60, 10) - 80) < 0.01);
});

test("epley: non-positive weight is zero", () => {
  assert.equal(epley(0, 5), 0);
  assert.equal(epley(-20, 5), 0);
});

test("estimateLoad inverts epley", () => {
  const e1rm = epley(100, 5);
  assert.ok(Math.abs(estimateLoad(e1rm, 5) - 100) < 0.01);
  assert.equal(estimateLoad(120, 1), 120);
});
