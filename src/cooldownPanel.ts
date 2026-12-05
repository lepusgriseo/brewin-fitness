// The cool-down on screen: the card that offers one when a workout is finished, and the guided
// player that runs it. The timing lives in guided.ts and the choice of stretches in cooldown.ts;
// this only draws, plays the cues and reports what was held.

import { setIcon } from "obsidian";
import { describeStep } from "./cooldown";
import { CooldownStep, GuidedClock, planSeconds, Segment } from "./guided";
import { formatClock } from "./logging";
import { Feedback, Voice } from "./restTimer";
import { CooldownEntry } from "./types";

/** "quads, hamstrings and glutes". */
export function listWords(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** "~5 min". */
export function roughMinutes(steps: CooldownStep[]): string {
  return `~${Math.max(1, Math.round(planSeconds(steps) / 60))} min`;
}

/**
 * The offer at the top of a finished session: the stretches it would hold (each can be left out),
 * Start, and Not today.
 */
export function renderCooldownOffer(
  parent: HTMLElement,
  o: { steps: CooldownStep[]; focus: string[]; onRemove: (index: number) => void; onStart: () => void; onDismiss: () => void }
): void {
  const card = parent.createDiv({ cls: "brewin-fitness-today brewin-fitness-cooldown" });
  const head = card.createDiv({ cls: "brewin-fitness-today-head" });
  const title = head.createDiv({ cls: "brewin-fitness-cooldown-title" });
  setIcon(title.createSpan({ cls: "brewin-fitness-cooldown-icon" }), "wind");
  title.createSpan({ text: "Cool down" });
  head.createSpan({ cls: "brewin-fitness-today-flag", text: `${roughMinutes(o.steps)} · ${o.steps.length} ${o.steps.length === 1 ? "stretch" : "stretches"}` });
  if (o.focus.length) card.createDiv({ cls: "brewin-fitness-today-flag", text: `For the ${listWords(o.focus)} you just worked.` });

  const list = card.createDiv({ cls: "brewin-fitness-cooldown-list" });
  o.steps.forEach((step, i) => {
    const row = list.createDiv({ cls: "brewin-fitness-cooldown-row" });
    const info = row.createDiv({ cls: "brewin-fitness-today-info" });
    info.createDiv({ cls: "brewin-fitness-cooldown-name", text: step.exercise });
    info.createDiv({ cls: "brewin-fitness-today-flag", text: describeStep(step) });
    if (o.steps.length > 1) {
      const drop = row.createEl("button", { cls: "clickable-icon brewin-fitness-cooldown-drop" });
      setIcon(drop, "x");
      drop.setAttr("aria-label", `Leave out ${step.exercise}`);
      drop.addEventListener("click", () => o.onRemove(i));
    }
  });

  const btns = card.createDiv({ cls: "brewin-fitness-cooldown-btns" });
  btns.createEl("button", { text: "Not today" }).addEventListener("click", () => o.onDismiss());
  const start = btns.createEl("button", { cls: "mod-cta" });
  setIcon(start.createSpan(), "play");
  start.createSpan({ text: "Start" });
  start.addEventListener("click", () => o.onStart());
}

/** What the player needs from the view that hosts it. */
export interface PlayerHost {
  feedback: Feedback;
  voice: Voice;
  sound(): boolean;
  vibrate(): boolean;
  speak(): boolean;
  /** Draw the stretch's picture, if it has one, into `el`. */
  showMedia?(el: HTMLElement, exercise: string): void;
  /** Something more was held: save it, so closing the app keeps it. */
  onProgress(entries: CooldownEntry[]): void;
  /** The cool-down is over, run to the end or ended early. */
  onFinish(entries: CooldownEntry[]): void;
}

/**
 * Runs a cool-down hands-free: a big countdown for each hold, a tone when a hold begins, a chime
 * and a spoken cue when it is time to change sides or move on, and Back / Pause / Skip / End within
 * reach of a thumb. Ticked by the view four times a second.
 */
export class CooldownPlayer {
  private clock: GuidedClock;
  private finished = false;
  private timeEl: HTMLElement | null = null;
  private fillEl: HTMLElement | null = null;
  private root: HTMLElement | null = null;

  constructor(readonly steps: CooldownStep[], private host: PlayerHost) {
    this.clock = new GuidedClock(steps);
  }

  get running(): boolean {
    return this.clock.started && !this.finished;
  }

  /** Called from the Start tap: audio and speech are unlocked here, inside the gesture. */
  start(now: number): void {
    this.host.feedback.prime();
    this.clock.start(now);
    this.cue(0);
  }

  tick(now: number): void {
    if (this.finished) return;
    const { index, changed } = this.clock.observe(now);
    if (index >= this.clock.segments.length) {
      this.finish(true);
      return;
    }
    if (changed) {
      this.cue(index);
      this.host.onProgress(this.clock.entries());
      this.paint(now, true);
    } else {
      this.paint(now, false);
    }
  }

  /** End early, keeping what was held (the view closing, say). */
  stop(now: number): void {
    if (this.finished || !this.clock.started) return;
    this.clock.end(now);
    this.finish(false);
  }

  draw(root: HTMLElement): void {
    this.root = root;
    this.paint(Date.now(), true);
  }

  private finish(ranToEnd: boolean): void {
    if (this.finished) return;
    this.finished = true;
    this.host.voice.stop();
    if (ranToEnd) {
      if (this.host.sound()) this.host.feedback.chime();
      if (this.host.vibrate()) this.host.feedback.vibrate([250, 120, 250]);
      this.say("Cool-down done.");
    }
    this.host.onFinish(this.clock.entries());
  }

  private say(text: string): void {
    if (this.host.speak()) this.host.voice.say(text);
  }

  private sideWords(seg: Segment): string {
    return seg.side === "left" ? "left side" : seg.side === "right" ? "right side" : "";
  }

  /** The sound and words for the moment a segment begins. */
  private cue(index: number): void {
    const seg = this.clock.segments[index];
    if (!seg) return;
    const name = this.steps[seg.step].exercise;
    const side = this.sideWords(seg);
    switch (seg.kind) {
      case "ready":
        this.say(side ? `${name}. Start on the ${side}.` : `${name}.`);
        break;
      case "hold":
        if (this.host.sound()) this.host.feedback.beep();
        if (this.host.vibrate()) this.host.feedback.vibrate(200);
        break;
      case "switch":
        if (this.host.sound()) this.host.feedback.chime();
        if (this.host.vibrate()) this.host.feedback.vibrate([150, 80, 150]);
        this.say("Switch sides.");
        break;
      case "next":
        if (this.host.sound()) this.host.feedback.chime();
        if (this.host.vibrate()) this.host.feedback.vibrate([150, 80, 150]);
        this.say(side ? `Next: ${name}. Start on the ${side}.` : `Next: ${name}.`);
        break;
    }
  }

  private headline(seg: Segment): string {
    if (this.clock.paused) return "Paused";
    switch (seg.kind) {
      case "ready":
        return seg.side ? "Get into position · left side" : "Get into position";
      case "hold":
        return seg.side === "left" ? "Hold · left side" : seg.side === "right" ? "Hold · right side" : "Hold";
      case "switch":
        return "Switch to the right side";
      case "next":
        return seg.side ? "Next up · left side first" : "Next up";
    }
  }

  /** Every second only the clock and the fill change; the rest is drawn when a segment begins. */
  private paint(now: number, full: boolean): void {
    const pos = this.clock.position(now);
    if (!full && this.timeEl && pos.segment) {
      this.timeEl.setText(formatClock(pos.remaining));
      if (this.fillEl) this.fillEl.style.width = `${Math.round(pos.fraction * 100)}%`;
      return;
    }
    const root = this.root;
    if (!root || !pos.segment) return;
    root.empty();
    // A full-height column while it runs, so the controls sit at the bottom where the thumb is.
    root.addClass("brewin-fitness-session", "is-cooling");
    const seg = pos.segment;
    const step = this.steps[seg.step];

    const player = root.createDiv({ cls: "brewin-fitness-player" + (seg.kind === "hold" ? " is-holding" : "") + (this.clock.paused ? " is-paused" : "") });
    player.createDiv({ cls: "brewin-fitness-player-count", text: `Cool-down · ${seg.step + 1} of ${this.steps.length}` });
    player.createDiv({ cls: "brewin-fitness-player-name", text: step.exercise });
    this.host.showMedia?.(player.createDiv({ cls: "brewin-fitness-player-media" }), step.exercise);
    player.createDiv({ cls: "brewin-fitness-player-what", text: this.headline(seg) });
    this.timeEl = player.createDiv({ cls: "brewin-fitness-player-time", text: formatClock(pos.remaining) });
    this.timeEl.setAttr("role", "timer");
    const track = player.createDiv({ cls: "brewin-fitness-player-track" });
    this.fillEl = track.createDiv({ cls: "brewin-fitness-player-fill" });
    this.fillEl.style.width = `${Math.round(pos.fraction * 100)}%`;
    const then = this.steps[seg.step + 1];
    if (then) player.createDiv({ cls: "brewin-fitness-player-then", text: `Then: ${then.exercise} · ${describeStep(then)}` });

    const bar = root.createDiv({ cls: "brewin-fitness-bar brewin-fitness-player-bar" });
    const button = (icon: string, label: string, run: () => void, cls = "") => {
      const b = bar.createEl("button", { cls });
      setIcon(b.createSpan(), icon);
      b.createSpan({ text: label });
      b.setAttr("aria-label", label);
      b.addEventListener("click", run);
      return b;
    };
    button("skip-back", "Back", () => this.jump((t) => this.clock.back(t)));
    const paused = this.clock.paused;
    button(paused ? "play" : "pause", paused ? "Resume" : "Pause", () => {
      const t = Date.now();
      if (this.clock.paused) {
        this.host.feedback.prime();
        this.clock.resume(t);
      } else {
        this.clock.pause(t);
        this.host.voice.stop();
      }
      this.paint(t, true);
    }, "mod-cta").setAttr("aria-pressed", String(paused));
    button("skip-forward", "Skip", () => this.jump((t) => this.clock.skip(t)));
    button("square", "End", () => this.stop(Date.now()));
  }

  private jump(move: (now: number) => number): void {
    const t = Date.now();
    const index = move(t);
    this.host.onProgress(this.clock.entries());
    if (index >= this.clock.segments.length) {
      this.finish(false);
      return;
    }
    if (!this.clock.paused) this.cue(index);
    this.paint(t, true);
  }
}
