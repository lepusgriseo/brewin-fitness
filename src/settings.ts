import { App, PluginSettingTab, Setting } from "obsidian";
import type BrewinFitnessPlugin from "./main";

export interface BrewinFitnessSettings {
  plansFolder: string;
  routinesFolder: string;
  exercisesFolder: string;
  sessionsFolder: string;
  sessionsArchiveFolder: string;
  /** Where the `garmin-sync` script writes activity notes; also the New-activity modal's target. */
  activitiesFolder: string;
  /** Daily-notes folder — where "Log today's wellness" writes frontmatter metrics. */
  dayNotesFolder: string;
  hubNote: string;
  /** Path of the plan note currently driving the weekday schedule (or "" for none). */
  activePlanPath: string;
  weightUnit: "kg" | "lb";
  distanceUnit: "km" | "mi";
  /** 0 = Sunday, 1 = Monday. */
  firstDayOfWeek: number;
  /** Weeks of history shown by default in progression charts. */
  chartWeeks: number;
  muscleGroups: string[];
  equipment: string[];
  exerciseTypes: string[];

  // ── Cross-plugin backlog ───────────────────────────────────────────────────
  /** Where the shared backlog notes (this plugin's own + the sibling Brewin plugins') live. */
  accountabilityFolder: string;
  /** Trailing days considered when counting missed sessions for the backlog signal. */
  backlogWindowDays: number;
}

export const DEFAULT_SETTINGS: BrewinFitnessSettings = {
  plansFolder: "00_Systems/Fitness/Plans",
  routinesFolder: "00_Systems/Fitness/Routines",
  exercisesFolder: "00_Systems/Fitness/Exercises",
  sessionsFolder: "00_Systems/Fitness/Sessions",
  sessionsArchiveFolder: "00_Systems/Fitness/Sessions/Archived",
  activitiesFolder: "00_Systems/Fitness/Activities",
  dayNotesFolder: "00_Systems/Calendar/Periodic/Days",
  hubNote: "Brewin Fitness",
  activePlanPath: "",
  weightUnit: "kg",
  distanceUnit: "km",
  firstDayOfWeek: 1,
  chartWeeks: 26,
  muscleGroups: [
    "Chest",
    "Back",
    "Shoulders",
    "Biceps",
    "Triceps",
    "Quads",
    "Hamstrings",
    "Glutes",
    "Calves",
    "Abs",
    "Forearms",
    "Full Body",
    "Cardio",
  ],
  equipment: ["Barbell", "Dumbbell", "Machine", "Cable", "Bodyweight", "Kettlebell", "Band", "Cardio Machine"],
  exerciseTypes: ["Strength", "Calisthenics", "Cardio", "Mobility", "Warmup"],
  accountabilityFolder: "00_Systems/Accountability",
  backlogWindowDays: 7,
};

export class BrewinFitnessSettingTab extends PluginSettingTab {
  plugin: BrewinFitnessPlugin;

  constructor(app: App, plugin: BrewinFitnessPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "Brewin Fitness" });

    const folder = (name: string, desc: string, key: keyof BrewinFitnessSettings) =>
      new Setting(containerEl)
        .setName(name)
        .setDesc(desc)
        .addText((t) =>
          t.setValue(String(this.plugin.settings[key])).onChange(async (v) => {
            (this.plugin.settings[key] as unknown as string) = v.trim();
            await this.plugin.saveSettings();
          })
        );

    folder("Plans folder", "Where plan notes are created.", "plansFolder");
    folder("Routines folder", "Where routine (workout-day) notes live.", "routinesFolder");
    folder("Exercises folder", "Where exercise catalog notes live.", "exercisesFolder");
    folder("Sessions folder", "Where logged session notes are created.", "sessionsFolder");
    folder("Sessions archive folder", "Where 'Archive old sessions' moves past sessions.", "sessionsArchiveFolder");
    folder("Activities folder", "Where Garmin activity notes live (garmin-sync + the New-activity modal).", "activitiesFolder");
    folder("Daily-notes folder", "Where 'Log today's wellness' writes frontmatter metrics.", "dayNotesFolder");
    folder("Hub note", "Note linked as 'up' in generated notes.", "hubNote");

    new Setting(containerEl)
      .setName("Weight unit")
      .addDropdown((d) =>
        d
          .addOption("kg", "kg")
          .addOption("lb", "lb")
          .setValue(this.plugin.settings.weightUnit)
          .onChange(async (v) => {
            this.plugin.settings.weightUnit = v as "kg" | "lb";
            await this.plugin.saveSettings();
            this.plugin.refreshViews();
          })
      );

    new Setting(containerEl)
      .setName("Distance unit")
      .addDropdown((d) =>
        d
          .addOption("km", "km")
          .addOption("mi", "mi")
          .setValue(this.plugin.settings.distanceUnit)
          .onChange(async (v) => {
            this.plugin.settings.distanceUnit = v as "km" | "mi";
            await this.plugin.saveSettings();
            this.plugin.refreshViews();
          })
      );

    new Setting(containerEl)
      .setName("First day of week")
      .addDropdown((d) =>
        d
          .addOption("1", "Monday")
          .addOption("0", "Sunday")
          .setValue(String(this.plugin.settings.firstDayOfWeek))
          .onChange(async (v) => {
            this.plugin.settings.firstDayOfWeek = Number(v);
            await this.plugin.saveSettings();
            this.plugin.refreshViews();
          })
      );

    new Setting(containerEl)
      .setName("Chart history (weeks)")
      .setDesc("How far back progression charts look by default.")
      .addText((t) =>
        t.setValue(String(this.plugin.settings.chartWeeks)).onChange(async (v) => {
          this.plugin.settings.chartWeeks = Math.max(4, Number(v) || 26);
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      );

    const list = (name: string, desc: string, key: "muscleGroups" | "equipment" | "exerciseTypes") =>
      new Setting(containerEl)
        .setName(name)
        .setDesc(desc)
        .addTextArea((t) =>
          t.setValue(this.plugin.settings[key].join(", ")).onChange(async (v) => {
            this.plugin.settings[key] = v
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean);
            await this.plugin.saveSettings();
          })
        );

    containerEl.createEl("h3", { text: "Catalog vocabularies" });
    list("Muscle groups", "Offered in the exercise editor.", "muscleGroups");
    list("Equipment", "Offered in the exercise editor.", "equipment");
    list("Exercise types", "Offered in the exercise editor.", "exerciseTypes");

    containerEl.createEl("h3", { text: "Cross-plugin backlog" });
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text:
        "Writes a small note reporting missed sessions over a trailing window, so Brewin " +
        "Planner's digest and Brewin Habits' reward gate can read it.",
    });
    folder("Accountability folder", "Where the shared backlog notes live.", "accountabilityFolder");
    new Setting(containerEl)
      .setName("Backlog window (days)")
      .setDesc("How many trailing days count toward the missed-sessions backlog signal.")
      .addText((t) =>
        t.setValue(String(this.plugin.settings.backlogWindowDays)).onChange(async (v) => {
          const n = Number(v);
          this.plugin.settings.backlogWindowDays = Number.isFinite(n) && n >= 1 && n <= 90 ? Math.round(n) : 7;
          await this.plugin.saveSettings();
        })
      );
  }
}
