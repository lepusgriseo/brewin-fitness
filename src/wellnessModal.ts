import { App, Modal, Notice, Setting } from "obsidian";
import { BrewinFitnessSettings } from "./settings";
import { todayISO } from "./dates";
import { upsertDayMetrics } from "./dayNote";
import { runAsync } from "./runAsync";

/** Frontmatter key -> label. Matches the keys `garmin-sync` writes, so a later
 *  sync overwrites these with the real numbers. */
const FIELDS: [string, string, string?][] = [
  ["steps", "Steps"],
  ["resting_hr", "Resting HR"],
  ["sleep_hours", "Sleep (hours)", "e.g. 7.5"],
  ["sleep_score", "Sleep score", "0–100"],
  ["hrv", "Overnight HRV (ms)"],
  ["body_battery_min", "Body Battery low"],
  ["body_battery_max", "Body Battery high"],
  ["stress_avg", "Avg stress"],
  ["respiration_avg", "Avg respiration"],
  ["spo2_avg", "Avg SpO₂"],
  ["weight_kg", "Weight (kg)", "e.g. 74.3"],
  ["body_fat_pct", "Body fat %"],
];

/**
 * Hand-enter a day's wellness numbers into the daily note's frontmatter — the
 * fallback for when `garmin-sync` can't reach Garmin. Only the fields you fill in
 * are written; the rest of the note is untouched.
 */
/** Weight, body fat and tape measurements, for "Log body measurements". */
export const BODY_FIELDS: [string, string, string?][] = [
  ["weight_kg", "Weight (kg)", "e.g. 74.3"],
  ["body_fat_pct", "Body fat %"],
  ["waist_cm", "Waist (cm)", "at the navel"],
  ["chest_cm", "Chest (cm)"],
  ["hips_cm", "Hips (cm)"],
  ["arm_cm", "Arm (cm)", "flexed"],
  ["thigh_cm", "Thigh (cm)"],
];

export interface WellnessForm {
  title: string;
  intro: (folder: string) => string;
  fields: [string, string, string?][];
}

const WELLNESS_FORM: WellnessForm = {
  title: "Log today's wellness",
  intro: (folder) => `Writes into ${folder}/<date>.md — leave a field blank to skip it. A later Garmin sync overwrites these.`,
  fields: FIELDS,
};

export const BODY_FORM: WellnessForm = {
  title: "Log body measurements",
  intro: (folder) => `Writes into ${folder}/<date>.md — fill in what you measured, leave the rest. Progression → Body charts them beside your training volume.`,
  fields: BODY_FIELDS,
};

export class WellnessModal extends Modal {
  private date = todayISO();
  private values: Record<string, string> = {};

  constructor(app: App, private settings: BrewinFitnessSettings, private onSaved: () => void, private form: WellnessForm = WELLNESS_FORM) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("brewin-fitness-window");
    const { contentEl } = this;
    contentEl.createEl("h3", { text: this.form.title });
    contentEl.createEl("p", {
      cls: "setting-item-description",
      text: this.form.intro(this.settings.dayNotesFolder),
    });

    new Setting(contentEl).setName("Date").addText((t) => {
      t.inputEl.type = "date";
      t.setValue(this.date).onChange((v) => (this.date = v || todayISO()));
    });

    for (const [key, label, placeholder] of this.form.fields) {
      new Setting(contentEl).setName(label).addText((t) => {
        t.inputEl.inputMode = "decimal";
        t.setPlaceholder(placeholder ?? "").onChange((v) => (this.values[key] = v.trim()));
      });
    }

    const btns = contentEl.createDiv({ cls: "brewin-fitness-buttons" });
    btns.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    btns.createEl("button", { text: "Save", cls: "mod-cta" }).addEventListener("click", () => runAsync(async () => this.save()));
  }

  private async save(): Promise<void> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.date)) {
      new Notice("Pick a valid date");
      return;
    }
    const metrics: Record<string, number> = {};
    for (const [key] of this.form.fields) {
      const raw = this.values[key];
      if (raw === undefined || raw === "") continue;
      const n = Number(raw.replace(",", "."));
      if (Number.isFinite(n)) metrics[key] = n;
    }
    if (!Object.keys(metrics).length) {
      new Notice("Nothing to save — fill in at least one field");
      return;
    }
    await upsertDayMetrics(this.app, this.settings.dayNotesFolder, this.date, metrics, this.settings.dayNoteTemplate);
    new Notice(`${this.form === WELLNESS_FORM ? "Wellness" : "Measurements"} saved for ${this.date} (${Object.keys(metrics).length} fields)`);
    this.onSaved();
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
