import { App, Modal, Notice, Setting } from "obsidian";
import { ActivityStore } from "./activityStore";
import { ACTIVITY_LABELS, NewActivityFields } from "./activity";
import { todayISO } from "./dates";
import { runAsync } from "./runAsync";

/** Common Garmin activity types offered in the dropdown (typeKey -> label). */
const TYPE_OPTIONS: [string, string][] = [
  ["running", "Run"],
  ["walking", "Walk"],
  ["hiking", "Hike"],
  ["cycling", "Ride"],
  ["indoor_cycling", "Indoor Ride"],
  ["strength_training", "Strength"],
  ["indoor_cardio", "Cardio"],
  ["hiit", "HIIT"],
  ["yoga", "Yoga"],
  ["lap_swimming", "Swim"],
  ["rowing", "Row"],
];

/**
 * Log an activity by hand — the fallback for when `garmin-sync` can't reach Garmin.
 * Writes a note in exactly the same `garmin-activity` schema, tagged `source: manual`.
 */
export class ActivityModal extends Modal {
  private f: NewActivityFields = {
    date: todayISO(),
    typeKey: "running",
    title: "",
    durationMin: null,
    distanceKm: null,
    avgHr: null,
    maxHr: null,
    calories: null,
    elevationGainM: null,
    aerobicTe: null,
    note: "",
  };

  constructor(app: App, private store: ActivityStore, private onSaved: () => void) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("brewin-fitness-window");
    const { contentEl } = this;
    contentEl.createEl("h3", { text: "New activity" });
    contentEl.createEl("p", {
      cls: "setting-item-description",
      text: "For when Garmin is unreachable. Same fields the sync writes.",
    });

    const num = (name: string, key: keyof NewActivityFields, placeholder = "") =>
      new Setting(contentEl).setName(name).addText((t) => {
        t.inputEl.inputMode = "decimal";
        t.setPlaceholder(placeholder).onChange((v) => {
          (this.f[key] as number | null) = numberIn(v);
        });
      });

    new Setting(contentEl).setName("Date").addText((t) => {
      t.inputEl.type = "date";
      t.setValue(this.f.date).onChange((v) => (this.f.date = v || todayISO()));
    });

    new Setting(contentEl).setName("Type").addDropdown((d) => {
      TYPE_OPTIONS.forEach(([k, label]) => {
        d.addOption(k, label);
      });
      d.setValue(this.f.typeKey).onChange((v) => (this.f.typeKey = v));
    });

    new Setting(contentEl).setName("Title").addText((t) =>
      t.setPlaceholder("optional, e.g. Lunch run").onChange((v) => (this.f.title = v)),
    );

    num("Duration (min)", "durationMin", "e.g. 32");
    num("Distance (km)", "distanceKm", "e.g. 5.2");
    num("Avg HR", "avgHr");
    num("Max HR", "maxHr");
    num("Calories", "calories");
    num("Elevation gain (m)", "elevationGainM");
    num("Aerobic training effect", "aerobicTe", "0–5");

    new Setting(contentEl).setName("Note").addTextArea((t) =>
      t.setPlaceholder("optional — how it felt, route, …").onChange((v) => (this.f.note = v)),
    );

    const btns = contentEl.createDiv({ cls: "brewin-fitness-buttons" });
    btns.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    btns.createEl("button", { text: "Create", cls: "mod-cta" }).addEventListener("click", () => runAsync(async () => this.save()));
  }

  private async save(): Promise<void> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.f.date)) {
      new Notice("Pick a valid date");
      return;
    }
    if (this.f.durationMin == null && this.f.distanceKm == null) {
      new Notice("Give at least a duration or a distance");
      return;
    }
    const file = await this.store.createManual(this.f);
    new Notice(`Logged: ${(ACTIVITY_LABELS[this.f.typeKey] ?? this.f.typeKey)} · ${this.f.date}`);
    this.onSaved();
    this.close();
    void this.app.workspace.getLeaf(false).openFile(file);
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
