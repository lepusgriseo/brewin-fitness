import { App, Modal, Notice, Setting } from "obsidian";
import { ExerciseStore } from "./exerciseStore";
import { isStretch } from "./exercise";
import { BrewinFitnessSettings } from "./settings";
import { Exercise, MeasurementType } from "./types";
import { runAsync } from "./runAsync";

const MEASUREMENT_LABELS: Record<MeasurementType, string> = {
  "weighted-reps": "Weighted (reps × weight)",
  "bodyweight-reps": "Bodyweight (reps)",
  "timed-hold": "Timed hold (seconds)",
  "cardio-distance": "Cardio (distance + time)",
};

/** Create or edit an exercise catalog entry. */
export class ExerciseModal extends Modal {
  private name: string;
  private measurementType: MeasurementType;
  private muscleGroup: string;
  private secondary: string;
  private equipment: string;
  private mechanics: Exercise["mechanics"];
  private exerciseType: string;
  private perSide: boolean;
  private media: string;
  private holdSec: number | null;
  /** The stretch-only rows (each side, hold), redrawn when the type changes. */
  private stretchEl: HTMLElement | null = null;

  constructor(
    app: App,
    private store: ExerciseStore,
    private settings: BrewinFitnessSettings,
    private onSaved: (name: string) => void,
    private existing?: Exercise
  ) {
    super(app);
    this.name = existing?.name ?? "";
    this.measurementType = existing?.measurementType ?? "weighted-reps";
    this.muscleGroup = existing?.muscleGroup ?? settings.muscleGroups[0] ?? "";
    this.secondary = (existing?.secondaryMuscles ?? []).join(", ");
    this.equipment = existing?.equipment ?? settings.equipment[0] ?? "";
    this.mechanics = existing?.mechanics ?? "compound";
    this.exerciseType = existing?.exerciseType ?? settings.exerciseTypes[0] ?? "";
    this.perSide = existing?.perSide ?? false;
    this.media = (existing?.media ?? []).join("\n");
    this.holdSec = existing?.holdSec ?? null;
  }

  onOpen(): void {
    this.modalEl.addClass("brewin-fitness-window");
    const { contentEl } = this;
    contentEl.createEl("h3", { text: this.existing ? "Edit exercise" : "New exercise" });

    const nameInput = contentEl.createEl("input", { type: "text", cls: "brewin-fitness-title", placeholder: "Exercise name (e.g. Barbell Back Squat)" });
    nameInput.value = this.name;
    nameInput.addEventListener("input", () => (this.name = nameInput.value));
    window.setTimeout(() => nameInput.focus(), 0);

    new Setting(contentEl).setName("Measurement").setDesc("Decides what a logged set records.").addDropdown((d) => {
      (Object.keys(MEASUREMENT_LABELS) as MeasurementType[]).forEach((k) => {
        d.addOption(k, MEASUREMENT_LABELS[k]);
      });
      d.setValue(this.measurementType).onChange((v) => (this.measurementType = v as MeasurementType));
    });

    new Setting(contentEl).setName("Primary muscle").addDropdown((d) => {
      this.settings.muscleGroups.forEach((m) => {
        d.addOption(m, m);
      });
      if (this.muscleGroup && !this.settings.muscleGroups.includes(this.muscleGroup)) d.addOption(this.muscleGroup, this.muscleGroup);
      d.setValue(this.muscleGroup).onChange((v) => (this.muscleGroup = v));
    });

    new Setting(contentEl).setName("Secondary muscles").setDesc("Comma-separated.").addText((t) =>
      t.setValue(this.secondary).onChange((v) => (this.secondary = v))
    );

    new Setting(contentEl).setName("Equipment").addDropdown((d) => {
      this.settings.equipment.forEach((e) => {
        d.addOption(e, e);
      });
      if (this.equipment && !this.settings.equipment.includes(this.equipment)) d.addOption(this.equipment, this.equipment);
      d.setValue(this.equipment).onChange((v) => (this.equipment = v));
    });

    new Setting(contentEl).setName("Mechanics").addDropdown((d) =>
      d
        .addOption("compound", "Compound")
        .addOption("isolation", "Isolation")
        .setValue(this.mechanics ?? "compound")
        .onChange((v) => (this.mechanics = v as Exercise["mechanics"]))
    );

    new Setting(contentEl).setName("Type").addDropdown((d) => {
      this.settings.exerciseTypes.forEach((e) => {
        d.addOption(e, e);
      });
      if (this.exerciseType && !this.settings.exerciseTypes.includes(this.exerciseType)) d.addOption(this.exerciseType, this.exerciseType);
      d.setValue(this.exerciseType).onChange((v) => {
        this.exerciseType = v;
        this.drawStretch();
      });
    });

    this.stretchEl = contentEl.createDiv();
    this.drawStretch();

    new Setting(contentEl)
      .setName("Pictures and links")
      .setDesc("One per line: a picture or GIF in the vault ([[Push-up.gif]]) is shown in the logger and the cool-down; a web address is a link to open.")
      .addTextArea((t) => {
        t.setPlaceholder("[[Push-up.gif]]\nhttps://…");
        t.setValue(this.media).onChange((v) => (this.media = v));
      });

    const btns = contentEl.createDiv({ cls: "brewin-fitness-buttons" });
    btns.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    btns.createEl("button", { text: this.existing ? "Save" : "Create", cls: "mod-cta" }).addEventListener("click", () => runAsync(async () => this.save()));
  }

