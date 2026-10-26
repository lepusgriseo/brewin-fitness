import { test } from "node:test";
import assert from "node:assert/strict";
import { daySkeleton, newDayNote } from "../src/dayTemplate.ts";

test("newDayNote: copies the template, filling core Daily notes' placeholders", () => {
  const t = "---\nup: \"[[Days]]\"\n---\n# {{title}}\nMade {{ date }}\n";
  assert.equal(newDayNote(t, "2026-10-22"), "---\nup: \"[[Days]]\"\n---\n# 2026-10-22\nMade 2026-10-22\n");
});

test("newDayNote: no template, or an empty one, falls back to the bare skeleton", () => {
  assert.equal(newDayNote(null, "2026-10-22"), daySkeleton("2026-10-22"));
  assert.equal(newDayNote("  \n", "2026-10-22"), daySkeleton("2026-10-22"));
  assert.match(daySkeleton("2026-10-22"), /^---\nup: "\[\[Days\]\]"\ntags:\n  - Periodic\/Day\n---\n\n# 2026-10-22\n$/);
});
