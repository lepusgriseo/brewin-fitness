import { ItemView, Notice, WorkspaceLeaf } from "obsidian";
import type BrewinFitnessPlugin from "./main";
import { blankSet } from "./sessionStore";
import { fieldsFor, formatSet } from "./setMetrics";
import { beatenToday, Benchmark, benchmarkFor, delta, previousSet, verdict } from "./comparison";
import { LoggedSet, MeasurementType, Session, SessionVitals } from "./types";

export const FITNESS_SESSION_VIEW_TYPE = "brewin-fitness-session";

const FIELD_LABEL: Partial<Record<keyof LoggedSet, string>> = {
  reps: "reps",
  weight: "kg",
  rpe: "RPE",
  duration: "sec",
  distance: "km",
  time: "sec",
  ascent: "m↑",
  hr: "bpm",
};

/** Logs a single session: per-exercise set entry, last-time reference, and vitals. */
export class SessionView extends ItemView {
  private path = "";
  private session: Session | null = null;
  private saveTimer: number | null = null;

  constructor(leaf: WorkspaceLeaf, private plugin: BrewinFitnessPlugin) {
    super(leaf);
  }

  getViewType(): string {
    return FITNESS_SESSION_VIEW_TYPE;
  }
  getDisplayText(): string {
    return this.session ? `${this.session.date} ${this.session.routine ?? "Session"}` : "Session";
  }
  getIcon(): string {
    return "dumbbell";
  }

  getState(): Record<string, unknown> {
    return { path: this.path };
  }

  async setState(state: unknown, result: unknown): Promise<void> {
    const s = state as { path?: string };
    if (s?.path) this.path = s.path;
    this.render();
    // @ts-expect-error base signature
    return super.setState?.(state, result);
  }

  async onOpen(): Promise<void> {
    this.render();
  }

  onClose(): Promise<void> {
    this.flush();
    return Promise.resolve();
  }

  /** Load fresh from disk and rebuild. Called on open and after structural edits. */
  render(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("brewin-fitness-session");
    this.session = this.path ? this.plugin.sessions.getByPath(this.path) : null;

    if (!this.session) {
      root.createDiv({ cls: "brewin-fitness-empty", text: "Session not found. Open one from the dashboard." });
      return;
    }
    const session = this.session;

    const head = root.createDiv({ cls: "brewin-fitness-session-head" });
    head.createEl("h2", { text: `${session.date} · ${session.routine ?? "Ad-hoc session"}` });
    const status = head.createSpan({ cls: "brewin-fitness-badge", text: session.status });
    if (session.status === "complete") status.addClass("done");

    // Exercise blocks (grouped by exercise, first-appearance order)
    const groups = groupByExercise(session.sets);
    for (const [name, indices] of groups) this.renderExercise(root, name, indices);

    this.renderAddExercise(root);
    this.renderVitals(root, session.vitals);

    const foot = root.createDiv({ cls: "brewin-fitness-buttons" });
    foot.createEl("button", { text: "Open note" }).addEventListener("click", () => this.plugin.openFile(session.path));
    const completeBtn = foot.createEl("button", {
      text: session.status === "complete" ? "Re-open session" : "✓ Complete session",
      cls: "mod-cta",
    });
    completeBtn.addEventListener("click", async () => {
      await this.plugin.sessions.setStatus(session, session.status === "complete" ? "active" : "complete");
      new Notice(session.status === "complete" ? "Session re-opened" : "Session completed");
      this.render();
      this.plugin.refreshDashboards();
    });
  }

  private renderExercise(root: HTMLElement, name: string, indices: number[]): void {
    const session = this.session!;
    const type = this.measurementOf(name);
    const block = root.createDiv({ cls: "brewin-fitness-ex" });

    const head = block.createDiv({ cls: "brewin-fitness-ex-head" });
    head.createSpan({ cls: "brewin-fitness-ex-name", text: name });
    const target = this.targetFor(name);
    if (target) head.createSpan({ cls: "brewin-fitness-ex-target", text: target });

    const bench = this.benchmarkFor(name, type);
    this.renderBenchmark(block, bench, type, indices.map((i) => session.sets[i]));

    const table = block.createDiv({ cls: "brewin-fitness-sets" });
    const fields = fieldsFor(type);
    indices.forEach((idx, n) => this.renderSetRow(table, idx, n + 1, fields, type, bench));

    block.createEl("button", { text: "＋ Add set", cls: "brewin-fitness-addset" }).addEventListener("click", async () => {
      const lastOfEx = indices.length ? session.sets[indices[indices.length - 1]] : undefined;
      const seed: Partial<LoggedSet> = lastOfEx ? copyValues(lastOfEx) : {};
      await this.plugin.sessions.addSet(session, name, seed);
      this.render();
    });
  }

