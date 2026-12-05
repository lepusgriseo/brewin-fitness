import { ladderLine, LadderState, ladderState } from "./ladder";
import { parsePlates, plateText } from "./plates";
import { renderMedia } from "./mediaView";
import { stepTo, swipeDirection } from "./swipe";
import { ItemView, Menu, Notice, setIcon, TAbstractFile, ViewStateResult, WorkspaceLeaf } from "obsidian";
import type BrewinFitnessPlugin from "./main";
import { blankSet } from "./session";
import { formatSet } from "./setMetrics";
import { beatenToday, Benchmark, BeatField, benchmarkFor, bestOf, delta, formatBeat, isNewBest, previousSet, value, verdict } from "./comparison";
import {
  exerciseProgress,
  fillForDone,
  formatClock,
  isClockField,
  isPerformed,
  NumField,
  parseClock,
  parseNum,
  primaryFields,
  requiredField,
  secondaryFields,
  showSecondaryByDefault,
  stepperField,
  stepValue,
  suggestion,
} from "./logging";
import { Feedback, RestClock, ScreenAwake, Voice } from "./restTimer";
import { CooldownPlayer, listWords, renderCooldownOffer } from "./cooldownPanel";
import { CooldownStep } from "./guided";
import { hasCooldown } from "./session";
import { todayISO } from "./dates";
import { ExercisePicker } from "./exercisePicker";
import { sameLink } from "./links";
import { parseISO } from "./dates";
import { LoggedSet, MeasurementType, RoutineExercise, Session, SessionVitals } from "./types";
import { runAsync } from "./runAsync";

export const FITNESS_SESSION_VIEW_TYPE = "brewin-fitness-session";

const UNIT: Record<NumField, string> = { reps: "reps", weight: "kg", rpe: "RPE", duration: "", distance: "km", time: "", ascent: "m↑", hr: "bpm" };
const LABEL: Record<NumField, string> = {
  reps: "Reps",
  weight: "Load",
  rpe: "RPE",
  duration: "Hold",
  distance: "Distance",
  time: "Time",
  ascent: "Ascent",
  hr: "Heart rate",
};

/** Everything one exercise card needs, computed once per draw. */
interface ExCtx {
  name: string;
  type: MeasurementType;
  indices: number[];
  target: RoutineExercise | null;
  bench: Benchmark;
  prevSets: LoggedSet[];
  equipment: string;
  /** The exercise's pictures and links (its `media`), and its note, for resolving them. */
  media: string[];
  exercisePath: string;
  /** A benchmark exercise — never loaded, so it gets no "Add load". */
  isTest: boolean;
  /** Where this slot stands on its ladder of variations, when it has one. */
  ladder: LadderState | null;
  /** The best ever before today in any routine (bench's best is this routine's), for the new-PB badge. */
  allTimeBest: number | null;
}

/**
 * Logs one session.
 *
 * The view owns the session in memory while it is open: every tap edits that copy, redraws from
 * it, and saves it in the background. It used to re-read the note from Obsidian's metadata cache
 * after every tap, but the cache updates a beat after the write lands, so a tick or a newly added
 * set could vanish on screen — and the next edit would then save that stale copy over the real one.
 * The note is re-read only when it changes from outside (the editor, or sync) and nothing here is
 * waiting to be saved.
 */
export class SessionView extends ItemView {
  private path = "";
  private session: Session | null = null;
  private saveTimer: number | null = null;
  private dirty = false;
  /** Fingerprint of what was last written, to tell our own write arriving in the cache from someone else's. */
  private lastWritten = "";
  /** Explicit expand/collapse choices; anything not in here follows "collapse when finished". */
  private openState = new Map<string, boolean>();
  /** Exercises whose secondary boxes (added load, RPE, HR…) the user asked to see. */
  private moreShown = new Set<string>();
  private history: Session[] = [];

  private rest = new RestClock();
  private restLabel = "";
  private feedback = new Feedback();
  private awake = new ScreenAwake();
  private goUntil = 0;

  // The cool-down: what it would hold (chosen once, then edited), whether it was turned down, and
  // the player while one runs.
  private voice = new Voice();
  private offerSteps: CooldownStep[] | null = null;
  private offerFocus: string[] = [];
  private offerDismissed = false;
  /** Asked for from the dashboard or the command: shown even with the offer turned off in settings. */
  private offerAsked = false;
  private player: CooldownPlayer | null = null;

  // Live-updated elements, so typing never has to rebuild the view (which would close the keyboard).
  private deltaEls = new Map<number, HTMLElement>();
  private chipEls = new Map<string, HTMLElement>();
  private pbEls = new Map<string, HTMLElement>();
  /** Set index → its "Each side: …" line, for barbell exercises. */
  private plateEls = new Map<number, HTMLElement>();
  /** Exercises whose pictures are unfolded. */
  private mediaShown = new Set<string>();
  private ctxByName = new Map<string, ExCtx>();
  private progressEl: HTMLElement | null = null;
  private barEl: HTMLElement | null = null;
  private barTimeEl: HTMLElement | null = null;
  private barFillEl: HTMLElement | null = null;

  constructor(leaf: WorkspaceLeaf, private plugin: BrewinFitnessPlugin) {
    super(leaf);
  }

  getViewType(): string {
    return FITNESS_SESSION_VIEW_TYPE;
  }
  getDisplayText(): string {
    return this.session ? this.session.routine ?? "Session" : "Session";
  }
  getIcon(): string {
    return "dumbbell";
  }

  getState(): Record<string, unknown> {
    return { path: this.path };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const s = state as { path?: string };
    if (s?.path && s.path !== this.path) {
      this.flush();
      this.stopPlayer();
      this.path = s.path;
      this.openState.clear();
      this.moreShown.clear();
      this.resetOffer();
      this.loadSession();
    }
    await super.setState(state, result);
  }

