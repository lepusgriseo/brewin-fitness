import { test } from "node:test";
import assert from "node:assert/strict";
import { AXIS_GAP, labelsThatFit, leftMargin, textWidth, niceDomain, scaleLinear, axisTicks, mapPoints, linePath, bars, yDomainFor, innerBox } from "../src/chartGeometry";

const box = { width: 200, height: 100, margin: { top: 10, right: 10, bottom: 10, left: 10 } };

test("niceDomain rounds outward and handles flat input", () => {
  const [lo, hi] = niceDomain(52, 68);
  assert.ok(lo <= 52 && hi >= 68);
  assert.deepEqual(niceDomain(5, 5), [4.5, 5.5]);
  assert.deepEqual(niceDomain(0, 0), [0, 1]);
});

test("scaleLinear maps domain endpoints to range endpoints", () => {
  const sc = scaleLinear([0, 10], [0, 100]);
  assert.equal(sc(0), 0);
  assert.equal(sc(10), 100);
  assert.equal(sc(5), 50);
});

test("axisTicks takes round steps, both ends included, with no repeats", () => {
  assert.deepEqual(axisTicks([0, 10]), [0, 2, 4, 6, 8, 10]);
  assert.deepEqual(axisTicks([0, 3]), [0, 1, 2, 3]);
  assert.deepEqual(axisTicks([82, 82.4]), [82, 82.1, 82.2, 82.3, 82.4]);
  assert.deepEqual(axisTicks([4, 4]), [4]);
  assert.deepEqual(axisTicks([20, 70]), [20, 30, 40, 50, 60, 70]);
  assert.deepEqual(axisTicks([0, 1], (n) => String(Math.round(n))), [0, 1]);
  // Whatever the data, the scale's top and bottom are labelled and it is never crowded.
  for (let lo = 0; lo < 90; lo += 7) for (const span of [0, 0.3, 1, 4, 9, 13, 27, 61, 140, 990, 4300]) {
    const dom = yDomainFor([lo, lo + span], false);
    const ticks = axisTicks(dom);
    assert.ok(Math.abs(ticks[0] - dom[0]) < 1e-6 && Math.abs(ticks[ticks.length - 1] - dom[1]) < 1e-6, `${lo}+${span}: ${dom}`);
    assert.ok(ticks.length >= 3 && ticks.length <= 6, `${lo}+${span}: ${ticks}`);
  }
});

test("the left margin grows with the longest number and keeps a gap", () => {
  assert.equal(leftMargin(["0", "5"]), 36);
  assert.ok(leftMargin(["1:30:00"]) >= textWidth("1:30:00") + AXIS_GAP);
  assert.equal(leftMargin(["0"], 52), 52);
});

test("labelsThatFit keeps the last, thins evenly, and holds a line's first", () => {
  const xs = Array.from({ length: 12 }, (_, i) => i * 25);
  const texts = xs.map(() => "10 Dec");
  const kept = labelsThatFit(xs, texts, 10);
  assert.equal(kept[kept.length - 1], 11);
  const gaps = kept.slice(1).map((k, i) => k - kept[i]);
  assert.ok(gaps.every((g) => g === gaps[0]) && gaps[0] * 25 >= textWidth("10 Dec") + 10);
  assert.equal(labelsThatFit(xs, texts, 28, true)[0], 0);
  assert.deepEqual(labelsThatFit([0, 5], ["10 Dec", "11 Dec"], 10, true), [1]);
  assert.deepEqual(labelsThatFit([], [], 10), []);
});

test("mapPoints stays within the inner box and flips y", () => {
  const ib = innerBox(box);
  const pts = mapPoints([{ x: 0, y: 0 }, { x: 10, y: 10 }], box, [0, 10], [0, 10]);
  assert.equal(pts[0].x, ib.x0);
  assert.equal(pts[0].y, ib.y1); // y=0 at the bottom
  assert.equal(pts[1].y, ib.y0); // y=max at the top
});

test("linePath produces an M/L path", () => {
  const d = linePath([{ x: 1, y: 2 }, { x: 3, y: 4 }]);
  assert.equal(d, "M1 2 L3 4");
  assert.equal(linePath([]), "");
});

test("bars fill the inner box and respect count", () => {
  const dom = yDomainFor([10, 20, 30]);
  const rects = bars([10, 20, 30], box, dom);
  assert.equal(rects.length, 3);
  rects.forEach((r) => assert.ok(r.w > 0 && r.h >= 0));
});