  /**
   * What to beat, shown above the boxes: when it was last done, what was logged, the number to
   * beat, and the all-time best. The chip flips to "beaten" as soon as a set clears it, which is
   * the whole point of having it on screen while you are still mid-session.
   */
  private renderBenchmark(block: HTMLElement, b: Benchmark, type: MeasurementType, todaySets: LoggedSet[]): void {
    if (!b.lastDate && b.best == null) return;
    const row = block.createDiv({ cls: "brewin-fitness-ex-last" });

    if (b.lastDate) {
      row.createSpan({ cls: "brewin-fitness-last-date", text: `Last ${b.lastDate}` });
      row.createSpan({ text: " · " + b.lastSets.map((s) => formatSet(s, type)).join(", ") });
    }
    if (b.target != null) {
      const beaten = beatenToday(todaySets, b);
      const chip = row.createSpan({ cls: "brewin-fitness-beat" + (beaten ? " beaten" : "") });
      chip.setText(beaten ? `✓ beaten (${this.fmt(b.target, b.field)})` : `beat ${this.fmt(b.target, b.field)}`);
      chip.setAttr("aria-label", b.lowerIsBetter ? "Lower is better" : "Higher is better");
    }
    if (b.best != null && b.best !== b.target) {
      row.createSpan({ cls: "brewin-fitness-pb", text: `PB ${this.fmt(b.best, b.field)}${b.bestDate ? ` (${b.bestDate})` : ""}` });
    }
  }

  /** The benchmark for one exercise. A routine that prescribes a distance makes the clock the score. */
  private benchmarkFor(name: string, type: MeasurementType): Benchmark {
    const session = this.session!;
    const routine = session.routine ? this.plugin.routines.getByName(session.routine) : null;
    const re = routine?.exercises.find((e) => e.exercise.toLowerCase() === name.toLowerCase());
    const fixedDistance = re?.targetDistance != null;
    return benchmarkFor(this.plugin.sessions.getSessions(), name, type, fixedDistance, session.date);
  }

  private fmt(v: number, field: Benchmark["field"]): string {
    if (field === "duration" || field === "time") {
      const m = Math.floor(v / 60);
      const s = Math.round(v % 60);
      return m ? `${m}:${String(s).padStart(2, "0")}` : `${s}s`;
    }
    const r = Math.round(v * 10) / 10;
    return field === "weight" ? `${r} kg` : field === "distance" ? `${r} km` : String(r);
  }

  private renderSetRow(table: HTMLElement, index: number, ordinal: number, fields: Array<keyof LoggedSet>, type: MeasurementType, bench?: Benchmark): void {
    const session = this.session!;
    const set = session.sets[index];
    const row = table.createDiv({ cls: "brewin-fitness-set-row" + (set.done ? " done" : "") });
    row.createSpan({ cls: "brewin-fitness-set-num", text: `#${ordinal}` });

    for (const field of fields) {
      const wrap = row.createDiv({ cls: "brewin-fitness-set-field" });
      const inp = wrap.createEl("input", { type: "number" });
      inp.setAttribute("inputmode", "decimal");
      inp.setAttribute("aria-label", String(field));
      // Last time's value becomes the placeholder, so the number to beat sits in the box you are
      // typing into rather than in a line above it.
      const prev = bench ? previousSet(bench, ordinal) : null;
      const prevVal = prev && typeof prev[field] === "number" ? (prev[field] as number) : null;
      inp.placeholder = prevVal != null ? String(prevVal) : FIELD_LABEL[field] ?? String(field);
      if (prevVal != null) inp.setAttr("title", `Last time: ${prevVal}`);
      const cur = set[field];
      if (typeof cur === "number") inp.value = String(cur);
      inp.addEventListener("input", () => {
        (session.sets[index][field] as number | null) = inp.value === "" ? null : Number(inp.value);
        this.scheduleSave();
      });
      inp.addEventListener("change", () => this.flush());
      wrap.createSpan({ cls: "brewin-fitness-set-unit", text: FIELD_LABEL[field] ?? "" });

      // Only the field being competed on gets a verdict — a delta on every box is noise.
      if (bench && field === bench.field && prevVal != null) {
        const v = verdict(typeof cur === "number" ? cur : null, prevVal, bench.lowerIsBetter);
        const d = delta(typeof cur === "number" ? cur : null, prevVal);
        if (v && d != null) {
          // The arrow carries better/worse; the number is unsigned. Signing it as well produces
          // "▲ −18s" on a run that got faster, which reads as a contradiction.
          const arrow = v === "better" ? "▲" : "▼";
          wrap.createSpan({
            cls: `brewin-fitness-delta ${v}`,
            text: v === "same" ? "=" : `${arrow} ${this.fmt(Math.abs(d), bench.field)}`,
          });
        }
      }
    }

    const done = row.createEl("button", { cls: "brewin-fitness-set-done" + (set.done ? " done" : ""), text: set.done ? "✓" : "○" });
    done.addEventListener("click", async () => {
      await this.plugin.sessions.toggleSetDone(session, index);
      this.render();
    });
    const del = row.createEl("button", { cls: "brewin-fitness-icon", text: "✕" });
    del.addEventListener("click", async () => {
      await this.plugin.sessions.removeSet(session, index);
      this.render();
    });
  }

