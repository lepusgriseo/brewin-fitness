import { test } from "node:test";
import assert from "node:assert/strict";
import { niceDomain, scaleLinear, axisTicks, mapPoints, linePath, bars, yDomainFor, innerBox } from "../src/chartGeometry";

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

test("axisTicks spans the domain inclusively", () => {
  const t = axisTicks([0, 10], 5);
  assert.equal(t.length, 6);
  assert.equal(t[0], 0);
  assert.equal(t[5], 10);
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
