import assert from "node:assert/strict";
import { test } from "node:test";
import { dailyRange, dailyStreak, dailyWeek } from "../src/daily";
import { applyRung, ladderLine, ladderState, repRange, stepBar } from "../src/ladder";
import { routineExerciseToObject, routineFromFrontmatter } from "../src/routine";
import { applySessionToFrontmatter, sessionFromFrontmatter } from "../src/session";
import { planAdherence, sessionCounts } from "../src/stats";
import { fitnessRange } from "../src/rangeSummary";
import { LoggedSet, MeasurementType, Plan, RoutineExercise, Session, Weekday } from "../src/types";

// Invented: a "Foundation" routine done daily beside an "Evening Lift" plan. 2026-10-12 is a Monday.
const set = (p: Partial<LoggedSet>): LoggedSet => ({
  exercise: "X", reps: null, weight: null, rpe: null, duration: null,
  distance: null, time: null, ascent: null, hr: null, done: false, ...p,
});
const vitals = { avgHr: null, maxHr: null, calories: null, trainingEffect: null, totalTime: null };
const sess = (date: string, routine: string, sets: LoggedSet[], kind: Session["kind"] = "daily", status: Session["status"] = "active"): Session => ({
  path: `S/${date} ${routine}.md`, kind, date, routine, plan: null, status, sets, vitals, created: date, modified: date,
});
const reps = (exercise: string, ...n: number[]) => n.map((r) => set({ exercise, reps: r, done: true }));
const ALL: Weekday[] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

const pushSlot: RoutineExercise = {
  exercise: "Knee Push-up", targetSets: 2, targetReps: "8-15", targetWeight: null, targetRpe: null,
  targetRest: 45, targetTempo: null, targetDuration: null, targetDistance: null,
  ladder: ["Wall Push-up", "Knee Push-up", "Push-up", "Ring Push-up"],
};
const typeOf = (): MeasurementType => "bodyweight-reps";

test("a rep range's top is the bar; open efforts and shapes have none", () => {
  assert.deepEqual(repRange("8-15"), { low: 8, high: 15 });
  assert.deepEqual(repRange("15–8"), { low: 8, high: 15 });
  assert.deepEqual(repRange("12 per leg"), { low: 12, high: 12 });
  assert.equal(repRange("AMRAP"), null);
  assert.equal(repRange("max in 2 min"), null);
  assert.equal(repRange("1-10-1"), null);
  assert.deepEqual(stepBar(pushSlot, "bodyweight-reps"), { field: "reps", value: 15 });
  assert.deepEqual(stepBar({ ...pushSlot, targetDuration: 40 }, "timed-hold"), { field: "duration", value: 40 });
  assert.equal(stepBar({ ...pushSlot, targetReps: "AMRAP" }, "bodyweight-reps"), null);
});

test("the next step is offered after the bar is cleared on every set, two sessions running", () => {
  const one = [sess("2026-10-12", "Foundation", reps("Knee Push-up", 15, 15))];
  const s1 = ladderState(pushSlot, "Foundation", one, typeOf)!;
  assert.deepEqual([s1.index, s1.next, s1.streak, s1.ready, s1.last], [1, "Push-up", 1, false, 15]);
  assert.equal(ladderLine(s1, 2), "Step 2 of 4 · 1 more session of 2 × 15 reps → Push-up");
  assert.equal(ladderLine(ladderState(pushSlot, "Foundation", [], typeOf)!, 2), "Step 2 of 4 · 2 sessions in a row of 2 × 15 reps → Push-up");

  const two = [...one, sess("2026-10-13", "Foundation", reps("Knee Push-up", 16, 15))];
  const s2 = ladderState(pushSlot, "Foundation", two, typeOf)!;
  assert.equal(s2.ready, true);
  assert.equal(ladderLine(s2, 2), "Step 2 of 4 · ready for Push-up");

  // One set short in the latest session: back to nought, and not ready.
  const short = [...two, sess("2026-10-14", "Foundation", reps("Knee Push-up", 15, 14))];
  const s3 = ladderState(pushSlot, "Foundation", short, typeOf)!;
  assert.deepEqual([s3.streak, s3.ready, s3.last, s3.lastCleared], [0, false, 15, 1]);
  assert.equal(ladderLine(s3, 2), "Step 2 of 4 · 2 sessions in a row of 2 × 15 reps → Push-up · last time 1 of 2 sets got there");
  assert.equal(ladderLine({ ...s3, bar: { field: "duration", value: 45 } }, 1), "Step 2 of 4 · 2 sessions in a row of 0:45 held → Push-up · last time 1 of 1 set got there");
});