  private renderAddExercise(root: HTMLElement): void {
    const catalog = this.plugin.exercises.getExercises();
    if (!catalog.length) return;
    const bar = root.createDiv({ cls: "brewin-fitness-addex" });
    const select = bar.createEl("select");
    catalog.forEach((e) => select.createEl("option", { text: e.name, value: e.name }));
    bar.createEl("button", { text: "＋ Add exercise" }).addEventListener("click", async () => {
      await this.plugin.sessions.addSet(this.session!, select.value);
      this.render();
    });
  }

  private renderVitals(root: HTMLElement, vitals: SessionVitals): void {
    root.createDiv({ cls: "brewin-fitness-section-header", text: "Session vitals" });
    const grid = root.createDiv({ cls: "brewin-fitness-vitals" });
    const field = (label: string, key: keyof SessionVitals) => {
      const wrap = grid.createDiv({ cls: "brewin-fitness-field" });
      wrap.createEl("label", { text: label });
      const inp = wrap.createEl("input", { type: "number" });
      const cur = vitals[key];
      if (typeof cur === "number") inp.value = String(cur);
      inp.addEventListener("input", () => {
        this.session!.vitals[key] = inp.value === "" ? null : Number(inp.value);
        this.scheduleSave();
      });
      inp.addEventListener("change", () => this.flush());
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
    // fall back to inferring from the first logged set
    const set = this.session?.sets.find((s) => s.exercise.toLowerCase() === name.toLowerCase());
    if (set?.distance != null || set?.time != null) return "cardio-distance";
    if (set?.duration != null) return "timed-hold";
    if (set?.weight != null && set?.reps != null) return "weighted-reps";
    return "bodyweight-reps";
  }

  private targetFor(name: string): string | null {
    const session = this.session!;
    if (!session.routine) return null;
    const routine = this.plugin.routines.getByName(session.routine);
    const re = routine?.exercises.find((e) => e.exercise.toLowerCase() === name.toLowerCase());
    if (!re) return null;
    const parts: string[] = [];
    if (re.targetSets != null && re.targetReps) parts.push(`${re.targetSets}×${re.targetReps}`);
    else if (re.targetSets != null) parts.push(`${re.targetSets} sets`);
    if (re.targetWeight != null) parts.push(`@ ${re.targetWeight}`);
    if (re.targetDuration != null) parts.push(`${re.targetDuration}s`);
    if (re.targetDistance != null) parts.push(`${re.targetDistance} km`);
    if (re.targetRpe != null) parts.push(`RPE ${re.targetRpe}`);
    return parts.length ? `target ${parts.join(" ")}` : null;
  }

  // ── debounced persistence ──────────────────────────────────────────────────

  private scheduleSave(): void {
    if (this.saveTimer != null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.flush(), 600);
  }

  private flush(): void {
    if (this.saveTimer != null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.session) void this.plugin.sessions.persist(this.session);
  }
}

/** Group set indices by exercise name, preserving first-appearance order. */
function groupByExercise(sets: LoggedSet[]): Array<[string, number[]]> {
  const order: string[] = [];
  const map = new Map<string, number[]>();
  sets.forEach((s, i) => {
    const key = s.exercise;
    if (!map.has(key)) {
      map.set(key, []);
      order.push(key);
    }
    map.get(key)!.push(i);
  });
  return order.map((k) => [k, map.get(k)!]);
}

/** Copy just the value fields from a set (for seeding the next set). */
function copyValues(s: LoggedSet): Partial<LoggedSet> {
  return { reps: s.reps, weight: s.weight, rpe: s.rpe, duration: s.duration, distance: s.distance, time: s.time, ascent: s.ascent, hr: s.hr };
}
