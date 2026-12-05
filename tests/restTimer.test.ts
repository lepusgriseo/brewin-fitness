import assert from "node:assert/strict";
import { test } from "node:test";
import { RestClock } from "../src/restTimer";

test("the rest clock counts down from wall-clock time", () => {
  const c = new RestClock();
  c.start(90, 0);
  assert.equal(c.running, true);
  assert.equal(c.remaining(0), 90);
  assert.equal(c.remaining(30_000), 60);
  assert.equal(c.remaining(89_500), 1, "rounds up, so it never shows 0 while time remains");
  assert.equal(c.remaining(200_000), 0, "never negative, e.g. after the phone slept through it");
});

test("the chime fires exactly once per rest", () => {
  const c = new RestClock();
  c.start(10, 0);
  assert.equal(c.shouldAnnounce(5_000), false);
  assert.equal(c.shouldAnnounce(10_000), true);
  assert.equal(c.shouldAnnounce(10_250), false, "later ticks do not repeat it");
  c.start(10, 20_000);
  assert.equal(c.shouldAnnounce(30_000), true, "a new rest gets its own chime");
});

test("adding and removing time", () => {
  const c = new RestClock();
  c.start(60, 0);
  c.add(15, 0);
  assert.equal(c.remaining(0), 75);
  c.add(-120, 10_000);
  assert.equal(c.remaining(10_000), 0, "cutting past zero ends the rest rather than going negative");
  c.stop();
  assert.equal(c.running, false);
  c.add(30, 0);
  assert.equal(c.running, false, "adding to a stopped clock does not start it");
});

test("progress runs from 0 to 1", () => {
  const c = new RestClock();
  c.start(100, 0);
  assert.equal(c.fraction(0), 0);
  assert.equal(c.fraction(50_000), 0.5);
  assert.equal(c.fraction(150_000), 1);
});

test("pickLocalVoice: on-device only, the device's language first, null with no local voice", async () => {
  const { pickLocalVoice } = await import("../src/restTimer");
  const v = (name: string, lang: string, localService: boolean, isDefault = false) => ({ name, lang, localService, default: isDefault });
  const voices = [v("Google UK English", "en-GB", false, true), v("Daniel", "en-GB", true), v("Samantha", "en-US", true, true), v("Monica", "es-ES", true)];
  assert.equal(pickLocalVoice(voices, "en-GB")?.name, "Daniel");
  assert.equal(pickLocalVoice(voices, "en-AU")?.name, "Samantha");
  assert.equal(pickLocalVoice(voices, "es")?.name, "Monica");
  assert.equal(pickLocalVoice(voices, "fr-FR")?.name, "Samantha");
  assert.equal(pickLocalVoice([v("Google US English", "en-US", false, true)], "en-US"), null);
  assert.equal(pickLocalVoice([], "en"), null);
});
