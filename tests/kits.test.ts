import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_KITS, inKit, parseKits } from "../src/kits";

test("parseKits: one per line, an empty kit has everything, junk and repeats skipped", () => {
  const kits = parseKits(DEFAULT_KITS + "\nno colon here\nhome: Barbell");
  assert.deepEqual(kits.map((k) => [k.name, k.equipment.length]), [["Home", 5], ["Gym", 0], ["Travel", 4]]);
  assert.deepEqual(parseKits(""), []);
});

test("inKit: case-insensitive; no kit or an empty kit allows all; unknown equipment is shown", () => {
  const [home, gym] = parseKits(DEFAULT_KITS);
  assert.equal(inKit("Dumbbell", home), true);
  assert.equal(inKit("barbell", home), false);
  assert.equal(inKit("Barbell", gym), true);
  assert.equal(inKit("", home), true);
  assert.equal(inKit("Barbell", null), true);
});
