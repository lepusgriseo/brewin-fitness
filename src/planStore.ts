import { App, TFile } from "obsidian";
import { BrewinFitnessSettings } from "./settings";
import { applyPlanToFrontmatter, PLAN_TAG, planFromFrontmatter, scheduleToObject } from "./plan";
import { isRestDay, routineForDate, slotsForDate } from "./schedule";
import { todayISO } from "./dates";
import { collectTags, ensureFolder, fileByPath, filesInFolder, renameNote, trashNote, uniquePath } from "./storeUtils";
import { Plan, PlanSchedule, ScheduleValue } from "./types";

/** Reads and mutates plan notes. The active plan is tracked in settings, not frontmatter. */
export class PlanStore {
  constructor(private app: App, private settings: BrewinFitnessSettings) {}

  getPlans(): Plan[] {
    const out: Plan[] = [];
    for (const file of filesInFolder(this.app, this.settings.plansFolder)) {
      const cache = this.app.metadataCache.getFileCache(file);
      const fm = (cache?.frontmatter ?? {}) as Record<string, unknown>;
      if (!collectTags(fm, cache).includes(PLAN_TAG)) continue;
      out.push(planFromFrontmatter(fm, file.path, file.basename));
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  getByPath(path: string): Plan | null {
    return this.getPlans().find((p) => p.path === path) ?? null;
  }

  /** The plan currently driving the schedule, or null. */
  getActivePlan(): Plan | null {
    const path = this.settings.activePlanPath;
    if (!path) return null;
    return this.getByPath(path);
  }

  /** Mutates settings in memory; the caller is responsible for persisting them. */
  setActivePath(path: string): void {
    this.settings.activePlanPath = path;
  }

  /** The scheduled value (routine basename, "rest", or null) for a date under the active plan. */
  scheduledFor(dateISO: string): ScheduleValue {
    return routineForDate(this.getActivePlan(), dateISO);
  }

  /** Every routine scheduled on a date, in training order. */
  slotsFor(dateISO: string): string[] {
    return slotsForDate(this.getActivePlan(), dateISO);
  }

  isRestDay(dateISO: string): boolean {
    return isRestDay(this.getActivePlan(), dateISO);
  }

  async createPlan(name: string, schedule: PlanSchedule): Promise<TFile> {
    await ensureFolder(this.app, this.settings.plansFolder);
    const path = uniquePath(this.app, this.settings.plansFolder, name, "Plan");
    const today = todayISO();
    const sched = scheduleToObject(schedule);
    const lines = ["---", `up: "[[${this.settings.hubNote}]]"`, "tags:", `  - ${PLAN_TAG}`, "schedule:"];
    for (const day of Object.keys(sched)) lines.push(`  ${day}: ${sched[day] ? `"${sched[day]}"` : '""'}`);
    lines.push(`created: ${today}`, `modified: ${today}`, "---", "", `# ${name}`, "");
    return this.app.vault.create(path, lines.join("\n"));
  }

  async updatePlan(plan: Plan): Promise<void> {
    const file = fileByPath(this.app, plan.path);
    if (!file) return;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      applyPlanToFrontmatter(fm, plan);
      fm.modified = todayISO();
    });
  }

  /** Rename the note (updates every wikilink referencing it). Keeps the active pointer in sync. */
  async renamePlan(path: string, newName: string): Promise<string> {
    const wasActive = this.settings.activePlanPath === path;
    const newPath = await renameNote(this.app, path, this.settings.plansFolder, newName, "Plan");
    if (wasActive) this.settings.activePlanPath = newPath;
    return newPath;
  }

  /** Trash a plan; clears the active pointer if it was the one deleted. */
  async deletePlan(path: string): Promise<void> {
    await trashNote(this.app, path);
    if (this.settings.activePlanPath === path) this.settings.activePlanPath = "";
  }
}