test("only this routine's sessions count, and stepping back down starts the count afresh", () => {
  const elsewhere = [
    sess("2026-10-12", "Evening Lift", reps("Knee Push-up", 20, 20), "workout"),
    sess("2026-10-13", "Evening Lift", reps("Knee Push-up", 20, 20), "workout"),
  ];
  assert.equal(ladderState(pushSlot, "Foundation", elsewhere, typeOf)!.streak, 0);

  // Two good sessions on Knee Push-up, then a session on the step above: back on Knee Push-up
  // (stepped down), the newest ladder session isn't on this step, so the count is 0.
  const steppedDown = [
    sess("2026-10-12", "Foundation", reps("Knee Push-up", 15, 15)),
    sess("2026-10-13", "Foundation", reps("Knee Push-up", 15, 15)),
    sess("2026-10-14", "Foundation", reps("Push-up", 6, 5)),
  ];
  const s = ladderState(pushSlot, "Foundation", steppedDown, typeOf)!;
  assert.deepEqual([s.streak, s.ready], [0, false]);
});

test("the top step never offers more; a slot off its ladder says so", () => {
  const top = { ...pushSlot, exercise: "Ring Push-up" };
  const s = ladderState(top, "Foundation", [sess("2026-10-12", "Foundation", reps("Ring Push-up", 15, 15)), sess("2026-10-13", "Foundation", reps("Ring Push-up", 15, 15))], typeOf)!;
  assert.deepEqual([s.index, s.next, s.ready], [3, null, false]);
  assert.equal(ladderLine(s, 2), "Step 4 of 4 · top of the ladder");
  const off = ladderState({ ...pushSlot, exercise: "Burpee" }, "Foundation", [], typeOf)!;
  assert.equal(off.index, -1);
  assert.equal(ladderLine(off, 2), "Not on its ladder · 4 steps to choose from");
  assert.equal(ladderState({ ...pushSlot, ladder: undefined }, "Foundation", [], typeOf), null);
});

test("holds clear the bar on time held", () => {
  const plank: RoutineExercise = { ...pushSlot, exercise: "Plank", targetReps: null, targetDuration: 45, ladder: ["Plank", "Long-Lever Plank"] };
  const held = (d: number) => [set({ exercise: "Plank", duration: d, done: true }), set({ exercise: "Plank", duration: d, done: true })];
  const s = ladderState(plank, "Foundation", [sess("2026-10-12", "Foundation", held(45)), sess("2026-10-13", "Foundation", held(50))], () => "timed-hold")!;
  assert.equal(s.ready, true);
});

test("moving a step changes only that slot, and only from the step it's still on", () => {
  const fm: Record<string, unknown> = {
    exercises: [
      { exercise: "[[Squat]]", target_sets: 2 },
      { exercise: "[[Knee Push-up]]", target_sets: 2, target_reps: "8-15", ladder: ["[[Wall Push-up]]", "[[Knee Push-up]]", "[[Push-up]]"] },
    ],
  };
  assert.equal(applyRung(fm, 1, "Knee Push-up", "Push-up"), true);
  const slot = (fm.exercises as Record<string, unknown>[])[1];
  assert.deepEqual(slot, { exercise: "[[Push-up]]", target_sets: 2, target_reps: "8-15", ladder: ["[[Wall Push-up]]", "[[Knee Push-up]]", "[[Push-up]]"] });
  // A second tap of the same "Move up" finds the slot already moved, and does nothing.
  assert.equal(applyRung(fm, 1, "Knee Push-up", "Push-up"), false);
  assert.equal(applyRung(fm, 1, "Push-up", "Burpee"), false); // not on the ladder
  assert.equal(applyRung(fm, 0, "Squat", "Push-up"), false); // no ladder at all
  assert.deepEqual((fm.exercises as Record<string, unknown>[])[0], { exercise: "[[Squat]]", target_sets: 2 });
});

test("a ladder survives the routine's round trip through the editor", () => {
  const r = routineFromFrontmatter(
    { tags: ["brewin-routine"], exercises: [{ exercise: "[[Knee Push-up]]", target_sets: 2, target_reps: "8-15", ladder: ["[[Wall Push-up]]", "[[Knee Push-up]]"] }, { exercise: "[[Squat]]" }] },
    "R/Foundation.md",
    "Foundation",
  );
  assert.deepEqual(r.exercises[0].ladder, ["Wall Push-up", "Knee Push-up"]);
  assert.equal("ladder" in r.exercises[1], false);
  assert.deepEqual(routineExerciseToObject(r.exercises[0]).ladder, ["[[Wall Push-up]]", "[[Knee Push-up]]"]);
  assert.equal("ladder" in routineExerciseToObject(r.exercises[1]), false);
});

