// Ladders: a routine slot that climbs a list of variations, easiest first (Push-up → Diamond →
// Archer). You stay on a step until every target set reaches the top of the rep range (or the hold
// time) two sessions running; then the next step is offered. Nothing moves by itself: the routine
// changes only when you accept. No Obsidian imports, so it is unit-testable.

import { parseWikiLink, sameLink, toWikiLink } from "./links";
import { formatClock, hasResult } from "./logging";
import { MeasurementType, RoutineExercise, Session } from "./types";

/** Sessions in a row that must clear the bar before the next step is offered. */
export const SESSIONS_TO_MOVE_UP = 2;

export interface RepRange {
  low: number;
  high: number;
}

/**
 * "8-15" → 8..15, "12" or "12 per leg" → 12..12. Open efforts ("AMRAP", "max in 2 min") and shapes
 * ("1-10-1") have no range, so a slot written that way never offers to move up.
 */
export function repRange(target: string | null | undefined): RepRange | null {
  if (!target) return null;
  const t = target.trim().toLowerCase();
  if (/\b(max|amrap|min|mins|minute|minutes|sec|secs|second|seconds|hr|hour|hours)\b|\d\s*(s|m)\b/.test(t)) return null;
  if (/\d+\s*[-–—]\s*\d+\s*[-–—]\s*\d+/.test(t)) return null;
  const range = /^(\d+)\s*[-–—]\s*(\d+)/.exec(t);
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    return { low: Math.min(a, b), high: Math.max(a, b) };
  }
  const one = /^(\d+)\b/.exec(t);
  return one ? { low: Number(one[1]), high: Number(one[1]) } : null;
}

export interface StepBar {
  field: "reps" | "duration";
  value: number;
}

/** What a set must reach to count toward moving up: the top of the rep range, or the hold time. */
export function stepBar(slot: RoutineExercise, type: MeasurementType): StepBar | null {
  if (type === "timed-hold") return slot.targetDuration != null && slot.targetDuration > 0 ? { field: "duration", value: slot.targetDuration } : null;
  if (type === "bodyweight-reps" || type === "weighted-reps") {
    const r = repRange(slot.targetReps);
    return r && r.high > 0 ? { field: "reps", value: r.high } : null;
  }
  return null;
}

/** Every target set of `exercise` in this session reached the bar (at least one set when no target). */
export function clearedIn(session: Session, exercise: string, bar: StepBar, targetSets: number | null): boolean {
  const values = session.sets.filter((s) => sameLink(s.exercise, exercise) && hasResult(s)).map((s) => s[bar.field] ?? 0);
  return values.filter((v) => v >= bar.value).length >= Math.max(1, targetSets ?? 1);
}

export interface LadderState {
  rungs: string[];
  /** Where the slot is: 0 = the easiest step. -1 when its exercise isn't on its own ladder. */
  index: number;
  next: string | null;
  bar: StepBar | null;
  /** Sessions in a row on this step, most recent first, that cleared the bar. */
  streak: number;
  ready: boolean;
  /** The best set the last time this step was done, in the bar's field. */
  last: number | null;
  /** How many sets reached the bar the last time this step was done; null when it hasn't been. */
  lastCleared: number | null;
}

/**
 * Where a laddered slot stands, from this routine's sessions only (a push-up in some other workout
 * says nothing about the foundation's). Counting looks at the sessions that logged any step of the
 * ladder, newest first, so after stepping back down, the step below has to be cleared afresh.
 */
