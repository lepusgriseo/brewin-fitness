import { iconBtn } from "./bar";
import { App, Modal, Notice, setIcon } from "obsidian";
import { ExercisePicker } from "./exercisePicker";
import type BrewinFitnessPlugin from "./main";
import { ExerciseModal } from "./exerciseModal";
import { LadderModal } from "./ladderModal";
import { MeasurementType, Routine, RoutineExercise } from "./types";
import { runAsync } from "./runAsync";
import { PRESETS, resolvePreset } from "./presets";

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

  /**
   * A new routine can start from a preset: its rows are filled with the library's own exercises (the
   * first of each slot's names that exists), and slots with none are named so they can be added.
   */
  private renderPresets(parent: HTMLElement, nameInput: HTMLInputElement): void {
    const box = parent.createDiv({ cls: "brewin-fitness-presets" });
    box.createDiv({ cls: "brewin-fitness-presets-label", text: "Start from a preset" });
    const chips = box.createDiv({ cls: "brewin-fitness-presets-row" });
    const about = box.createDiv({ cls: "brewin-fitness-hint" });
    about.setText("Or build it row by row below.");
    const library = this.plugin.exercises.getExercises().map((e) => e.name);
    for (const preset of PRESETS) {
      const b = chips.createEl("button", { cls: "brewin-fitness-preset-chip", text: preset.name });
      b.addEventListener("click", () => {
        const { rows, missing } = resolvePreset(preset, library);
        if (!rows.length) {
          about.setText(`None of ${preset.name}'s exercises are in your library yet. Add them with New exercise.`);
          return;
        }
        this.rows = rows;
        if (!this.name.trim() || PRESETS.some((p) => p.name === this.name)) {
          this.name = preset.name;
          nameInput.value = preset.name;
        }
        chips.querySelectorAll("button").forEach((x) => x.toggleClass("is-on", x === b));
        about.setText(preset.about + (missing.length ? ` Not in your library, so left out: ${missing.join(", ")}.` : ""));
        this.renderRows();
      });
    }
  }

  onOpen(): void {
    this.modalEl.addClass("brewin-fitness-window");
    const { contentEl } = this;
    contentEl.addClass("brewin-fitness-modal-wide");
    contentEl.createEl("h3", { text: this.existing ? "Edit routine" : "New routine" });

    const nameInput = contentEl.createEl("input", { type: "text", cls: "brewin-fitness-title", placeholder: "Routine name (e.g. Heavy Upper A)" });
    nameInput.value = this.name;
    nameInput.addEventListener("input", () => (this.name = nameInput.value));

    if (!this.existing) this.renderPresets(contentEl, nameInput);

    this.rowsEl = contentEl.createDiv({ cls: "brewin-fitness-rows" });
    this.renderRows();

    const addBar = contentEl.createDiv({ cls: "brewin-fitness-addbar" });
    addBar.createEl("button", { text: "Add an exercise" }).addEventListener("click", () => {
      this.rows.push(blankRow(this.firstExerciseName()));
      this.renderRows();
    });
    addBar.createEl("button", { text: "New exercise…" }).addEventListener("click", () => {
      new ExerciseModal(this.app, this.plugin.exercises, this.plugin.settings, () => this.renderRows()).open();
    });

    const btns = contentEl.createDiv({ cls: "brewin-fitness-buttons" });
    btns.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    btns.createEl("button", { text: this.existing ? "Save" : "Create", cls: "mod-cta" }).addEventListener("click", () => runAsync(async () => this.save()));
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
      this.rowsEl.createDiv({ cls: "brewin-fitness-hint", text: "No exercises yet. Make one with New exercise… first." });
      return;
    }
    this.rows.forEach((row, i) => this.renderRow(row, i, catalog.map((e) => e.name)));
  }

  private renderRow(row: RoutineExercise, index: number, names: string[]): void {
    const el = this.rowsEl.createDiv({ cls: "brewin-fitness-row" });

    // A search, not a 130-entry dropdown — the dropdown meant scrolling a wheel on a phone.
    if (!names.includes(row.exercise)) row.exercise = names[0];
    const pick = el.createEl("button", { cls: "brewin-fitness-row-ex brewin-fitness-picker-btn" });
    pick.createSpan({ text: row.exercise });
    setIcon(pick.createSpan(), "search");
    pick.addEventListener("click", () =>
      new ExercisePicker(this.app, this.plugin.exercisesByRecency(), (ex) => {
        row.exercise = ex.name;
        this.renderRows(); // measurement type may change which fields show
      }, undefined, this.plugin.kitChoice()).open()
    );

    const type = this.measurementOf(row.exercise);
    const fields = el.createDiv({ cls: "brewin-fitness-row-fields" });

    const numField = (label: string, value: number | null, set: (n: number | null) => void) => {
      const wrap = fields.createDiv({ cls: "brewin-fitness-field" });
      wrap.createEl("label", { text: label });
      const inp = wrap.createEl("input", { type: "text", attr: { inputmode: "decimal" } });
      if (value != null) inp.value = String(value);
      inp.addEventListener("input", () => set(numberIn(inp.value)));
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
      numField("Weight", row.targetWeight, (n) => (row.targetWeight = n));
      numField("RPE", row.targetRpe, (n) => (row.targetRpe = n));
      textField("Tempo", row.targetTempo, (s) => (row.targetTempo = s), "3-1-1");
    } else if (type === "bodyweight-reps") {
      textField("Reps", row.targetReps, (s) => (row.targetReps = s), "AMRAP");
      numField("Added kg", row.targetWeight, (n) => (row.targetWeight = n));
    } else if (type === "timed-hold") {
      numField("Hold (s)", row.targetDuration, (n) => (row.targetDuration = n));
      numField("Added kg", row.targetWeight, (n) => (row.targetWeight = n));
      textField("Note", row.targetReps, (s) => (row.targetReps = s), "max hold");
    } else {
      // A fixed distance makes the run's time the score; leave it empty for a ruck, where distance is.
      numField("Fixed distance", row.targetDistance, (n) => (row.targetDistance = n));
      textField("Note", row.targetReps, (s) => (row.targetReps = s), "40–60 min brisk");
    }
    numField("Rest (s)", row.targetRest, (n) => (row.targetRest = n));

    // A ladder of harder variations for this slot; the button says how many steps it has. It sits
    // with the fields, which wrap, so on a phone it takes a line of its own rather than pushing
    // the row's ↑ ↓ ✕ off the edge.
    const steps = row.ladder?.length ?? 0;
    const ladder = fields.createEl("button", { cls: "brewin-fitness-ladder-btn" + (steps ? " is-on" : "") });
    setIcon(ladder.createSpan(), "trending-up");
    ladder.createSpan({ text: steps ? `Ladder · ${steps} steps` : "Add a ladder" });
    ladder.addEventListener("click", () => new LadderModal(this.app, this.plugin, row, () => this.renderRows()).open());

    const ctrl = el.createDiv({ cls: "brewin-fitness-row-ctrl" });
    const move = (delta: number) => {
      const j = index + delta;
      if (j < 0 || j >= this.rows.length) return;
      [this.rows[index], this.rows[j]] = [this.rows[j], this.rows[index]];
      this.renderRows();
    };
    iconBtn(ctrl, "arrow-up", `Move up: ${row.exercise}`, () => move(-1), "brewin-fitness-row-btn");
    iconBtn(ctrl, "arrow-down", `Move down: ${row.exercise}`, () => move(1), "brewin-fitness-row-btn");
    iconBtn(ctrl, "x", `Take out: ${row.exercise}`, () => {
      this.rows.splice(index, 1);
      this.renderRows();
    }, "brewin-fitness-row-btn");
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

/** A number typed with a dot or a comma; empty or not a number is none. */
function numberIn(text: string): number | null {
  const n = Number(text.trim().replace(",", "."));
  return text.trim() === "" || !Number.isFinite(n) ? null : n;
}
