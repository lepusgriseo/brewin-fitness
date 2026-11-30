// Which stretches a cool-down holds, chosen from the muscles the session worked. No Obsidian imports.
//
// Muscle names in exercise notes are free text ("Lats", "Rear delts", "Hip flexors"), so each is
// read as one or more families first. A session's muscles are weighted (2 for an exercise's primary
// muscle, 1 for each secondary one); stretches are then taken greedily, best first, each one taking
// most of the weight off the families it covers so the next pick reaches somewhere else, until the
// time runs out.

import { isStretch } from "./exercise";
import { isPerformed } from "./logging";
import { sameLink } from "./links";
import { hasCooldown } from "./session";
import { CooldownStep, stepSeconds } from "./guided";
import { Exercise, Session } from "./types";

/** Muscle names that belong to a family under another name. Anything else is its own family. */
const FAMILIES: Record<string, string[]> = {
  lats: ["back"],
  "upper back": ["back"],
  "mid back": ["back"],
  "middle back": ["back"],
  "lower back": ["back"],
  rhomboids: ["back"],
  "erector spinae": ["back"],
  traps: ["traps", "back"],
  trapezius: ["traps", "back"],
  "upper traps": ["traps", "back"],
  "lower traps": ["traps", "back"],
  neck: ["traps"],
  delts: ["shoulders"],
  deltoids: ["shoulders"],
  "front delts": ["shoulders"],
  "side delts": ["shoulders"],
  "rear delts": ["shoulders"],
  "rotator cuff": ["shoulders"],
  pecs: ["chest"],
  obliques: ["abs"],
  core: ["abs"],
  quadriceps: ["quads"],
  hamstring: ["hamstrings"],
  glute: ["glutes"],
  calf: ["calves"],
  bicep: ["biceps"],
  tricep: ["triceps"],
  forearm: ["forearms"],
  "hip flexor": ["hip flexors"],
  adductor: ["adductors"],
  groin: ["adductors"],
  "inner thigh": ["adductors"],
  legs: ["quads", "hamstrings", "glutes", "calves"],
  "full body": [],
  cardio: [],
};

export function muscleFamilies(name: string): string[] {
  const key = name.trim().toLowerCase();
  if (!key) return [];
  return FAMILIES[key] ?? [key];
}

/**
 * How much of each muscle family a session worked: 2 for an exercise's primary muscle, 1 for each
 * other family it names. A family counts once per exercise, so a deadlift that lists lats, traps,
 * upper and lower back adds 1 to the back, not 4.
 */
export function musclesWorked(session: Pick<Session, "sets">, exerciseByName: (name: string) => Exercise | null): Map<string, number> {
  const worked = new Map<string, number>();
  const add = (ex: Exercise) => {
    const mine = new Map<string, number>();
    for (const f of muscleFamilies(ex.muscleGroup)) mine.set(f, 2);
    for (const m of ex.secondaryMuscles) for (const f of muscleFamilies(m)) mine.set(f, Math.max(mine.get(f) ?? 0, 1));
    for (const [f, w] of mine) worked.set(f, (worked.get(f) ?? 0) + w);
  };
  const seen: string[] = [];
  for (const set of session.sets) {
    if (seen.some((n) => sameLink(n, set.exercise))) continue;
    const ex = exerciseByName(set.exercise);
    if (!ex || isStretch(ex)) continue;
    const sets = session.sets.filter((s) => sameLink(s.exercise, set.exercise));
    if (!sets.some((s) => s.done || isPerformed(s, ex.measurementType))) continue;
    seen.push(set.exercise);
    add(ex);
  }
  return worked;
}

/** The families a session worked most, for the card's "for quads, hamstrings, glutes". */
export function focusOf(worked: Map<string, number>, n = 3): string[] {
  return [...worked]
    .filter(([, w]) => w > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
    .map(([f]) => f);
}

export function stepFor(ex: Exercise, defaultHoldSec: number): CooldownStep {
  return { exercise: ex.name, holdSec: ex.holdSec ?? defaultHoldSec, perSide: ex.perSide };
}

/** What is left of a family's weight once a stretch has covered it as its main or a lesser muscle. */
const AFTER_PRIMARY = 0.3;
const AFTER_SECONDARY = 0.6;

/**
 * The stretches for a cool-down of about `minutes`, best first. With nothing to go on (a run, or
 * exercises with no muscles filled in) every family counts the same, which gives a general one.
 * Always at least one stretch when there are any, however short the time.
 */
export function pickCooldown(
  worked: Map<string, number>,
  catalog: Exercise[],
  opts: { minutes: number; holdSec: number }
): CooldownStep[] {
  const stretches = catalog.filter(isStretch).sort((a, b) => a.name.localeCompare(b.name));
  if (!stretches.length) return [];
  const primary = (ex: Exercise) => new Set(muscleFamilies(ex.muscleGroup));
  const secondary = (ex: Exercise) => {
    const p = primary(ex);
    return new Set(ex.secondaryMuscles.flatMap(muscleFamilies).filter((f) => !p.has(f)));
  };

  const weight = new Map(worked);
  if (![...weight.values()].some((w) => w > 0)) {
    for (const ex of stretches) for (const f of [...primary(ex), ...secondary(ex)]) weight.set(f, 1);
  }
  const score = (ex: Exercise) => {
    let s = 0;
    for (const f of primary(ex)) s += 2 * (weight.get(f) ?? 0);
    for (const f of secondary(ex)) s += weight.get(f) ?? 0;
    return s;
  };

  const budget = Math.max(1, opts.minutes) * 60;
  const out: CooldownStep[] = [];
  let used = 0;
  const left = [...stretches];
  while (left.length) {
    const ranked = left.map((ex) => ({ ex, s: score(ex) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.ex.name.localeCompare(b.ex.name));
    const pick = ranked.find(({ ex }) => !out.length || used + stepSeconds(stepFor(ex, opts.holdSec), false) <= budget);
    if (!pick) break;
    const step = stepFor(pick.ex, opts.holdSec);
    used += stepSeconds(step, out.length === 0);
    out.push(step);
    left.splice(left.indexOf(pick.ex), 1);
    for (const f of primary(pick.ex)) weight.set(f, (weight.get(f) ?? 0) * AFTER_PRIMARY);
    for (const f of secondary(pick.ex)) weight.set(f, (weight.get(f) ?? 0) * AFTER_SECONDARY);
  }
  return out;
}

/** Finished workouts (and daily workouts) in a range, and how many a cool-down followed. */
export function cooldownCount(sessions: Session[], from: string, to: string): { done: number; of: number } {
  const finished = sessions.filter((s) => s.kind !== "tally" && s.status === "complete" && s.date >= from && s.date <= to);
  return { done: finished.filter(hasCooldown).length, of: finished.length };
}

/** "45 s each side", "1:00". */
export function describeStep(step: Pick<CooldownStep, "holdSec" | "perSide">): string {
  const t = step.holdSec >= 60 ? `${Math.floor(step.holdSec / 60)}:${String(step.holdSec % 60).padStart(2, "0")}` : `${step.holdSec} s`;
  return step.perSide ? `${t} each side` : t;
}
