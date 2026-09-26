import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWikiLink, toWikiLink, sameLink } from "../src/links";

test("parseWikiLink extracts the basename", () => {
  assert.equal(parseWikiLink("[[Barbell Back Squat]]"), "Barbell Back Squat");
  assert.equal(parseWikiLink("[[Squats/Barbell Back Squat]]"), "Barbell Back Squat");
  assert.equal(parseWikiLink("[[Barbell Back Squat|Squat]]"), "Barbell Back Squat");
  assert.equal(parseWikiLink("Barbell Back Squat"), "Barbell Back Squat");
  assert.equal(parseWikiLink(""), null);
  assert.equal(parseWikiLink(null), null);
});

test("toWikiLink wraps a name", () => {
  assert.equal(toWikiLink("Bench Press"), "[[Bench Press]]");
});

test("sameLink is case-insensitive and link-format tolerant", () => {
  assert.ok(sameLink("[[Bench Press]]", "bench press"));
  assert.ok(!sameLink("Bench Press", "Squat"));
});
