import { App, Modal, Notice, Setting, TFile } from "obsidian";
import type BrewinFitnessPlugin from "./main";
import { dayList, emptySchedule, WEEKDAYS, WEEKDAY_LABELS } from "./schedule";
import { Plan, PlanSchedule, ScheduleValue, Weekday } from "./types";
import { runAsync } from "./runAsync";

const REST = "__rest__";
const NONE = "__none__";

/** Create or edit a plan: a Monday–Sunday map of routines / rest. */
export class PlanModal extends Modal {
  private name: string;
  private days!: HTMLElement;
  private schedule: PlanSchedule;
  private makeActive: boolean;

  constructor(app: App, private plugin: BrewinFitnessPlugin, private onSaved: () => void, private existing?: Plan) {
    super(app);
    this.name = existing?.name ?? "";
    this.schedule = existing ? { ...existing.schedule } : (emptySchedule());
    this.makeActive = existing ? plugin.settings.activePlanPath === existing.path : true;
  }

  onOpen(): void {
    this.modalEl.addClass("brewin-fitness-window");
    const { contentEl } = this;
    contentEl.createEl("h3", { text: this.existing ? "Edit plan" : "New plan" });

    const nameInput = contentEl.createEl("input", { type: "text", cls: "brewin-fitness-title", placeholder: "Plan name (e.g. 5-Day Upper/Lower)" });
    nameInput.value = this.name;
    nameInput.addEventListener("input", () => (this.name = nameInput.value));

    this.days = contentEl.createDiv();
    this.renderDays();

    new Setting(contentEl)
      .setName("Make this the active plan")
      .setDesc("The active plan drives the dashboard's daily schedule.")
      .addToggle((t) => t.setValue(this.makeActive).onChange((v) => (this.makeActive = v)));

    const btns = contentEl.createDiv({ cls: "brewin-fitness-buttons" });
    btns.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    btns.createEl("button", { text: this.existing ? "Save" : "Create", cls: "mod-cta" }).addEventListener("click", () => runAsync(async () => this.save()));
  }

  /**
   * One row per day, with a dropdown per session plus a spare at the end — so a day grows a second
   * session (a morning PT session and an evening lift) by filling the spare, and loses one by
   * setting it back to "none". Nothing in the UI fixes the number of sessions at two.
   */
  private renderDays(): void {
    const routines = this.plugin.routines.getRoutines();
    this.days.empty();
    for (const day of WEEKDAYS) {
      const slots = dayList(this.schedule[day]).filter((v) => v != null) as ScheduleValue[];
      const setting = new Setting(this.days).setName(WEEKDAY_LABELS[day]);
      if (slots.length > 1) setting.setDesc(`${slots.length} sessions, in order`);

      // The spare slot is the last dropdown; selecting something in it adds a session.
      [...slots, null].forEach((slot, i) => {
        setting.addDropdown((d) => {
          d.addOption(NONE, i < slots.length ? "— remove —" : "＋ add");
          d.addOption(REST, "Rest");
          routines.forEach((r) => {
            d.addOption(r.name, r.name);
          });
          d.setValue(scheduleToOption(slot));
          d.onChange((v) => {
            const next = [...slots];
            const chosen = optionToSchedule(v);
            if (i < slots.length) {
              if (chosen == null) next.splice(i, 1);
              else next[i] = chosen;
            } else if (chosen != null) {
              next.push(chosen);
            }
            this.setDay(day, next);
            this.renderDays();
          });
        });
      });
    }
  }

  private setDay(day: Weekday, slots: ScheduleValue[]): void {
    this.schedule[day] = slots.length === 0 ? null : slots.length === 1 ? slots[0] : slots;
  }

  private async save(): Promise<void> {
    const name = this.name.trim();
    if (!name) {
      new Notice("Plan needs a name");
      return;
    }
    let path = this.existing?.path;
    if (this.existing) {
      path = this.existing.path;
      if (name !== this.existing.name) path = await this.plugin.plans.renamePlan(path, name);
      await this.plugin.plans.updatePlan({ ...this.existing, path, schedule: this.schedule });
    } else {
      const file: TFile = await this.plugin.plans.createPlan(name, this.schedule);
      path = file.path;
    }
    if (this.makeActive && path) {
      this.plugin.plans.setActivePath(path);
      await this.plugin.saveSettings();
    } else if (!this.makeActive && path && this.plugin.settings.activePlanPath === path) {
      this.plugin.plans.setActivePath("");
      await this.plugin.saveSettings();
    }
    new Notice(`Plan saved: ${name}`);
    this.onSaved();
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

function scheduleToOption(v: ScheduleValue): string {
  if (v == null) return NONE;
  if (v === "rest") return REST;
  return v;
}
function optionToSchedule(v: string): ScheduleValue {
  if (v === NONE) return null;
  if (v === REST) return "rest";
  return v;
}