  /** A stretch says how long it is held and whether each side is held in turn; nothing else does. */
  private drawStretch(): void {
    const el = this.stretchEl;
    if (!el) return;
    el.empty();
    if (!isStretch({ exerciseType: this.exerciseType })) return;
    new Setting(el)
      .setName("Each side")
      .setDesc("Held on the left, then the right, in a cool-down.")
      .addToggle((t) => t.setValue(this.perSide).onChange((v) => (this.perSide = v)));
    new Setting(el)
      .setName("Hold (seconds)")
      .setDesc(`Per side. Blank: the cool-down's default hold (${this.settings.stretchHoldSec} s).`)
      .addText((t) => {
        t.inputEl.inputMode = "numeric";
        t.setValue(this.holdSec != null ? String(this.holdSec) : "").onChange((v) => {
          const n = Number(v.trim());
          this.holdSec = v.trim() && Number.isFinite(n) && n > 0 ? Math.round(n) : null;
        });
      });
  }

  private async save(): Promise<void> {
    const name = this.name.trim();
    if (!name) {
      new Notice("Exercise needs a name");
      return;
    }
    const secondaryMuscles = this.secondary.split(",").map((s) => s.trim()).filter(Boolean);
    // Only a stretch keeps these; changing the type away from Stretch clears them.
    const stretch = isStretch({ exerciseType: this.exerciseType });
    const perSide = stretch && this.perSide;
    const holdSec = stretch ? this.holdSec : null;
    const media = this.media.split("\n").map((x) => x.trim()).filter(Boolean);
    if (this.existing) {
      let path = this.existing.path;
      if (name !== this.existing.name) path = await this.store.renameExercise(path, name);
      await this.store.updateExercise({
        ...this.existing,
        path,
        name,
        measurementType: this.measurementType,
        muscleGroup: this.muscleGroup,
        secondaryMuscles,
        equipment: this.equipment,
        mechanics: this.mechanics,
        exerciseType: this.exerciseType,
        perSide,
        holdSec,
        media,
      });
    } else {
      await this.store.createExercise({
        name,
        measurementType: this.measurementType,
        muscleGroup: this.muscleGroup,
        secondaryMuscles,
        equipment: this.equipment,
        mechanics: this.mechanics,
        exerciseType: this.exerciseType,
        perSide,
        holdSec,
        media,
      });
    }
    new Notice(`Exercise saved: ${name}`);
    this.onSaved(name);
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
