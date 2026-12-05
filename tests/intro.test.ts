import { test } from "node:test";
import assert from "node:assert/strict";
import { introSteps, nextIntroStep } from "../src/intro";

test("introSteps: explained top-down, plan → routine → exercise → session", () => {
  assert.deepEqual(introSteps({ plans: 0, routines: 0, exercises: 0, sessions: 0 }).map((s) => s.kind), ["plan", "routine", "exercise", "session"]);
});

test("nextIntroStep: made bottom-up; null once there's one of each", () => {
  assert.equal(nextIntroStep({ plans: 0, routines: 0, exercises: 0, sessions: 0 }), "exercise");
  assert.equal(nextIntroStep({ plans: 0, routines: 0, exercises: 4, sessions: 0 }), "routine");
  assert.equal(nextIntroStep({ plans: 0, routines: 1, exercises: 4, sessions: 2 }), "plan");
  assert.equal(nextIntroStep({ plans: 1, routines: 1, exercises: 4, sessions: 0 }), "session");
  assert.equal(nextIntroStep({ plans: 1, routines: 1, exercises: 4, sessions: 9 }), null);
});
