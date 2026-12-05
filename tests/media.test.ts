import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyMedia, parseMedia } from "../src/media";

test("parseMedia: one value or a list, blanks dropped", () => {
  assert.deepEqual(parseMedia("[[a.gif]]"), ["[[a.gif]]"]);
  assert.deepEqual(parseMedia(["[[a.gif]]", " ", null]), ["[[a.gif]]"]);
  assert.deepEqual(parseMedia(undefined), []);
});

test("classifyMedia: vault pictures shown, web addresses only linked, other links are notes", () => {
  assert.deepEqual(classifyMedia("![[Push-up.gif|300]]"), { kind: "image", target: "Push-up.gif" });
  assert.deepEqual(classifyMedia("Attachments/squat.PNG"), { kind: "image", target: "Attachments/squat.PNG" });
  assert.deepEqual(classifyMedia("https://www.example.com/x.gif"), { kind: "link", url: "https://www.example.com/x.gif", label: "example.com" });
  assert.deepEqual(classifyMedia("[[Squat form notes]]"), { kind: "note", target: "Squat form notes" });
  assert.equal(classifyMedia("  "), null);
});
