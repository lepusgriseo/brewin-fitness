import { App, Modal, Notice } from "obsidian";
import type BrewinFitnessPlugin from "./main";
import { ExerciseModal } from "./exerciseModal";
import { MeasurementType, Routine, RoutineExercise } from "./types";

function blankRow(exercise = ""): RoutineExercise {
  return {
    exercise,
    targetSets: 3,
    targetReps: "8",
    targetWeight: null,
    targetRpe: null,
    targetRest: null,
    targetTempo: null,
    targetDuration: null,
    targetDistance: null,
  };
}

/** Create or edit a routine (an ordered list of exercises with target schemes). */
export class RoutineModal extends Modal {
  private name: string;
  private rows: RoutineExercise[];
  private rowsEl!: HTMLElement;

  constructor(app: App, private plugin: BrewinFitnessPlugin, private onSaved: () => void, private existing?: Routine) {
    super(app);
    this.name = existing?.name ?? "";
    this.rows = existing ? existing.exercises.map((e) => ({ ...e })) : [blankRow()];
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("brewin-fitness-modal-wide");
    contentEl.createEl("h3", { text: this.existing ? "Edit routine" : "New routine" });

    const nameInput = contentEl.createEl("input", { type: "text", cls: "brewin-fitness-title", placeholder: "Routine name (e.g. Heavy Upper A)" });
    nameInput.value = this.name;
    nameInput.addEventListener("input", () => (this.name = nameInput.value));

    this.rowsEl = contentEl.createDiv({ cls: "brewin-fitness-rows" });
    this.renderRows();

    const addBar = contentEl.createDiv({ cls: "brewin-fitness-addbar" });
    addBar.createEl("button", { text: "＋ Add exercise row" }).addEventListener("click", () => {
      this.rows.push(blankRow(this.firstExerciseName()));
      this.renderRows();
    });
    addBar.createEl("button", { text: "＋ New exercise…" }).addEventListener("click", () => {
      new ExerciseModal(this.app, this.plugin.exercises, this.plugin.settings, () => this.renderRows()).open();
    });

    const btns = contentEl.createDiv({ cls: "brewin-fitness-buttons" });
    btns.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    btns.createEl("button", { text: this.existing ? "Save" : "Create", cls: "mod-cta" }).addEventListener("click", () => this.save());
  }

  private firstExerciseName(): string {
    return this.plugin.exercises.getExercises()[0]?.name ?? "";
  }

  private measurementOf(name: string): MeasurementType {
    return this.plugin.exercises.getByName(name)?.measurementType ?? "weighted-reps";
  }

  private renderRows(): void {
    this.rowsEl.empty();
    const catalog = this.plugin.exercises.getExercises();
    if (!catalog.length) {
      this.rowsEl.createDiv({ cls: "brewin-fitness-hint", text: "No exercises yet — use “＋ New exercise…” first." });
      return;
    }
    this.rows.forEach((row, i) => this.renderRow(row, i, catalog.map((e) => e.name)));
  }

  private renderRow(row: RoutineExercise, index: number, names: string[]): void {
    const el = this.rowsEl.createDiv({ cls: "brewin-fitness-row" });

    const select = el.createEl("select", { cls: "brewin-fitness-row-ex" });
    names.forEach((n) => select.createEl("option", { text: n, value: n }));
    if (!names.includes(row.exercise)) row.exercise = names[0];
    select.value = row.exercise;
    select.addEventListener("change", () => {
      row.exercise = select.value;
      this.renderRows(); // measurement type may change which fields show
    });

    const type = this.measurementOf(row.exercise);
    const fields = el.createDiv({ cls: "brewin-fitness-row-fields" });

    const numField = (label: string, value: number | null, set: (n: number | null) => void, step = "1") => {
      const wrap = fields.createDiv({ cls: "brewin-fitness-field" });
      wrap.createEl("label", { text: label });
      const inp = wrap.createEl("input", { type: "number" });
      inp.step = step;
      if (value != null) inp.value = String(value);
      inp.addEventListener("input", () => set(inp.value === "" ? null : Number(inp.value)));
    };
    const textField = (label: string, value: string | null, set: (s: string | null) => void, placeholder = "") => {
      const wrap = fields.createDiv({ cls: "brewin-fitness-field" });
      wrap.createEl("label", { text: label });
      const inp = wrap.createEl("input", { type: "text", placeholder });
      if (value != null) inp.value = value;
      inp.addEventListener("input", () => set(inp.value.trim() === "" ? null : inp.value.trim()));
    };

    numField("Sets", row.targetSets, (n) => (row.targetSets = n));
    if (type === "weighted-reps") {
      textField("Reps", row.targetReps, (s) => (row.targetReps = s), "5 or 8-12");
      numField("Weight", row.targetWeight, (n) => (row.targetWeight = n), "0.5");
      numField("RPE", row.targetRpe, (n) => (row.targetRpe = n), "0.5");
      textField("Tempo", row.targetTempo, (s) => (row.targetTempo = s), "3-1-1");
    } else if (type === "bodyweight-reps") {
      textField("Reps", row.targetReps, (s) => (row.targetReps = s), "AMRAP");
      numField("Added kg", row.targetWeight, (n) => (row.targetWeight = n), "0.5");
    } else if (type === "timed-hold") {
      numField("Hold (s)", row.targetDuration, (n) => (row.targetDuration = n));
      numField("Added kg", row.targetWeight, (n) => (row.targetWeight = n), "0.5");
    } else {
      numField("Distance", row.targetDistance, (n) => (row.targetDistance = n), "0.1");
    }
    numField("Rest (s)", row.targetRest, (n) => (row.targetRest = n), "5");

    const ctrl = el.createDiv({ cls: "brewin-fitness-row-ctrl" });
    const move = (delta: number) => {
      const j = index + delta;
      if (j < 0 || j >= this.rows.length) return;
      [this.rows[index], this.rows[j]] = [this.rows[j], this.rows[index]];
      this.renderRows();
    };
    ctrl.createEl("button", { text: "↑", cls: "brewin-fitness-icon" }).addEventListener("click", () => move(-1));
    ctrl.createEl("button", { text: "↓", cls: "brewin-fitness-icon" }).addEventListener("click", () => move(1));
    ctrl.createEl("button", { text: "✕", cls: "brewin-fitness-icon" }).addEventListener("click", () => {
      this.rows.splice(index, 1);
      this.renderRows();
    });
  }

  private async save(): Promise<void> {
    const name = this.name.trim();
    if (!name) {
      new Notice("Routine needs a name");
      return;
    }
    const rows = this.rows.filter((r) => r.exercise);
    if (this.existing) {
      let path = this.existing.path;
      if (name !== this.existing.name) path = await this.plugin.routines.renameRoutine(path, name);
      await this.plugin.routines.updateRoutine({ ...this.existing, path, name, exercises: rows });
    } else {
      await this.plugin.routines.createRoutine(name, rows);
    }
    new Notice(`Routine saved: ${name}`);
    this.onSaved();
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
