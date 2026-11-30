import { App, PluginSettingTab, SettingDefinitionItem } from "obsidian";
import { Defs, grouped, heading, note, settingRow } from "./settingDefs";
import type BrewinFitnessPlugin from "./main";
import { WEEKDAYS, WEEKDAY_LABELS } from "./schedule";
import { Weekday } from "./types";
import { runAsync } from "./runAsync";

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
  /** The note a new day note is made from, so one this plugin creates matches every other. */
  dayNoteTemplate: string;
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

  // ── Logging on a phone ─────────────────────────────────────────────────────
  /** Start a rest countdown when a set is ticked. */
  restTimer: boolean;
  /** Rest used when the routine gives no `target_rest` for the exercise. */
  defaultRestSec: number;
  restSound: boolean;
  restVibrate: boolean;
  /** Hold the screen on while a session is open and unfinished. */
  keepScreenOn: boolean;
  /** What one press of a weight stepper adds or removes. */
  weightStep: number;
  /**
   * Desktop only: open the dashboard in the right sidebar instead of a tab. Phones always use the
   * main area — the right sidebar is a drawer there, which is how the dashboard ended up hidden in it.
   */
  dashboardInSidebar: boolean;

  // ── Daily workout ──────────────────────────────────────────────────────────
  /**
   * Path of the routine done every day outside the plan (a calisthenics foundation), or "" for
   * none. Like `activePlanPath`, a setting rather than frontmatter: it is a choice, not a record.
   */
  dailyRoutinePath: string;
  /** The weekdays it is due. Empty reads as every day. Replace the array; never push to it. */
  dailyDays: Weekday[];

  // ── Tally ──────────────────────────────────────────────────────────────────
  /** Exercises with a tally button on the dashboard — e.g. push-ups and squats every hour. */
  tallyExercises: string[];
  /** Waking hours, for the hour strip: a set can fall in [start, end). */
  tallyDayStart: string;
  tallyDayEnd: string;
  /** Show the Tally card on the dashboard (and a command per pinned exercise). The pins are kept when off. */
  tallyCard: boolean;

  // ── Cool-down ──────────────────────────────────────────────────────────────
  /** Offer a guided cool-down of stretches when a workout is finished. */
  cooldownOffer: boolean;
  /** Roughly how long a cool-down lasts. */
  cooldownMinutes: number;
  /** Hold for a stretch whose note gives no `hold_seconds`. */
  stretchHoldSec: number;
  /** Speak the cues (stretch names, sides) as well as chiming. */
  cooldownVoice: boolean;
}

export const DEFAULT_SETTINGS: BrewinFitnessSettings = {
  plansFolder: "Fitness/Plans",
  routinesFolder: "Fitness/Routines",
  exercisesFolder: "Fitness/Exercises",
  sessionsFolder: "Fitness/Sessions",
  sessionsArchiveFolder: "Fitness/Sessions/Archived",
  activitiesFolder: "Fitness/Activities",
  dayNotesFolder: "Daily notes",
  dayNoteTemplate: "",
  hubNote: "Fitness",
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
  exerciseTypes: ["Strength", "Calisthenics", "Cardio", "Mobility", "Warmup", "Stretch"],
  accountabilityFolder: "Accountability",
  backlogWindowDays: 7,
  restTimer: true,
  defaultRestSec: 90,
  restSound: true,
  restVibrate: true,
  keepScreenOn: true,
  weightStep: 2.5,
  dashboardInSidebar: false,
  dailyRoutinePath: "",
  dailyDays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
  tallyExercises: ["Push-up", "Squat"],
  // Reveille is 06:00 and lights-out 22:00 in the calendar, so those are the waking hours.
  tallyDayStart: "06:00",
  tallyDayEnd: "22:00",
  tallyCard: true,
  cooldownOffer: true,
  cooldownMinutes: 5,
  stretchHoldSec: 30,
  cooldownVoice: true,
};

export class BrewinFitnessSettingTab extends PluginSettingTab {
  plugin: BrewinFitnessPlugin;

