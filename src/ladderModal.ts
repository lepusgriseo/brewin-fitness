import { App, Modal, setIcon } from "obsidian";
import { ExercisePicker } from "./exercisePicker";
import { sameLink } from "./links";
import type BrewinFitnessPlugin from "./main";
import { RoutineExercise } from "./types";

/**
 * Edit one routine slot's ladder: the variations it climbs, easiest first. Tapping a step makes it
 * the one the slot is on now. Changes land on the routine dialog's copy of the row and are saved
 * with the routine, like every other field there.
 */
export class LadderModal extends Modal {
  private rungs: string[];
  private current: string;
  private listEl!: HTMLElement;

  constructor(app: App, private plugin: BrewinFitnessPlugin, private row: RoutineExercise, private onDone: () => void) {
    super(app);
    this.rungs = [...(row.ladder ?? [])];
    this.current = row.exercise;
    // A slot with no ladder yet starts one with the exercise it already has.
    if (!this.rungs.length && row.exercise) this.rungs = [row.exercise];
  }

  onOpen(): void {
    this.modalEl.addClass("brewin-fitness-window");
    const { contentEl } = this;
    contentEl.addClass("brewin-fitness-ladder-modal");
    contentEl.createEl("h3", { text: "Ladder" });
    contentEl.createDiv({
      cls: "brewin-fitness-hint",
      text: "Variations from easiest to hardest. Clear the top of the rep range (or the hold) on every set two sessions running, and the dashboard offers the next step. Tap a step to put the slot on it.",
    });
    this.listEl = contentEl.createDiv({ cls: "brewin-fitness-ladder-list" });
    this.draw();

    const add = contentEl.createEl("button", { cls: "brewin-fitness-ladder-add" });
    setIcon(add.createSpan(), "plus");
    add.createSpan({ text: "Add step" });
    add.addEventListener("click", () =>
      new ExercisePicker(this.app, this.plugin.exercisesByRecency(), (ex) => {
        if (!this.rungs.some((r) => sameLink(r, ex.name))) this.rungs.push(ex.name);
        this.draw();
      }, undefined, this.plugin.kitChoice()).open()
    );

    const btns = contentEl.createDiv({ cls: "brewin-fitness-buttons" });
    btns.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    btns.createEl("button", { text: "Done", cls: "mod-cta" }).addEventListener("click", () => {
      // One step is no ladder; none leaves the slot as an ordinary one.
      this.row.ladder = this.rungs.length > 1 ? [...this.rungs] : undefined;
      if (this.current) this.row.exercise = this.current;
      this.onDone();
      this.close();
    });
  }

  private draw(): void {
    this.listEl.empty();
    this.rungs.forEach((rung, i) => {
      const on = sameLink(rung, this.current);
      const item = this.listEl.createDiv({ cls: "brewin-fitness-ladder-item" + (on ? " is-current" : "") });
      const pick = item.createEl("button", { cls: "brewin-fitness-ladder-pick" });
      pick.createSpan({ cls: "brewin-fitness-ladder-num", text: String(i + 1) });
      pick.createSpan({ cls: "brewin-fitness-ladder-rung", text: rung });
      if (on) pick.createSpan({ cls: "brewin-fitness-ladder-now", text: "now" });
      pick.setAttr("aria-pressed", String(on));
      pick.setAttr("aria-label", `${rung}${on ? ", the current step" : ", make this the current step"}`);
      pick.addEventListener("click", () => {
        this.current = rung;
        this.draw();
      });
      const ctrl = item.createDiv({ cls: "brewin-fitness-row-ctrl" });
      const icon = (name: string, label: string, run: () => void) => {
        const b = ctrl.createEl("button", { cls: "clickable-icon brewin-fitness-ladder-ctrl" });
        setIcon(b, name);
        b.setAttr("aria-label", label);
        b.addEventListener("click", run);
      };
      icon("arrow-up", `Move ${rung} easier`, () => this.move(i, -1));
      icon("arrow-down", `Move ${rung} harder`, () => this.move(i, 1));
      icon("x", `Remove ${rung}`, () => {
        this.rungs.splice(i, 1);
        if (on) this.current = this.rungs[Math.min(i, this.rungs.length - 1)] ?? this.current;
        this.draw();
      });
    });
  }

  private move(i: number, delta: number): void {
    const j = i + delta;
    if (j < 0 || j >= this.rungs.length) return;
    [this.rungs[i], this.rungs[j]] = [this.rungs[j], this.rungs[i]];
    this.draw();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