  async onOpen(): Promise<void> {
    this.registerEvent(this.app.metadataCache.on("changed", (file) => this.onExternalChange(file)));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => this.onRename(file, oldPath)));
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.syncAwake()));
    this.registerDomEvent(activeDocument, "visibilitychange", () => {
      if (activeDocument.visibilityState !== "visible") return;
      void this.awake.onVisible();
      this.paintBar();
    });
    this.registerInterval(window.setInterval(() => this.onTick(), 250));
    this.watchSwipes();
    this.loadSession();
  }

  /**
   * Swipe left for the next exercise, right for the previous: the one you're on folds, the next opens
   * at the top. Not from a box, a button, the bar or the cool-down player, which have their own
   * gestures; and not a vertical scroll that drifts sideways (swipeDirection).
   */
  private watchSwipes(): void {
    let start: { x: number; y: number; t: number } | null = null;
    const el = this.contentEl;
    this.registerDomEvent(el, "touchstart", (e: TouchEvent) => {
      const t = e.target as HTMLElement | null;
      start =
        e.touches.length === 1 && !this.player && !t?.closest("input, textarea, select, button, a, .brewin-fitness-bar, .brewin-fitness-player")
          ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() }
          : null;
    }, { passive: true });
    this.registerDomEvent(el, "touchend", (e: TouchEvent) => {
      if (!start || !e.changedTouches.length) return;
      const p = e.changedTouches[0];
      const dir = swipeDirection(p.clientX - start.x, p.clientY - start.y, Date.now() - start.t);
      start = null;
      if (dir) this.swipeTo(dir);
    }, { passive: true });
  }

  /**
   * The exercise being worked on: the first open card still in view (a short session can't scroll a
   * folded card out of the way), else the card nearest the top.
   */
  private currentExercise(): string | null {
    const top = this.contentEl.getBoundingClientRect().top;
    const cards = Array.from(this.contentEl.querySelectorAll<HTMLElement>(".brewin-fitness-ex[data-exercise]")).filter(
      (card) => card.getBoundingClientRect().bottom > top + 40
    );
    const open = cards.find((card) => !card.hasClass("is-collapsed"));
    if (open) return open.dataset.exercise ?? null;
    let best: string | null = null;
    let bestDist = Infinity;
    for (const card of cards) {
      const d = Math.abs(card.getBoundingClientRect().top - top);
      if (d < bestDist) {
        bestDist = d;
        best = card.dataset.exercise ?? null;
      }
    }
    return best;
  }

  swipeTo(dir: -1 | 1): void {
    const names = [...this.ctxByName.keys()];
    const current = this.currentExercise();
    const next = stepTo(names, current, dir);
    if (!next) return;
    if (current) this.openState.set(current, false);
    this.openState.set(next, true);
    this.draw();
    this.scrollTo(next);
  }

  async onClose(): Promise<void> {
    this.stopPlayer();
    this.flush();
    await this.awake.want(false);
    this.voice.stop();
    this.feedback.dispose();
  }

  // ── loading and saving ─────────────────────────────────────────────────────

  private loadSession(): void {
    this.session = this.path ? this.plugin.sessions.getByPath(this.path) : null;
    this.lastWritten = this.session ? fingerprint(this.session) : "";
    this.dirty = false;
    this.draw();
    this.syncAwake();
  }

  private onExternalChange(file: TAbstractFile): void {
    if (file.path !== this.path || this.dirty || this.saveTimer != null) return;
    const fresh = this.plugin.sessions.getByPath(this.path);
    if (!fresh) return;
    const fp = fingerprint(fresh);
    if (fp === this.lastWritten) return; // our own write, arriving in the cache
    this.session = fresh;
    this.lastWritten = fp;
    this.draw();
  }

  private onRename(file: TAbstractFile, oldPath: string): void {
    if (oldPath !== this.path) return;
    this.path = file.path;
    if (this.session) this.session.path = file.path;
  }

  private scheduleSave(): void {
    this.dirty = true;
    if (this.saveTimer != null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.flush(), 500);
  }

  private flush(): void {
    if (this.saveTimer != null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.session || !this.dirty) return;
    this.dirty = false;
    // Save a copy, so an edit made while the write is in flight cannot change what is written.
    const snapshot = JSON.parse(JSON.stringify(this.session)) as Session;
    this.lastWritten = fingerprint(snapshot);
    void this.plugin.sessions.persist(snapshot);
  }

  // ── drawing ────────────────────────────────────────────────────────────────

  draw(): void {
    const root = this.contentEl;
    const scroll = root.scrollTop;
    root.empty();
    root.addClass("brewin-fitness-session");
    root.removeClass("is-cooling");
    this.deltaEls.clear();
    this.chipEls.clear();
    this.pbEls.clear();
    this.plateEls.clear();
    this.ctxByName.clear();
    this.progressEl = null;
    this.barEl = null;

    const session = this.session;
    if (!session) {
      root.createDiv({ cls: "brewin-fitness-empty", text: "Session not found. Open one from the dashboard." });
      return;
    }
    if (this.player) {
      this.player.draw(root);
      return;
    }
    this.history = this.plugin.sessions.getSessions();
    const routine = session.routine ? this.plugin.routines.getByName(session.routine) : null;
    // The copy in memory is newer than the cache's: a step cleared a moment ago counts already.
    const withToday = [...this.history.filter((s) => s.path !== session.path), session];

    this.drawHeader(root, session);
    this.drawCooldown(root, session);

    const groups = groupByExercise(session.sets);
    if (!groups.length) {
      root.createDiv({ cls: "brewin-fitness-hint", text: "No exercises yet — add one below." });
    }
    for (const [name, indices] of groups) {
      const type = this.measurementOf(name);
      const target = routine?.exercises.find((e) => sameLink(e.exercise, name)) ?? null;
      const today = indices.map((i) => session.sets[i]);
      const refDistance =
        type === "cardio-distance" ? today.find((x) => (x.distance ?? 0) > 0)?.distance ?? target?.targetDistance ?? null : null;
      // Compared within this routine only: last time's smoke session, not the last push-ups anywhere.
      const bench = benchmarkFor(this.history, name, type, target?.targetDistance != null, session.date, refDistance, session.routine);
      const ctx: ExCtx = {
        name,
        type,
        indices,
        target,
        bench,
        prevSets: bench.lastSets,
        equipment: this.plugin.exercises.getByName(name)?.equipment ?? "",
        media: this.plugin.exercises.getByName(name)?.media ?? [],
        exercisePath: this.plugin.exercises.getByName(name)?.path ?? "",
        isTest: (this.plugin.exercises.getByName(name)?.exerciseType ?? "").toLowerCase() === "test",
        ladder: target && session.routine ? ladderState(target, session.routine, withToday, (n) => this.measurementOf(n)) : null,
        allTimeBest: session.routine ? benchmarkFor(this.history, name, type, target?.targetDistance != null, session.date, refDistance).best : bench.best,
      };
      this.ctxByName.set(name, ctx);
      this.drawExercise(root, ctx);
    }

    const add = root.createEl("button", { cls: "brewin-fitness-add-exercise" });
    setIcon(add.createSpan(), "plus");
    add.createSpan({ text: "Add exercise" });
    add.addEventListener("click", () => this.addExercise());

    this.drawVitals(root, session.vitals);

    const foot = root.createDiv({ cls: "brewin-fitness-session-foot" });
    foot.createEl("a", { text: "Open the note", href: "#" }).addEventListener("click", (e) => {
      e.preventDefault();
      this.flush();
      this.plugin.openFile(session.path);
    });

    this.barEl = root.createDiv({ cls: "brewin-fitness-bar" });
    this.paintBar();
    root.scrollTop = scroll;
  }

  private drawHeader(root: HTMLElement, s: Session): void {
    const head = root.createDiv({ cls: "brewin-fitness-session-head" });
    head.createDiv({ cls: "brewin-fitness-session-title", text: s.routine ?? "Ad-hoc session" });
    const sub = head.createDiv({ cls: "brewin-fitness-session-sub" });
    sub.createSpan({ text: [friendlyDate(s.date), s.plan].filter(Boolean).join(" · ") });
    if (s.status === "complete") sub.createSpan({ cls: "brewin-fitness-badge done", text: "finished" });
    this.progressEl = head.createDiv({ cls: "brewin-fitness-session-progress" });
    this.paintProgress();
  }

  // ── cool-down ──────────────────────────────────────────────────────────────

  private resetOffer(): void {
    this.offerSteps = null;
    this.offerFocus = [];
    this.offerDismissed = false;
    this.offerAsked = false;
  }

  /** Offer the cool-down now, whatever the setting says: the dashboard's button and the command. */
  offerCooldown(): void {
    this.offerAsked = true;
    this.offerDismissed = false;
    this.draw();
    this.contentEl.scrollTop = 0;
  }

  /**
   * Above the exercises of a finished session: the offer, or what was held. Only today's session is
   * offered one, so opening last week's does not ask; one already done is never offered again.
   */
  private drawCooldown(root: HTMLElement, s: Session): void {
    if (hasCooldown(s)) {
      const entries = s.cooldown ?? [];
      const held = entries.reduce((sum, e) => sum + (e.seconds ?? 0) + (e.left ?? 0) + (e.right ?? 0), 0);
      const line = root.createDiv({ cls: "brewin-fitness-cooldown-done" });
      setIcon(line.createSpan({ cls: "brewin-fitness-cooldown-icon" }), "wind");
      line.createSpan({ text: `Cooled down · ${entries.length} ${entries.length === 1 ? "stretch" : "stretches"} · ${formatClock(held)} held` });
      return;
    }
    if (s.status !== "complete" || s.kind === "tally" || !this.plugin.settings.cooldownOn) return;
    if (!this.offerAsked && (s.date !== todayISO() || !this.plugin.settings.cooldownOffer)) return;
    if (this.offerSteps == null) {
      const pick = this.plugin.cooldownFor(s);
      this.offerSteps = pick.steps;
      this.offerFocus = pick.focus;
    }
    const steps = this.offerSteps;
    if (!steps.length) {
      if (this.offerAsked) root.createDiv({ cls: "brewin-fitness-hint", text: "No stretches yet. Give an exercise the type Stretch in the library and it can go into a cool-down." });
      return;
    }
    if (this.offerDismissed) {
      const line = root.createDiv({ cls: "brewin-fitness-cooldown-done is-skipped" });
      setIcon(line.createSpan({ cls: "brewin-fitness-cooldown-icon" }), "wind");
      line.createSpan({ text: `No cool-down · ${listWords(this.offerFocus)}` });
      const again = line.createEl("button", { cls: "brewin-fitness-ex-btn is-quiet", text: "Cool down" });
      again.addEventListener("click", () => {
        this.offerDismissed = false;
        this.draw();
      });
      return;
    }
    renderCooldownOffer(root, {
      steps,
      focus: this.offerFocus,
      onRemove: (i) => {
        this.offerSteps = steps.filter((_, j) => j !== i);
        this.draw();
      },
      onDismiss: () => {
        this.offerDismissed = true;
        this.draw();
      },
      onStart: () => this.startCooldown(steps),
    });
  }

  private startCooldown(steps: CooldownStep[]): void {
    const settings = this.plugin.settings;
    this.rest.stop();
    this.player = new CooldownPlayer(steps, {
      feedback: this.feedback,
      voice: this.voice,
      sound: () => settings.restSound,
      vibrate: () => settings.restVibrate,
      speak: () => settings.cooldownVoice,
      showMedia: (el, exercise) => {
        const ex = this.plugin.exercises.getByName(exercise);
        if (ex?.media.length) renderMedia(this.app, el, ex.media, ex.path);
      },
      onProgress: (entries) => {
        if (!this.session || !entries.length) return;
        this.session.cooldown = entries;
        this.scheduleSave();
      },
      onFinish: (entries) => {
        this.player = null;
        if (this.session && entries.length) {
          this.session.cooldown = entries;
          this.dirty = true;
          this.flush();
        }
        this.offerDismissed = !entries.length;
        this.syncAwake();
        this.draw();
        this.contentEl.scrollTop = 0;
        this.plugin.refreshDashboards();
      },
    });
    // Speech and sound start inside this tap, which is what lets iOS play them later on.
    this.player.start(Date.now());
    this.draw();
    this.contentEl.scrollTop = 0;
    this.syncAwake();
  }

  /** End a running cool-down, keeping what was held. */
  private stopPlayer(): void {
    this.player?.stop(Date.now());
    this.player = null;
  }

  private paintProgress(): void {
    const s = this.session;
    if (!s || !this.progressEl) return;
    let exDone = 0;
    let setsDone = 0;
    const groups = groupByExercise(s.sets);
    for (const [name, idx] of groups) {
      const type = this.measurementOf(name);
      const p = exerciseProgress(idx.map((i) => s.sets[i]), type);
      setsDone += p.done;
      if (p.total && p.done === p.total) exDone++;
    }
    this.progressEl.setText(`${exDone}/${groups.length} exercises · ${setsDone}/${s.sets.length} sets`);
  }

  private isFinished(ctx: ExCtx): boolean {
    const s = this.session!;
    return ctx.indices.length > 0 && ctx.indices.every((i) => s.sets[i].done || isPerformed(s.sets[i], ctx.type));
  }

  private drawExercise(root: HTMLElement, ctx: ExCtx): void {
    const s = this.session!;
    const finished = this.isFinished(ctx);
    const open = this.openState.get(ctx.name) ?? !finished;
    const card = root.createDiv({ cls: "brewin-fitness-ex" + (open ? "" : " is-collapsed") + (finished ? " is-finished" : "") });
    card.dataset.exercise = ctx.name;

    // The header toggles the card. A finished exercise folds away so the next one is in reach.
    const head = card.createDiv({ cls: "brewin-fitness-ex-head" });
    head.setAttr("role", "button");
    head.setAttr("aria-expanded", String(open));
    const title = head.createDiv({ cls: "brewin-fitness-ex-title" });
    if (finished) setIcon(title.createSpan({ cls: "brewin-fitness-ex-tick" }), "check-circle-2");
    title.createSpan({ cls: "brewin-fitness-ex-name", text: ctx.name });
    const p = exerciseProgress(ctx.indices.map((i) => s.sets[i]), ctx.type);
    head.createSpan({ cls: "brewin-fitness-ex-count", text: `${p.done}/${p.total}` });
    setIcon(head.createSpan({ cls: "brewin-fitness-ex-chevron" }), open ? "chevron-up" : "chevron-down");
    head.addEventListener("click", () => {
      this.openState.set(ctx.name, !open);
      this.draw();
    });

    if (!open) {
      // A folded card still answers the question the session is for: did it beat last time?
      const today = ctx.indices.map((i) => s.sets[i]).filter((x) => isPerformed(x, ctx.type));
      if (today.length) {
        const sum = card.createDiv({ cls: "brewin-fitness-ex-summary" });
        sum.createSpan({ text: today.map((x) => formatSet(x, ctx.type)).join(" · ") });
        const b = ctx.bench;
        const mine = bestOf(today, b.field);
        const v = verdict(mine, b.target, b.lowerIsBetter, b.field);
        const d = delta(mine, b.target, b.field);
        if (v && d != null && b.target != null) {
          sum.createSpan({
            cls: `brewin-fitness-delta ${v}`,
            text: v === "same" ? `= ${formatBeat(b.target, b.field)}` : `${v === "better" ? "▲" : "▼"} ${formatBeat(Math.abs(d), b.field)} on ${formatBeat(b.target, b.field)}`,
          });
        }
      }
      return;
    }

    const target = this.describeTarget(ctx.target);
    if (target) card.createDiv({ cls: "brewin-fitness-ex-target", text: target });
    if (ctx.ladder) card.createDiv({ cls: "brewin-fitness-ex-ladder" + (ctx.ladder.ready ? " is-ready" : ""), text: ladderLine(ctx.ladder, ctx.target?.targetSets ?? null) });
    this.drawBenchmark(card, ctx);
    if (ctx.media.length) this.drawMedia(card, ctx);

    const showMore = this.moreShown.has(ctx.name) || showSecondaryByDefault(ctx.indices.map((i) => s.sets[i]), ctx.prevSets, ctx.type, ctx.equipment);
    const table = card.createDiv({ cls: "brewin-fitness-sets" });
    ctx.indices.forEach((idx, n) => this.drawSet(table, ctx, idx, n + 1, showMore));

    const foot = card.createDiv({ cls: "brewin-fitness-ex-foot" });
    const addSet = foot.createEl("button", { cls: "brewin-fitness-ex-btn" });
    setIcon(addSet.createSpan(), "plus");
    addSet.createSpan({ text: "Set" });
    addSet.addEventListener("click", () => this.addSet(ctx));
    if (!showMore && !ctx.isTest && secondaryFields(ctx.type).length) {
      const more = foot.createEl("button", { cls: "brewin-fitness-ex-btn is-quiet", text: moreLabel(ctx.type) });
      more.addEventListener("click", () => {
        this.moreShown.add(ctx.name);
        this.draw();
      });
    }
  }

  /** The routine's prescription in words: "4 × 5 · rest 3:00". */
  private describeTarget(t: RoutineExercise | null): string | null {
    if (!t) return null;
    const parts: string[] = [];
    if (t.targetSets != null && t.targetReps) parts.push(`${t.targetSets} × ${t.targetReps}`);
    else if (t.targetReps) parts.push(t.targetReps);
    else if (t.targetSets != null && t.targetSets > 1) parts.push(`${t.targetSets} sets`);
    if (t.targetWeight != null) parts.push(`@ ${t.targetWeight} kg`);
    if (t.targetDuration != null) parts.push(`hold ${formatClock(t.targetDuration)}`);
    if (t.targetDistance != null) parts.push(`${t.targetDistance} km`);
    if (t.targetTempo) parts.push(`tempo ${t.targetTempo}`);
    if (t.targetRpe != null) parts.push(`RPE ${t.targetRpe}`);
    if (t.targetRest != null) parts.push(`rest ${formatClock(t.targetRest)}`);
    return parts.length ? parts.join(" · ") : null;
  }

  /**
   * Last time, the number to beat, and the best ever. The chip flips to "beaten" the moment a set
   * clears it — updated as you type, not on the next redraw.
   */
  /** "How it's done": the exercise's pictures and links, folded until asked for. */
  private drawMedia(card: HTMLElement, ctx: ExCtx): void {
    const open = this.mediaShown.has(ctx.name);
    const b = card.createEl("button", { cls: "brewin-fitness-ex-btn is-quiet brewin-fitness-media-toggle" });
    setIcon(b.createSpan(), "image");
    b.createSpan({ text: open ? "Hide how it's done" : "How it's done" });
    b.setAttr("aria-expanded", String(open));
    b.addEventListener("click", () => {
      if (open) this.mediaShown.delete(ctx.name);
      else this.mediaShown.add(ctx.name);
      this.draw();
    });
    if (open) renderMedia(this.app, card, ctx.media, ctx.exercisePath);
  }

  private drawBenchmark(card: HTMLElement, ctx: ExCtx): void {
    const b = ctx.bench;
    if (!b.lastDate && b.best == null) {
      // Said rather than left blank, so an empty line does not look like lost history.
      if (b.routine) {
        const first = card.createDiv({ cls: "brewin-fitness-ex-last brewin-fitness-ex-first", text: `First time in ${b.routine} — today sets the mark` });
        this.drawPbBadge(first, ctx);
      }
      return;
    }
    const row = card.createDiv({ cls: "brewin-fitness-ex-last" });
    if (b.lastDate) {
      row.createSpan({ cls: "brewin-fitness-last-date", text: `Last ${shortDate(b.lastDate)}` });
      row.createSpan({ text: b.lastSets.map((x) => formatSet(x, ctx.type)).join(", ") });
    }
    if (b.target != null) {
      const chip = row.createSpan({ cls: "brewin-fitness-beat" });
      chip.setAttr("aria-label", b.lowerIsBetter ? "Lower is better" : "Higher is better");
      this.chipEls.set(ctx.name, chip);
      this.paintChip(ctx);
    }
    if (b.best != null && b.best !== b.target) {
      const pb = row.createSpan({ cls: "brewin-fitness-pb", text: `PB ${formatBeat(b.best, b.field)}${b.bestDate ? ` · ${shortDate(b.bestDate)}` : ""}` });
      if (b.routine) pb.setAttr("aria-label", `Best in ${b.routine}`);
    }
    this.drawPbBadge(row, ctx);
  }

  /** The quiet "★ New PB" badge: there from the moment a set beats the best ever, gone if it's edited back. */
  private drawPbBadge(row: HTMLElement, ctx: ExCtx): void {
    if (ctx.allTimeBest == null) return;
    const badge = row.createSpan({ cls: "brewin-fitness-new-pb is-hidden", text: "★ New PB" });
    badge.setAttr("aria-label", `A personal best: better than ${formatBeat(ctx.allTimeBest, ctx.bench.field)}${ctx.bench.field === "reps" ? " reps" : ""}, the best before today`);
    this.pbEls.set(ctx.name, badge);
    this.paintPb(ctx);
  }

  private paintPb(ctx: ExCtx): void {
    const badge = this.pbEls.get(ctx.name);
    if (!badge) return;
    const today = ctx.indices.map((i) => this.session!.sets[i]);
    badge.toggleClass("is-hidden", !isNewBest(today, ctx.bench.field, ctx.bench.lowerIsBetter, ctx.allTimeBest));
  }

  private paintChip(ctx: ExCtx): void {
    this.paintPb(ctx);
    const chip = this.chipEls.get(ctx.name);
    const b = ctx.bench;
    if (!chip || b.target == null) return;
    const today = ctx.indices.map((i) => this.session!.sets[i]);
    const beaten = beatenToday(today, b);
    chip.toggleClass("beaten", beaten);
    chip.setText(beaten ? `✓ beat ${formatBeat(b.target, b.field)}` : `Beat ${formatBeat(b.target, b.field)}`);
  }

  private drawSet(table: HTMLElement, ctx: ExCtx, index: number, ordinal: number, showMore: boolean): void {
    const set = this.session!.sets[index];
    const row = table.createDiv({ cls: "brewin-fitness-set-row" + (set.done ? " is-done" : "") });
    row.createSpan({ cls: "brewin-fitness-set-num", text: String(ordinal) });

    const fieldsEl = row.createDiv({ cls: "brewin-fitness-set-fields" });
    const inputs: Partial<Record<NumField, HTMLInputElement>> = {};
    const main = fieldsEl.createDiv({ cls: "brewin-fitness-set-main" });
    for (const f of primaryFields(ctx.type)) inputs[f] = this.drawField(main, ctx, index, ordinal, f);
    if (this.showsPlates(ctx)) {
      this.plateEls.set(index, fieldsEl.createDiv({ cls: "brewin-fitness-plates" }));
      this.paintPlates(ctx, index, ordinal);
    }
    if (showMore) {
      const extra = fieldsEl.createDiv({ cls: "brewin-fitness-set-extra" });
      for (const f of secondaryFields(ctx.type)) inputs[f] = this.drawField(extra, ctx, index, ordinal, f);
    }

    const done = row.createEl("button", { cls: "brewin-fitness-set-done" + (set.done ? " is-done" : "") });
    setIcon(done, "check");
    done.setAttr("aria-label", set.done ? `Untick set ${ordinal}` : `Log set ${ordinal}`);
    done.addEventListener("click", () => this.tick(ctx, index, ordinal, inputs));

    const menu = row.createEl("button", { cls: "brewin-fitness-set-menu clickable-icon" });
    setIcon(menu, "more-vertical");
    menu.setAttr("aria-label", `Set ${ordinal} options`);
    menu.addEventListener("click", (evt) => this.setMenu(evt, ctx, index));
  }

  private drawField(parent: HTMLElement, ctx: ExCtx, index: number, ordinal: number, f: NumField): HTMLInputElement {
    const s = this.session!;
    const set = s.sets[index];
    const clock = isClockField(f);
    const stepper = stepperField(ctx.type) === f;
    const today = ctx.indices.map((i) => s.sets[i]);
    const hint = suggestion(f, ordinal, ctx.prevSets, ctx.target, today);
    const step = f === "weight" ? this.plugin.settings.weightStep : f === "duration" ? 5 : 1;
    const fmt = (v: number) => (clock ? formatClock(v) : fmtNum(v));

    const wrap = parent.createDiv({ cls: `brewin-fitness-box is-${f}` + (stepper ? " has-stepper" : "") });
    const minus = stepper ? wrap.createEl("button", { cls: "brewin-fitness-step", text: "−" }) : null;
    const inp = wrap.createEl("input", { type: "text" });
    inp.inputMode = f === "reps" || f === "hr" || f === "ascent" ? "numeric" : "decimal";
    inp.setAttr("enterkeyhint", "done");
    inp.setAttr("autocomplete", "off");
    inp.setAttr("aria-label", `${LABEL[f]}, set ${ordinal}`);
    // Last time's value (or the target) is the placeholder, so the number to beat sits in the box.
    // With no suggestion the placeholder names the box; the unit is printed beside it already.
    inp.placeholder = hint != null ? fmt(hint) : clock ? "m:ss" : LABEL[f];
    const cur = set[f];
    inp.value = cur == null ? "" : fmt(cur);
    const plus = stepper ? wrap.createEl("button", { cls: "brewin-fitness-step", text: "+" }) : null;
    if (UNIT[f]) wrap.createSpan({ cls: "brewin-fitness-set-unit", text: UNIT[f] });

    // Tapping into a box selects what is there, so typing replaces "42" rather than making "4245".
    inp.addEventListener("focus", () => window.setTimeout(() => inp.select(), 0));
    inp.addEventListener("input", () => {
      set[f] = clock ? parseClock(inp.value) : parseNum(inp.value);
      this.edited(ctx, index);
    });
    inp.addEventListener("blur", () => {
      // Show how the input was read: "10.01" becomes "10:01"; anything unreadable is cleared.
      const v = set[f];
      inp.value = v == null ? "" : fmt(v);
      this.flush();
    });
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") inp.blur();
    });

    const press = (dir: 1 | -1) => {
      this.feedback.prime();
      set[f] = stepValue(set[f], hint, dir * step);
      inp.value = fmt(set[f]);
      this.edited(ctx, index);
    };
    minus?.addEventListener("click", () => press(-1));
    plus?.addEventListener("click", () => press(1));
    minus?.setAttr("aria-label", `Less ${LABEL[f].toLowerCase()}`);
    plus?.setAttr("aria-label", `More ${LABEL[f].toLowerCase()}`);

    // The verdict against the same set last time lives beside the field being competed on.
    if (f === badgeField(ctx.bench.field)) {
      const badge = wrap.createSpan({ cls: "brewin-fitness-delta" });
      this.deltaEls.set(index, badge);
      this.paintDelta(ctx, index, ordinal);
    }
    return inp;
  }

  /** A value changed: save soon, and update the badge, chip and progress in place. */
  /** A barbell exercise logged by weight, with the plate calculator on. */
  private showsPlates(ctx: ExCtx): boolean {
    return this.plugin.settings.showPlates && ctx.type === "weighted-reps" && /barbell|\bbar\b/i.test(ctx.equipment);
  }

  /** "Each side: 2 × 20 + 5" for the set's weight, or for the suggested one (dimmer) until one is typed. */
  private paintPlates(ctx: ExCtx, index: number, ordinal: number): void {
    const el = this.plateEls.get(index);
    if (!el) return;
    const s = this.session!;
    const typed = s.sets[index].weight;
    const weight = typed ?? suggestion("weight", ordinal, ctx.prevSets, ctx.target, ctx.indices.map((i) => s.sets[i]));
    const text = plateText(weight, this.plugin.settings.barWeight, parsePlates(this.plugin.settings.plates), this.plugin.settings.weightUnit);
    el.setText(text ?? "");
    el.toggleClass("is-suggested", typed == null);
  }

  private edited(ctx: ExCtx, index: number): void {
    this.paintPlates(ctx, index, ctx.indices.indexOf(index) + 1);
    this.scheduleSave();
    this.paintDelta(ctx, index, ctx.indices.indexOf(index) + 1);
    this.paintChip(ctx);
    this.paintProgress();
  }

  private paintDelta(ctx: ExCtx, index: number, ordinal: number): void {
    const el = this.deltaEls.get(index);
    if (!el) return;
    const b = ctx.bench;
    const prev = previousSet(b, ordinal);
    const mine = value(this.session!.sets[index], b.field);
    const theirs = prev ? value(prev, b.field) : null;
    const v = verdict(mine, theirs, b.lowerIsBetter, b.field);
    const d = delta(mine, theirs, b.field);
    el.className = "brewin-fitness-delta" + (v ? ` ${v}` : "");
    // The arrow says better or worse; the number is unsigned, so a faster run never reads "▲ −18".
    el.setText(!v || d == null ? "" : v === "same" ? "=" : `${v === "better" ? "▲" : "▼"} ${formatBeat(Math.abs(d), b.field)}`);
  }

  // ── actions ────────────────────────────────────────────────────────────────

  /**
   * ✓ on a set. An empty set is filled with what it suggests (last time, else the target) and
   * logged in one tap. If there is nothing honest to fill it with — a first attempt at a max test,
   * or a run's time — the box that needs a number is focused instead.
   */
  private tick(ctx: ExCtx, index: number, ordinal: number, inputs: Partial<Record<NumField, HTMLInputElement>>): void {
    const s = this.session!;
    const set = s.sets[index];
    this.feedback.prime();

    if (set.done) {
      set.done = false;
      this.scheduleSave();
      this.draw();
      return;
    }
    let fill: ReturnType<typeof fillForDone> = null;
    if (!isPerformed(set, ctx.type)) {
      fill = fillForDone(ctx.type, ordinal, ctx.prevSets, ctx.target, ctx.indices.map((i) => s.sets[i]));
      if (!fill) {
        const box = inputs[requiredField(ctx.type)];
        box?.focus();
        box?.parentElement?.addClass("needs-value");
        window.setTimeout(() => box?.parentElement?.removeClass("needs-value"), 1200);
        return;
      }
    }
    // As it was before this tap, for Undo: a ✓ on an empty set fills it in as well as logging it.
    const before = { ...set };
    if (fill) Object.assign(set, fill);
    set.done = true;
    if (this.plugin.settings.restVibrate) this.feedback.vibrate(12);
    this.scheduleSave();

    const finished = this.isFinished(ctx);
    const next = this.nextUnfinished(ctx.name);
    if (this.plugin.settings.restTimer && (next || !finished)) {
      this.startRest(ctx.target?.targetRest ?? this.plugin.settings.defaultRestSec, finished && next ? `next: ${next}` : ctx.name);
    }
    if (finished) this.openState.delete(ctx.name);
    this.draw();
    if (finished && next) this.scrollTo(next);
    this.undoable(`Set ${ordinal} of ${ctx.name} logged.`, () => {
      Object.assign(set, before);
      this.rest.stop();
      this.paintBar();
    }, 4000);
  }

  private nextUnfinished(after: string): string | null {
    const names = [...this.ctxByName.keys()];
    const from = names.indexOf(after);
    for (const name of [...names.slice(from + 1), ...names.slice(0, Math.max(0, from))]) {
      const c = this.ctxByName.get(name);
      if (c && !this.isFinished(c)) return name;
    }
    return null;
  }

  private scrollTo(name: string): void {
    const el = this.contentEl.querySelector(`.brewin-fitness-ex[data-exercise="${CSS.escape(name)}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  private addSet(ctx: ExCtx): void {
    const s = this.session!;
    const at = ctx.indices.length ? ctx.indices[ctx.indices.length - 1] + 1 : s.sets.length;
    // A new set starts blank; its boxes suggest the values, and ✓ fills them. A fixed course is
    // the exception, carried over from the set before it or from last time.
    const course =
      ctx.target?.targetDistance != null
        ? ctx.indices.map((i) => s.sets[i].distance).find((d) => (d ?? 0) > 0) ??
          ctx.prevSets.find((x) => (x.distance ?? 0) > 0)?.distance ??
          ctx.target.targetDistance
        : null;
    const seed: Partial<LoggedSet> = course != null ? { distance: course } : {};
    s.sets.splice(at, 0, blankSet(ctx.name, seed));
    this.openState.set(ctx.name, true);
    this.scheduleSave();
    this.draw();
  }

  private addExercise(): void {
    new ExercisePicker(this.app, this.plugin.exercisesByRecency(), (ex) => {
      const s = this.session!;
      s.sets.push(blankSet(ex.name));
      this.openState.set(ex.name, true);
      this.scheduleSave();
      this.draw();
      this.scrollTo(ex.name);
    }, undefined, this.plugin.kitChoice()).open();
  }

  /** Destructive actions live one step away from ✓, and every one of them can be undone. */
  private setMenu(evt: MouseEvent, ctx: ExCtx, index: number): void {
    const s = this.session!;
    const menu = new Menu();
    menu.addItem((i) =>
      i.setTitle("Duplicate set").setIcon("copy").onClick(() => {
        s.sets.splice(index + 1, 0, { ...s.sets[index], done: false });
        this.scheduleSave();
        this.draw();
      })
    );
    menu.addItem((i) =>
      i.setTitle("Clear values").setIcon("eraser").onClick(() => {
        const before = { ...s.sets[index] };
        s.sets[index] = blankSet(ctx.name);
        this.scheduleSave();
        this.draw();
        this.undoable("Set cleared.", () => {
          s.sets[index] = before;
        });
      })
    );
    menu.addSeparator();
    menu.addItem((i) =>
      i.setTitle("Delete set").setIcon("trash-2").setWarning(true).onClick(() => {
        const [removed] = s.sets.splice(index, 1);
        this.scheduleSave();
        this.draw();
        this.undoable("Set deleted.", () => {
          s.sets.splice(index, 0, removed);
        });
      })
    );
    menu.addItem((i) =>
      i.setTitle(`Remove ${ctx.name}`).setIcon("x-circle").setWarning(true).onClick(() => {
        const before = [...s.sets];
        s.sets = s.sets.filter((x) => !sameLink(x.exercise, ctx.name));
        this.scheduleSave();
        this.draw();
        this.undoable(`${ctx.name} removed.`, () => {
          s.sets = before;
        });
      })
    );
    menu.showAtMouseEvent(evt);
  }

  private undoable(message: string, restore: () => void, ms = 6000): void {
    const notice = new Notice(
      createFragment((f) => {
        f.createSpan({ text: `${message} ` });
        const a = f.createEl("a", { text: "Undo", href: "#" });
        a.addEventListener("click", (e) => {
          e.preventDefault();
          restore();
          this.scheduleSave();
          this.draw();
          notice.hide();
        });
      }),
      ms
    );
  }

  private async finish(): Promise<void> {
    const s = this.session!;
    const finishing = s.status !== "complete";
    s.status = finishing ? "complete" : "active";
    this.rest.stop();
    this.scheduleSave();
    this.flush();
    if (finishing) {
      const groups = [...this.ctxByName.values()];
      const logged = groups.filter((c) => c.indices.some((i) => isPerformed(s.sets[i], c.type))).length;
      const beaten = groups.filter((c) => c.bench.target != null && beatenToday(c.indices.map((i) => s.sets[i]), c.bench)).length;
      this.undoable(`Session finished — ${logged}/${groups.length} exercises logged${beaten ? `, ${beaten} beaten 💪` : ""}.`, () => {
        s.status = "active";
        this.syncAwake();
        this.plugin.refreshDashboards();
      });
    }
    this.syncAwake();
    this.draw();
    // The cool-down is offered at the top, and the thumb that tapped Finish is at the bottom.
    if (finishing && this.plugin.settings.cooldownOn && this.plugin.settings.cooldownOffer) this.contentEl.scrollTop = 0;
    this.plugin.refreshDashboards();
  }

  // ── rest timer and the bar ─────────────────────────────────────────────────

  private startRest(seconds: number, label: string): void {
    this.rest.start(seconds);
    this.restLabel = label;
    this.goUntil = 0;
    this.paintBar();
  }

  /**
   * Runs four times a second. It only moves the clock: rebuilding the bar this often replaced its
   * buttons between finger-down and finger-up, so a "+15" tap could simply not register.
   */
  private onTick(): void {
    if (this.player) {
      this.player.tick(Date.now());
      return;
    }
    if (this.rest.running && this.rest.shouldAnnounce()) {
      if (this.plugin.settings.restSound) this.feedback.chime();
      if (this.plugin.settings.restVibrate) this.feedback.vibrate([250, 120, 250]);
      this.rest.stop();
      this.goUntil = Date.now() + 4000;
      this.paintBar();
      return;
    }
    if (this.rest.running) {
      this.barTimeEl?.setText(formatClock(this.rest.remaining()));
      if (this.barFillEl) this.barFillEl.style.width = `${Math.round(this.rest.fraction() * 100)}%`;
    } else if (this.goUntil && Date.now() > this.goUntil) {
      this.goUntil = 0;
      this.paintBar();
    }
  }

  /**
   * The bar pinned to the bottom of the screen, where a thumb already is: the rest countdown while
   * one runs, and Finish the rest of the time — never further away than the bottom of the screen.
   */
  private paintBar(): void {
    const bar = this.barEl;
    const s = this.session;
    if (!bar || !s) return;
    bar.empty();
    this.barTimeEl = null;
    this.barFillEl = null;
    bar.toggleClass("is-resting", this.rest.running);
    bar.toggleClass("is-go", this.goUntil > Date.now());

    if (this.rest.running) {
      this.barFillEl = bar.createDiv({ cls: "brewin-fitness-bar-fill" });
      this.barFillEl.style.width = `${Math.round(this.rest.fraction() * 100)}%`;
      const text = bar.createDiv({ cls: "brewin-fitness-bar-text" });
      this.barTimeEl = text.createSpan({ cls: "brewin-fitness-bar-time", text: formatClock(this.rest.remaining()) });
      text.createSpan({ cls: "brewin-fitness-bar-label", text: `Rest · ${this.restLabel}` });
      const btns = bar.createDiv({ cls: "brewin-fitness-bar-btns" });
      btns.createEl("button", { text: "−15" }).addEventListener("click", () => {
        this.rest.add(-15);
        this.onTick();
      });
      btns.createEl("button", { text: "+15" }).addEventListener("click", () => {
        this.rest.add(15);
        this.onTick();
      });
      btns.createEl("button", { text: "Skip" }).addEventListener("click", () => {
        this.rest.stop();
        this.paintBar();
      });
      return;
    }

    const text = bar.createDiv({ cls: "brewin-fitness-bar-text" });
    if (this.goUntil > Date.now()) {
      text.createSpan({ cls: "brewin-fitness-bar-time", text: "Go" });
      text.createSpan({ cls: "brewin-fitness-bar-label", text: this.restLabel });
    } else {
      const groups = groupByExercise(s.sets);
      const done = groups.filter(([name, idx]) => {
        const t = this.measurementOf(name);
        return idx.every((i) => s.sets[i].done || isPerformed(s.sets[i], t));
      }).length;
      text.createSpan({ cls: "brewin-fitness-bar-label", text: s.status === "complete" ? "Finished" : `${done} of ${groups.length} exercises` });
    }
    const finish = bar.createEl("button", { cls: s.status === "complete" ? "" : "mod-cta" });
    setIcon(finish.createSpan(), s.status === "complete" ? "rotate-ccw" : "flag");
    finish.createSpan({ text: s.status === "complete" ? "Reopen" : "Finish" });
    finish.addEventListener("click", () => void this.finish());
    if (s.status === "complete") {
      // On a phone every session opened a tab that then had to be found and closed by hand.
      const close = bar.createEl("button", { cls: "mod-cta" });
      setIcon(close.createSpan(), "check");
      close.createSpan({ text: "Close" });
      close.addEventListener("click", () => runAsync(async () => {
        this.flush();
        await this.plugin.activateDashboard();
        this.leaf.detach();
      }));
    }
  }

  private syncAwake(): void {
    const active = this.app.workspace.getActiveViewOfType(SessionView) === this;
    const busy = !!this.session && (this.session.status !== "complete" || !!this.player);
    const want = active && busy && this.plugin.settings.keepScreenOn;
    void this.awake.want(want);
  }

  // ── vitals ─────────────────────────────────────────────────────────────────

  private drawVitals(root: HTMLElement, vitals: SessionVitals): void {
    const details = root.createEl("details", { cls: "brewin-fitness-vitals-box" });
    if (Object.values(vitals).some((v) => v != null)) details.open = true;
    details.createEl("summary", { text: "Session vitals" });
    const grid = details.createDiv({ cls: "brewin-fitness-vitals" });
    const field = (label: string, key: keyof SessionVitals) => {
      const wrap = grid.createDiv({ cls: "brewin-fitness-field" });
      wrap.createEl("label", { text: label });
      const inp = wrap.createEl("input", { type: "text" });
      inp.inputMode = "decimal";
      const cur = vitals[key];
      if (typeof cur === "number") inp.value = String(cur);
      inp.addEventListener("focus", () => window.setTimeout(() => inp.select(), 0));
      inp.addEventListener("input", () => {
        this.session!.vitals[key] = parseNum(inp.value);
        this.scheduleSave();
      });
      inp.addEventListener("blur", () => this.flush());
    };
    field("Avg HR", "avgHr");
    field("Max HR", "maxHr");
    field("Calories", "calories");
    field("Training effect", "trainingEffect");
    field("Total time (min)", "totalTime");
  }

  private measurementOf(name: string): MeasurementType {
    const ex = this.plugin.exercises.getByName(name);
    if (ex) return ex.measurementType;
    const set = this.session?.sets.find((s) => sameLink(s.exercise, name));
    if (set?.distance != null || set?.time != null) return "cardio-distance";
    if (set?.duration != null) return "timed-hold";
    if (set?.weight != null && set?.reps != null) return "weighted-reps";
    return "bodyweight-reps";
  }
}

// ── helpers ──────────────────────────────────────────────────────────────────

/** What a session looks like for "did this change?" purposes. */
function fingerprint(s: Session): string {
  return JSON.stringify({ status: s.status, sets: s.sets, vitals: s.vitals, cooldown: s.cooldown ?? [] });
}

/** Group set indices by exercise, preserving first-appearance order. */
function groupByExercise(sets: LoggedSet[]): Array<[string, number[]]> {
  const order: string[] = [];
  const map = new Map<string, number[]>();
  sets.forEach((s, i) => {
    const key = order.find((k) => sameLink(k, s.exercise)) ?? s.exercise;
    if (!map.has(key)) {
      map.set(key, []);
      order.push(key);
    }
    map.get(key)!.push(i);
  });
  return order.map((k) => [k, map.get(k)!]);
}

/** Pace is not a box of its own; its badge sits beside the time it is computed from. */
function badgeField(field: BeatField): NumField {
  return field === "pace" ? "time" : field;
}

function fmtNum(v: number): string {
  return String(Math.round(v * 100) / 100);
}

function moreLabel(type: MeasurementType): string {
  switch (type) {
    case "weighted-reps":
      return "RPE";
    case "cardio-distance":
      return "Load · HR";
    default:
      return "Add load";
  }
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function friendlyDate(iso: string): string {
  const d = parseISO(iso);
  return d ? `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : iso;
}

function shortDate(iso: string): string {
  const d = parseISO(iso);
  return d ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : iso;
}