test("a daily session keeps its kind, and never fills a plan slot", () => {
  const s = sessionFromFrontmatter({ tags: ["brewin-session"], kind: "daily", date: "2026-10-12", routine: "[[Foundation]]", status: "complete", sets: [] }, "S/a.md", "2026-10-12 Foundation");
  assert.equal(s.kind, "daily");
  const fm: Record<string, unknown> = {};
  applySessionToFrontmatter(fm, s);
  assert.equal(fm.kind, "daily");
  assert.equal(sessionCounts(s), false);

  const plan: Plan = {
    path: "P.md", name: "Evening Lift", created: null, modified: null,
    schedule: { monday: "Evening Lift", tuesday: "rest", wednesday: "rest", thursday: "rest", friday: "rest", saturday: "rest", sunday: "rest" },
  };
  // Monday: only the daily workout was done. The plan's evening session is still missed.
  const a = planAdherence(plan, [sess("2026-10-12", "Foundation", reps("Squat", 20))], "2026-10-12", "2026-10-12");
  assert.deepEqual([a.scheduled, a.completed], [1, 0]);
});

test("the week shows done, not done, today, to come and days off", () => {
  const days: Weekday[] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]; // Sunday off
  const sessions = [
    sess("2026-10-12", "Foundation", reps("Squat", 20)),
    sess("2026-10-14", "Foundation", []), // opened, nothing logged: not done
  ];
  const week = dailyWeek(sessions, "2026-10-15", days, 1);
  assert.deepEqual(week.map((d) => d.state), ["done", "missed", "missed", "today", "upcoming", "upcoming", "off"]);
  assert.equal(week[2].sessionPath, "S/2026-10-14 Foundation.md"); // the started one opens again
  assert.equal(week[0].sessionPath, "S/2026-10-12 Foundation.md");
});

test("a streak counts days in a row; today still to do doesn't break it, a day off is skipped", () => {
  const done = (...dates: string[]) => dates.map((d) => sess(d, "Foundation", reps("Squat", 20)));
  const noSunday: Weekday[] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  // Fri, Sat done, Sunday off, Monday (today) not yet: still a streak of 2.
  assert.deepEqual(dailyStreak(done("2026-10-16", "2026-10-17"), "2026-10-19", noSunday), { current: 2, best: 2 });
  // Every day due: Sunday missed, so it ends at Sunday.
  assert.deepEqual(dailyStreak(done("2026-10-16", "2026-10-17"), "2026-10-19", ALL), { current: 0, best: 2 });
  // Done on a day off counts.
  assert.deepEqual(dailyStreak(done("2026-10-16", "2026-10-17", "2026-10-18", "2026-10-19"), "2026-10-19", noSunday).current, 4);
  // The best run is remembered after a break.
  const s = dailyStreak(done("2026-10-01", "2026-10-02", "2026-10-03", "2026-10-05"), "2026-10-05", ALL);
  assert.deepEqual(s, { current: 1, best: 3 });
  assert.deepEqual(dailyStreak([], "2026-10-05", ALL), { current: 0, best: 0 });
});

test("the reviews get the daily workout as days done of days due, apart from the plan's sessions", () => {
  const sessions = [
    sess("2026-10-12", "Foundation", reps("Squat", 20)),
    sess("2026-10-13", "Foundation", reps("Squat", 20)),
    sess("2026-10-13", "Evening Lift", reps("Squat", 5), "workout"),
    sess("2026-10-15", "Foundation", reps("Squat", 20)), // today, done
  ];
  // Mon–Wed due and over, today done: 3 done of 4 due. Friday onwards hasn't happened.
  assert.deepEqual(dailyRange(sessions, "2026-10-12", "2026-10-18", "2026-10-15", ALL, "Foundation"), { routine: "Foundation", done: 3, due: 4 });
  assert.equal(dailyRange([], "2026-10-12", "2026-10-18", "2026-10-15", ALL, null), null);

  const r = fitnessRange({ from: "2026-10-12", to: "2026-10-18", today: "2026-10-15", plan: null, sessions, activities: [], daily: { routine: "Foundation", days: ALL } });
  assert.deepEqual(r.daily, { routine: "Foundation", done: 3, due: 4 });
  assert.deepEqual(r.sessions.map((s) => s.routine), ["Evening Lift"]);
});