  constructor(app: App, plugin: BrewinFitnessPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const defs: Defs = [];

    const folder = (name: string, desc: string, key: keyof BrewinFitnessSettings) =>
      defs.push(settingRow(name, desc, (s) => s.addText((t) =>
          t.setValue(String(this.plugin.settings[key])).onChange(async (v) => {
            (this.plugin.settings[key] as unknown as string) = v.trim();
            await this.plugin.saveSettings();
          })
        )));

    folder("Plans folder", "Where plan notes are created.", "plansFolder");
    folder("Routines folder", "Where routine (workout-day) notes live.", "routinesFolder");
    folder("Exercises folder", "Where exercise catalog notes live.", "exercisesFolder");
    folder("Sessions folder", "Where logged session notes are created.", "sessionsFolder");
    folder("Sessions archive folder", "Where 'Archive old sessions' moves past sessions.", "sessionsArchiveFolder");
    folder("Activities folder", "Where Garmin activity notes live (garmin-sync + the New-activity modal).", "activitiesFolder");
    folder("Daily-notes folder", "Where 'Log today's wellness' writes frontmatter metrics.", "dayNotesFolder");
    folder("Day note template", "A day note 'Log today's wellness' has to create is made from this note (blank: a bare note).", "dayNoteTemplate");
    folder("Hub note", "Note linked as 'up' in generated notes.", "hubNote");

    defs.push(settingRow("Weight unit", undefined, (s) => s.addDropdown((d) =>
        d
          .addOption("kg", "kg")
          .addOption("lb", "lb")
          .setValue(this.plugin.settings.weightUnit)
          .onChange(async (v) => {
            this.plugin.settings.weightUnit = v as "kg" | "lb";
            await this.plugin.saveSettings();
            this.plugin.refreshViews();
          })
      )));

    defs.push(settingRow("Distance unit", undefined, (s) => s.addDropdown((d) =>
        d
          .addOption("km", "km")
          .addOption("mi", "mi")
          .setValue(this.plugin.settings.distanceUnit)
          .onChange(async (v) => {
            this.plugin.settings.distanceUnit = v as "km" | "mi";
            await this.plugin.saveSettings();
            this.plugin.refreshViews();
          })
      )));

    defs.push(settingRow("First day of week", undefined, (s) => s.addDropdown((d) =>
        d
          .addOption("1", "Monday")
          .addOption("0", "Sunday")
          .setValue(String(this.plugin.settings.firstDayOfWeek))
          .onChange(async (v) => {
            this.plugin.settings.firstDayOfWeek = Number(v);
            await this.plugin.saveSettings();
            this.plugin.refreshViews();
          })
      )));

    defs.push(settingRow("Chart history (weeks)", "How far back progression charts look by default.", (s) => s.addText((t) =>
        t.setValue(String(this.plugin.settings.chartWeeks)).onChange(async (v) => {
          this.plugin.settings.chartWeeks = Math.max(4, Number(v) || 26);
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));

    const list = (name: string, desc: string, key: "muscleGroups" | "equipment" | "exerciseTypes") =>
      defs.push(settingRow(name, desc, (s) => s.addTextArea((t) =>
          t.setValue(this.plugin.settings[key].join(", ")).onChange(async (v) => {
            this.plugin.settings[key] = v
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean);
            await this.plugin.saveSettings();
          })
        )));

    defs.push(heading("Logging"));
    const toggle = (name: string, desc: string, key: "restTimer" | "restSound" | "restVibrate" | "keepScreenOn" | "dashboardInSidebar") =>
      defs.push(settingRow(name, desc, (s) => s.addToggle((t) =>
          t.setValue(this.plugin.settings[key]).onChange(async (v) => {
            this.plugin.settings[key] = v;
            await this.plugin.saveSettings();
          })
        )));
    const number = (name: string, desc: string, key: "defaultRestSec" | "weightStep", min: number, max: number) =>
      defs.push(settingRow(name, desc, (s) => s.addText((t) =>
          t.setValue(String(this.plugin.settings[key])).onChange(async (v) => {
            const n = Number(v);
            if (Number.isFinite(n) && n >= min && n <= max) {
              this.plugin.settings[key] = n;
              await this.plugin.saveSettings();
            }
          })
        )));
    toggle("Rest timer", "Start a countdown when you tick a set. Uses the routine's rest for that exercise.", "restTimer");
    number("Default rest (seconds)", "Used when a routine does not say how long to rest.", "defaultRestSec", 10, 900);
    toggle("Rest timer sound", "Three short beeps when the rest is over.", "restSound");
    toggle("Rest timer vibration", "Vibrate when the rest is over, and a light tick when a set is logged. Android only — iOS does not allow it.", "restVibrate");
    toggle("Keep screen on during a session", "Stops the phone locking between sets while an unfinished session is open.", "keepScreenOn");
    number("Weight step", "How much one press of the weight stepper adds or removes.", "weightStep", 0.25, 25);
    toggle("Dashboard in the right sidebar (desktop)", "Phones always open it in the main area.", "dashboardInSidebar");

    defs.push(heading("Daily workout"));
    defs.push(note("A routine done every day outside the plan: a foundation the plan builds on. It has its own card on the dashboard and keeps a streak. A missed day is never a debt: it doesn't count against the plan or go to the backlog."));
    defs.push(settingRow("Routine", "Any routine from the library. Its slots can carry a ladder of harder variations.", (s) => s.addDropdown((d) => {
        d.addOption("", "None");
        for (const r of this.plugin.routines.getRoutines()) d.addOption(r.path, r.name);
        d.setValue(this.plugin.settings.dailyRoutinePath).onChange(async (v) => {
          this.plugin.settings.dailyRoutinePath = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        });
      })));
    defs.push(
      settingRow("Days", "The days it's due. A day off neither counts toward the streak nor breaks it.", (set) => {
      const chips = set.controlEl.createDiv({ cls: "brewin-fitness-day-chips" });
      for (const day of WEEKDAYS) {
        const on = () => this.plugin.settings.dailyDays.includes(day);
        const b = chips.createEl("button", { cls: "brewin-fitness-day-chip", text: WEEKDAY_LABELS[day].slice(0, 3) });
        const paint = () => {
          b.toggleClass("is-on", on());
          b.setAttr("aria-pressed", String(on()));
        };
        paint();
        b.addEventListener("click", () => runAsync(async () => {
          const next = on() ? this.plugin.settings.dailyDays.filter((d) => d !== day) : [...this.plugin.settings.dailyDays, day];
          // A new array every time: loadSettings is a shallow assign, so the default list is shared.
          this.plugin.settings.dailyDays = WEEKDAYS.filter((d) => next.includes(d));
          paint();
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        }));
      }
      })
    );

    defs.push(heading("Tally"));
    defs.push(note("Small sets through the day — ten push-ups every waking hour, say. Pin exercises from the dashboard's Tally card; the hour strip covers your waking hours."));
    const clock = (name: string, key: "tallyDayStart" | "tallyDayEnd") =>
      defs.push(settingRow(name, undefined, (s) => s.addText((t) =>
        t.setPlaceholder("HH:MM").setValue(this.plugin.settings[key]).onChange(async (v) => {
          if (/^\d{1,2}:\d{2}$/.test(v.trim())) {
            this.plugin.settings[key] = v.trim().padStart(5, "0");
            await this.plugin.saveSettings();
            this.plugin.refreshViews();
          }
        })
      )));
    clock("Day starts", "tallyDayStart");
    clock("Day ends", "tallyDayEnd");
    defs.push(settingRow("Show the Tally card", "Off hides the card and the per-exercise tally commands. Your pinned exercises and past tallies are kept.", (s) => s.addToggle((t) =>
      t.setValue(this.plugin.settings.tallyCard).onChange(async (v) => {
        this.plugin.settings.tallyCard = v;
        await this.plugin.saveSettings();
        this.plugin.syncTallyCommands();
        this.plugin.refreshViews();
      })
    )));

    defs.push(heading("Cool-down"));
    defs.push(note("When you finish a workout, a few minutes of stretches for the muscles it worked: a countdown for each hold, a chime and a short gap to change sides, then on to the next by itself. Stretches are exercises of type Stretch; each can say how long it is held and whether each side is held in turn. Sound, vibration and keeping the screen on follow the rest-timer settings above."));
    defs.push(settingRow("Offer a cool-down when I finish", "A card at the top of a finished session. It can always be started from the dashboard.", (s) => s.addToggle((t) =>
      t.setValue(this.plugin.settings.cooldownOffer).onChange(async (v) => {
        this.plugin.settings.cooldownOffer = v;
        await this.plugin.saveSettings();
      })
    )));
    const whole = (name: string, desc: string, key: "cooldownMinutes" | "stretchHoldSec", min: number, max: number) =>
      defs.push(settingRow(name, desc, (s) => s.addText((t) => {
        t.inputEl.inputMode = "numeric";
        t.setValue(String(this.plugin.settings[key])).onChange(async (v) => {
          const n = Math.round(Number(v));
          if (Number.isFinite(n) && n >= min && n <= max) {
            this.plugin.settings[key] = n;
            await this.plugin.saveSettings();
          }
        });
      })));
    whole("Length (minutes)", "Roughly how long a cool-down lasts, from 2 to 20.", "cooldownMinutes", 2, 20);
    whole("Hold (seconds)", "For a stretch whose note gives no hold of its own. Per side, from 10 to 120.", "stretchHoldSec", 10, 120);
    defs.push(settingRow("Speak the cues", "Say each stretch and side out loud, so the phone can stay on the floor.", (s) => s.addToggle((t) =>
      t.setValue(this.plugin.settings.cooldownVoice).onChange(async (v) => {
        this.plugin.settings.cooldownVoice = v;
        await this.plugin.saveSettings();
      })
    )));

    defs.push(heading("Catalog vocabularies"));
    list("Muscle groups", "Offered in the exercise editor.", "muscleGroups");
    list("Equipment", "Offered in the exercise editor.", "equipment");
    list("Exercise types", "Offered in the exercise editor.", "exerciseTypes");

    defs.push(heading("Cross-plugin backlog"));
    defs.push(note("Writes a small note reporting missed sessions over a trailing window, so Brewin " +
        "Planner's digest and Brewin Habits' reward gate can read it."));
    folder("Accountability folder", "Where the shared backlog notes live.", "accountabilityFolder");
    defs.push(settingRow("Backlog window (days)", "How many trailing days count toward the missed-sessions backlog signal.", (s) => s.addText((t) =>
        t.setValue(String(this.plugin.settings.backlogWindowDays)).onChange(async (v) => {
          const n = Number(v);
          this.plugin.settings.backlogWindowDays = Number.isFinite(n) && n >= 1 && n <= 90 ? Math.round(n) : 7;
          await this.plugin.saveSettings();
        })
      )));
    return grouped(defs);
  }
}
