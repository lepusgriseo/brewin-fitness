import { ItemView, Notice, WorkspaceLeaf } from "obsidian";
import type BrewinFitnessPlugin from "./main";
import { blankSet } from "./sessionStore";
import { fieldsFor, formatSet } from "./setMetrics";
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

    const last = this.plugin.sessions.lastPerformance(name, session.date);
    if (last.length) {
      block.createDiv({
        cls: "brewin-fitness-ex-last",
        text: "Last: " + last.map((s) => formatSet(s, type)).join(", "),
      });
    }

    const table = block.createDiv({ cls: "brewin-fitness-sets" });
    const fields = fieldsFor(type);
    indices.forEach((idx, n) => this.renderSetRow(table, idx, n + 1, fields, type));

    block.createEl("button", { text: "＋ Add set", cls: "brewin-fitness-addset" }).addEventListener("click", async () => {
      const lastOfEx = indices.length ? session.sets[indices[indices.length - 1]] : undefined;
      const seed: Partial<LoggedSet> = lastOfEx ? copyValues(lastOfEx) : {};
      await this.plugin.sessions.addSet(session, name, seed);
      this.render();
    });
  }

  private renderSetRow(table: HTMLElement, index: number, ordinal: number, fields: Array<keyof LoggedSet>, type: MeasurementType): void {
    const session = this.session!;
    const set = session.sets[index];
    const row = table.createDiv({ cls: "brewin-fitness-set-row" + (set.done ? " done" : "") });
    row.createSpan({ cls: "brewin-fitness-set-num", text: `#${ordinal}` });

    for (const field of fields) {
      const wrap = row.createDiv({ cls: "brewin-fitness-set-field" });
      const inp = wrap.createEl("input", { type: "number" });
      inp.setAttribute("inputmode", "decimal");
      inp.setAttribute("aria-label", String(field));
      inp.placeholder = FIELD_LABEL[field] ?? String(field);
      const cur = set[field];
      if (typeof cur === "number") inp.value = String(cur);
      inp.addEventListener("input", () => {
        (session.sets[index][field] as number | null) = inp.value === "" ? null : Number(inp.value);
        this.scheduleSave();
      });
      inp.addEventListener("change", () => this.flush());
      wrap.createSpan({ cls: "brewin-fitness-set-unit", text: FIELD_LABEL[field] ?? "" });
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
