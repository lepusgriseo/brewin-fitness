// The guided cool-down's timeline and its clock. No Obsidian imports, so it is unit-testable.
//
// A cool-down is a list of steps (a stretch, how long it is held, and whether each side is held in
// turn), laid out as segments: a few seconds to get into position, each hold, a short gap to switch
// sides, and a longer one before the next stretch. The clock runs on the wall clock like the rest
// timer, so a phone that sleeps the app for a minute comes back in the right place; and it credits
// each hold with the seconds actually held, so a skipped stretch is not logged as done.

import { CooldownEntry } from "./types";

/** One stretch in a cool-down. `holdSec` is per side for a stretch held on each side. */
export interface CooldownStep {
  exercise: string;
  holdSec: number;
  perSide: boolean;
}

/** Seconds to get into the first stretch, to change sides, and to move on to the next stretch. */
export const READY_SEC = 5;
export const SWITCH_SEC = 5;
export const NEXT_SEC = 10;

export type SegmentKind = "ready" | "hold" | "switch" | "next";
export type Side = "left" | "right" | null;

export interface Segment {
  kind: SegmentKind;
  /** The step this segment belongs to (a lead-in belongs to the stretch it leads into). */
  step: number;
  side: Side;
  seconds: number;
  /** Seconds from the start of the cool-down. */
  start: number;
}

/** How long one step takes, with the lead-in before it. */
export function stepSeconds(step: Pick<CooldownStep, "holdSec" | "perSide">, first: boolean): number {
  const lead = first ? READY_SEC : NEXT_SEC;
  return lead + (step.perSide ? step.holdSec * 2 + SWITCH_SEC : step.holdSec);
}

/** How long a whole cool-down takes. */
export function planSeconds(steps: Pick<CooldownStep, "holdSec" | "perSide">[]): number {
  return steps.reduce((sum, s, i) => sum + stepSeconds(s, i === 0), 0);
}

export function timeline(steps: CooldownStep[]): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  const push = (kind: SegmentKind, step: number, side: Side, seconds: number) => {
    out.push({ kind, step, side, seconds, start: at });
    at += seconds;
  };
  steps.forEach((s, i) => {
    push(i === 0 ? "ready" : "next", i, s.perSide ? "left" : null, i === 0 ? READY_SEC : NEXT_SEC);
    if (s.perSide) {
      push("hold", i, "left", s.holdSec);
      push("switch", i, "right", SWITCH_SEC);
      push("hold", i, "right", s.holdSec);
    } else {
      push("hold", i, null, s.holdSec);
    }
  });
  return out;
}

export interface Position {
  /** The current segment's index; `segments.length` once the cool-down is over. */
  index: number;
  segment: Segment | null;
  /** Whole seconds left in the current segment. */
  remaining: number;
  /** 0 → the segment just began, 1 → it is over. */
  fraction: number;
  done: boolean;
}

/** Into a hold by more than this, Back starts the hold again rather than going to the one before. */
const RESTART_AFTER_SEC = 2;

export class GuidedClock {
  readonly segments: Segment[];
  readonly total: number;
  /** The wall time at which the cool-down would have started had it never paused or jumped. */
  private origin: number | null = null;
  private pausedAt: number | null = null;
  /** Seconds held, per segment (only holds earn any). */
  private credit: number[];
  /** The segment last observed, so time that passes while the app sleeps is credited. */
  private last = 0;

  constructor(readonly steps: CooldownStep[]) {
    this.segments = timeline(steps);
    this.total = this.segments.reduce((sum, s) => sum + s.seconds, 0);
    this.credit = this.segments.map(() => 0);
  }

  get started(): boolean {
    return this.origin != null;
  }

  get paused(): boolean {
    return this.pausedAt != null;
  }

  start(now: number): void {
    this.origin = now;
    this.pausedAt = null;
    this.last = 0;
  }

  pause(now: number): void {
    if (this.origin == null || this.pausedAt != null) return;
    this.observe(now);
    this.pausedAt = now;
  }

