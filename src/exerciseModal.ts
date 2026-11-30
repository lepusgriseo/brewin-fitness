import { App, Modal, Notice, Setting } from "obsidian";
import { ExerciseStore } from "./exerciseStore";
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
  }

  onOpen(): void {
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
      d.setValue(this.exerciseType).onChange((v) => (this.exerciseType = v));
    });

    const btns = contentEl.createDiv({ cls: "brewin-fitness-buttons" });
    btns.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    btns.createEl("button", { text: this.existing ? "Save" : "Create", cls: "mod-cta" }).addEventListener("click", () => runAsync(async () => this.save()));
  }

  private async save(): Promise<void> {
    const name = this.name.trim();
    if (!name) {
      new Notice("Exercise needs a name");
      return;
    }
    const secondaryMuscles = this.secondary.split(",").map((s) => s.trim()).filter(Boolean);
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
