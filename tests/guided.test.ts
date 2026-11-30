import { test } from "node:test";
import assert from "node:assert/strict";
import { CooldownStep, GuidedClock, NEXT_SEC, planSeconds, READY_SEC, stepSeconds, SWITCH_SEC, timeline } from "../src/guided";

const quad: CooldownStep = { exercise: "Standing Quad Stretch", holdSec: 30, perSide: true };
const child: CooldownStep = { exercise: "Child's Pose", holdSec: 40, perSide: false };
const T0 = 1_000_000;
const at = (sec: number) => T0 + sec * 1000;

test("timeline: a lead-in, each side with a gap to switch, and a longer gap before the next stretch", () => {
  const segs = timeline([quad, child]);
  assert.deepEqual(
    segs.map((s) => [s.kind, s.step, s.side, s.seconds, s.start]),
    [
      ["ready", 0, "left", READY_SEC, 0],
      ["hold", 0, "left", 30, 5],
      ["switch", 0, "right", SWITCH_SEC, 35],
      ["hold", 0, "right", 30, 40],
      ["next", 1, null, NEXT_SEC, 70],
      ["hold", 1, null, 40, 80],
    ]
  );
  assert.equal(planSeconds([quad, child]), 120);
  assert.equal(stepSeconds(quad, true) + stepSeconds(child, false), 120);
});

test("clock: runs through the segments on wall time and reports each new one once", () => {
  const c = new GuidedClock([quad, child]);
  c.start(at(0));
  assert.deepEqual(c.observe(at(1)), { index: 0, changed: false });
  assert.deepEqual(c.observe(at(5)), { index: 1, changed: true });
  assert.deepEqual(c.observe(at(6)), { index: 1, changed: false });
  const p = c.position(at(20));
  assert.equal(p.segment!.kind, "hold");
  assert.equal(p.remaining, 15);
  assert.equal(p.fraction, 0.5);
  assert.equal(c.position(at(120)).done, true);
});

test("clock: a phone asleep for two minutes comes back at the end, with the holds it slept through held", () => {
  const c = new GuidedClock([quad, child]);
  c.start(at(0));
  c.observe(at(10));
  const r = c.observe(at(130));
  assert.equal(r.index, 6); // past the last segment
  assert.deepEqual(c.entries(), [
    { exercise: "Standing Quad Stretch", seconds: null, left: 30, right: 30 },
    { exercise: "Child's Pose", seconds: 40, left: null, right: null },
  ]);
});

test("clock: pausing stops time, and resuming picks up where it stopped", () => {
  const c = new GuidedClock([child]);
  c.start(at(0));
  c.pause(at(15));
  assert.equal(c.paused, true);
  assert.equal(c.elapsed(at(100)), 15);
  c.resume(at(100));
  assert.equal(c.elapsed(at(101)), 16);
  assert.equal(c.position(at(101)).remaining, 29); // hold 5..45, 11 s in
});

test("clock: Skip ends a hold early and counts only what was held; a skipped side is not logged", () => {
  const c = new GuidedClock([quad, child]);
  c.start(at(0));
  c.observe(at(5));
  // 12 s into the left side, skip: on to the switch.
  assert.equal(c.skip(at(17)), 2);
  // Skip the switch, then skip the whole right side at once.
  assert.equal(c.skip(at(18)), 3);
  assert.equal(c.skip(at(18)), 4);
  // Let Child's Pose run out.
  c.observe(at(100));
  c.observe(at(200));
  assert.deepEqual(c.entries(), [
    { exercise: "Standing Quad Stretch", seconds: null, left: 12, right: null },
    { exercise: "Child's Pose", seconds: 40, left: null, right: null },
  ]);
});

test("clock: Back restarts a hold that is under way, or goes to the hold before when it has barely begun", () => {
  const c = new GuidedClock([quad, child]);
  c.start(at(0));
  c.observe(at(20)); // 15 s into the left side
  assert.equal(c.back(at(20)), 1);
  assert.equal(c.position(at(20)).remaining, 30);
  // In the switch gap: back to the left side again.
  c.skip(at(21));
  assert.equal(c.back(at(22)), 1);
  // The best of the two tries is kept.
  c.end(at(22));
  assert.deepEqual(c.entries(), [{ exercise: "Standing Quad Stretch", seconds: null, left: 15, right: null }]);
});

test("clock: ending straight away logs nothing", () => {
  const c = new GuidedClock([quad]);
  c.start(at(0));
  c.end(at(2));
  assert.deepEqual(c.entries(), []);
  assert.equal(c.position(at(3)).done, true);
});
