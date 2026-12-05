import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePlates, plateText, platesPerSide } from "../src/plates";

const KG = parsePlates("25, 20, 15, 10, 5, 2.5, 1.25");

test("parsePlates: heaviest first, duplicates and junk dropped", () => {
  assert.deepEqual(KG, [25, 20, 15, 10, 5, 2.5, 1.25]);
  assert.deepEqual(parsePlates("5;10 10 x 1.25"), [10, 5, 1.25]);
  assert.deepEqual(parsePlates(""), []);
});

test("platesPerSide: heaviest first, the fewest plates", () => {
  assert.deepEqual(platesPerSide(100, 20, KG), { plates: [25, 15], short: 0 });
  assert.deepEqual(platesPerSide(62.5, 20, KG), { plates: [20, 1.25], short: 0 });
  assert.deepEqual(platesPerSide(21, 20, KG), { plates: [], short: 0.5 });
  assert.equal(platesPerSide(20, 20, KG), null);
});

test("plateText: in words, with what can't be made", () => {
  assert.equal(plateText(140, 20, KG, "kg"), "Each side: 2 × 25 + 10");
  assert.equal(plateText(20, 20, KG, "kg"), "Just the bar");
  assert.equal(plateText(15, 20, KG, "kg"), "Lighter than the bar (20 kg)");
  assert.equal(plateText(63, 20, KG, "kg"), "Each side: 20 + 1.25 · 0.25 kg short");
  assert.equal(plateText(21, 20, KG, "kg"), "Each side: 0.5 kg — no plate that small");
  assert.equal(plateText(null, 20, KG, "kg"), null);
  assert.equal(plateText(135, 45, parsePlates("45 35 25 10 5 2.5"), "lb"), "Each side: 45");
});