export function ladderState(
  slot: RoutineExercise,
  routineName: string,
  sessions: Session[],
  typeOf: (exercise: string) => MeasurementType,
): LadderState | null {
  const rungs = slot.ladder ?? [];
  if (!rungs.length) return null;
  const index = rungs.findIndex((r) => sameLink(r, slot.exercise));
  const next = index >= 0 && index < rungs.length - 1 ? rungs[index + 1] : null;
  const bar = stepBar(slot, typeOf(slot.exercise));
  const onStep = (s: Session) => s.sets.some((x) => hasResult(x) && sameLink(x.exercise, slot.exercise));
  const onLadder = sessions
    .filter((s) => s.kind !== "tally" && sameLink(s.routine, routineName) && s.sets.some((x) => hasResult(x) && rungs.some((r) => sameLink(r, x.exercise))))
    .sort((a, b) => b.date.localeCompare(a.date) || b.path.localeCompare(a.path));

  let streak = 0;
  if (bar && index >= 0) {
    for (const s of onLadder) {
      if (!onStep(s) || !clearedIn(s, slot.exercise, bar, slot.targetSets)) break;
      streak++;
    }
  }
  const lastSession = onLadder.find(onStep) ?? null;
  const field = bar?.field ?? "reps";
  const values = lastSession
    ? lastSession.sets.filter((x) => sameLink(x.exercise, slot.exercise) && hasResult(x)).map((x) => x[field] ?? 0)
    : [];
  return {
    rungs,
    index,
    next,
    bar,
    streak,
    ready: !!next && streak >= SESSIONS_TO_MOVE_UP,
    last: values.length ? Math.max(...values) : null,
    lastCleared: lastSession && bar ? values.filter((v) => v >= bar.value).length : null,
  };
}

/** The bar in words: "15" reps or "0:45" held. */
export function formatBar(bar: StepBar): string {
  return bar.field === "duration" ? formatClock(bar.value) : String(bar.value);
}

/**
 * One line for the session logger and the daily card: where you are, and in plain words what is left
 * before the next step: "Step 2 of 4 · 1 more session of 2 × 15 reps → Push-up". When the last
 * session fell short, it says how close it came ("last time 1 of 2 sets got there").
 */
export function ladderLine(state: LadderState, targetSets: number | null): string {
  const n = state.rungs.length;
  if (state.index < 0) return `Not on its ladder · ${n} steps to choose from`;
  const step = `Step ${state.index + 1} of ${n}`;
  if (!state.next) return `${step} · top of the ladder`;
  if (state.ready) return `${step} · ready for ${state.next}`;
  if (!state.bar) return `${step} · next: ${state.next}`;
  const sets = Math.max(1, targetSets ?? 1);
  const unit = state.bar.field === "duration" ? " held" : state.bar.value === 1 ? " rep" : " reps";
  const goal = `${sets > 1 ? `${sets} × ` : ""}${formatBar(state.bar)}${unit}`;
  const left = Math.max(1, SESSIONS_TO_MOVE_UP - state.streak);
  const more = state.streak > 0 ? `${left} more session${left === 1 ? "" : "s"}` : `${left} session${left === 1 ? "" : "s"} in a row`;
  const short = state.streak === 0 && state.lastCleared !== null ? ` · last time ${state.lastCleared} of ${sets} set${sets === 1 ? "" : "s"} got there` : "";
  return `${step} · ${more} of ${goal} → ${state.next}${short}`;
}

/**
 * Moves slot `index` of a routine's raw frontmatter from step `from` to step `to`. It does nothing
 * unless the slot is still on `from` and `to` is on its ladder: a second tap, or an edit made
 * elsewhere in the meantime, can't skip a step. Every other key on the entry is left as it was.
 */
export function applyRung(fm: Record<string, unknown>, index: number, from: string, to: string): boolean {
  const list = fm.exercises;
  if (!Array.isArray(list)) return false;
  const entry: unknown = list[index];
  if (!entry || typeof entry !== "object") return false;
  const e = entry as Record<string, unknown>;
  if (!sameLink(parseWikiLink(e.exercise), from)) return false;
  const rungs = Array.isArray(e.ladder) ? e.ladder.map(parseWikiLink) : [];
  if (!rungs.some((r) => sameLink(r, to))) return false;
  e.exercise = toWikiLink(rungs.find((r) => sameLink(r, to))!);
  return true;
}