  resume(now: number): void {
    if (this.origin == null || this.pausedAt == null) return;
    this.origin += now - this.pausedAt;
    this.pausedAt = null;
  }

  /** Seconds into the cool-down, never past its end. */
  elapsed(now: number): number {
    if (this.origin == null) return 0;
    const at = this.pausedAt ?? now;
    return Math.min(this.total, Math.max(0, (at - this.origin) / 1000));
  }

  private indexAt(elapsed: number): number {
    if (elapsed >= this.total) return this.segments.length;
    let i = 0;
    while (i < this.segments.length - 1 && elapsed >= this.segments[i].start + this.segments[i].seconds) i++;
    return i;
  }

  position(now: number): Position {
    const e = this.elapsed(now);
    const index = this.indexAt(e);
    const segment = this.segments[index] ?? null;
    if (!segment) return { index, segment: null, remaining: 0, fraction: 1, done: true };
    const into = e - segment.start;
    return {
      index,
      segment,
      remaining: Math.max(0, Math.ceil(segment.seconds - into - 1e-9)),
      fraction: Math.min(1, Math.max(0, into / segment.seconds)),
      done: false,
    };
  }

  /**
   * Bring the credit up to date and report whether a new segment has begun since the last look —
   * the moment to chime or speak. Holds passed while the app slept were really held, so they count
   * in full; a hold left by Skip or Back counts only what was held (see `jump`).
   */
  observe(now: number): { index: number; changed: boolean } {
    const e = this.elapsed(now);
    const index = this.indexAt(e);
    for (let i = this.last; i < Math.min(index, this.segments.length); i++) {
      if (this.segments[i].kind === "hold") this.credit[i] = this.segments[i].seconds;
    }
    const seg = this.segments[index];
    if (seg?.kind === "hold") this.credit[index] = Math.max(this.credit[index], Math.min(seg.seconds, e - seg.start));
    const changed = index !== this.last;
    this.last = index;
    return { index, changed };
  }

  /** On to the next segment: a hold ends early (and counts what was held), a lead-in is cut short. */
  skip(now: number): number {
    const { index } = this.observe(now);
    if (index >= this.segments.length) return index;
    const next = this.segments[index + 1];
    return this.jump(next ? next.start : this.total, now);
  }

  /** Back to the start of this hold, or to the hold before it when this one has barely begun. */
  back(now: number): number {
    const { index } = this.observe(now);
    const e = this.elapsed(now);
    const cur = this.segments[Math.min(index, this.segments.length - 1)];
    if (cur && cur.kind === "hold" && e - cur.start > RESTART_AFTER_SEC && index < this.segments.length) return this.jump(cur.start, now);
    for (let i = Math.min(index, this.segments.length) - 1; i >= 0; i--) {
      if (this.segments[i].kind === "hold") return this.jump(this.segments[i].start, now);
    }
    return this.jump(0, now);
  }

  /** End now: whatever is held so far stays held. */
  end(now: number): void {
    this.observe(now);
    this.jump(this.total, now);
  }

  /** Move to `sec` without crediting the segments jumped over. */
  private jump(sec: number, now: number): number {
    if (this.origin == null) this.start(now);
    const at = this.pausedAt ?? now;
    this.origin = at - sec * 1000;
    this.last = this.indexAt(this.elapsed(now));
    return this.last;
  }

  /** Seconds held per step: one number, or left and right; null for a side not held at all. */
  entries(): CooldownEntry[] {
    const out: CooldownEntry[] = [];
    this.steps.forEach((step, i) => {
      const held = (side: Side) => {
        let sec = 0;
        this.segments.forEach((seg, j) => {
          if (seg.kind === "hold" && seg.step === i && seg.side === side) sec = Math.max(sec, this.credit[j]);
        });
        const n = Math.round(sec);
        return n > 0 ? n : null;
      };
      const e: CooldownEntry = step.perSide
        ? { exercise: step.exercise, seconds: null, left: held("left"), right: held("right") }
        : { exercise: step.exercise, seconds: held(null), left: null, right: null };
      if (e.seconds != null || e.left != null || e.right != null) out.push(e);
    });
    return out;
  }
}
