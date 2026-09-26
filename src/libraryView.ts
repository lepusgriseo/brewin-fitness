import { ItemView, WorkspaceLeaf } from "obsidian";
import type BrewinFitnessPlugin from "./main";
import { ExerciseModal } from "./exerciseModal";
import { RoutineModal } from "./routineModal";
import { PlanModal } from "./planModal";
import { ConfirmModal } from "./confirmModal";
import { trainingDaysPerWeek } from "./stats";
import { Exercise } from "./types";

export const FITNESS_LIBRARY_VIEW_TYPE = "brewin-fitness-library";

type Tab = "exercises" | "routines" | "plans";

/** Browse / edit / delete the exercise catalog, routines, and plans. */
export class LibraryView extends ItemView {
  private tab: Tab = "exercises";

  constructor(leaf: WorkspaceLeaf, private plugin: BrewinFitnessPlugin) {
    super(leaf);
  }

  getViewType(): string {
    return FITNESS_LIBRARY_VIEW_TYPE;
  }
  getDisplayText(): string {
    return "Fitness library";
  }
  getIcon(): string {
    return "library";
  }

  async onOpen(): Promise<void> {
    this.render();
  }

  render(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("brewin-fitness-library");

    const tabs = root.createDiv({ cls: "brewin-fitness-tabs" });
    (["exercises", "routines", "plans"] as Tab[]).forEach((t) => {
      const b = tabs.createEl("button", { text: t[0].toUpperCase() + t.slice(1), cls: this.tab === t ? "active" : "" });
      b.addEventListener("click", () => {
        this.tab = t;
        this.render();
      });
    });

    const bar = root.createDiv({ cls: "brewin-fitness-toolbar" });
    const newLabel = this.tab === "exercises" ? "＋ New exercise" : this.tab === "routines" ? "＋ New routine" : "＋ New plan";
    bar.createEl("button", { text: newLabel, cls: "mod-cta" }).addEventListener("click", () => this.openNew());
    bar.createEl("button", { text: "⟳" }).addEventListener("click", () => this.render());

    if (this.tab === "exercises") this.renderExercises(root);
    else if (this.tab === "routines") this.renderRoutines(root);
    else this.renderPlans(root);
  }

  private openNew(): void {
    const done = () => this.plugin.refreshViews();
    if (this.tab === "exercises") new ExerciseModal(this.app, this.plugin.exercises, this.plugin.settings, done).open();
    else if (this.tab === "routines") new RoutineModal(this.app, this.plugin, done).open();
    else new PlanModal(this.app, this.plugin, done).open();
  }

  private renderExercises(root: HTMLElement): void {
    const items = this.plugin.exercises.getExercises();
    if (!items.length) return void root.createDiv({ cls: "brewin-fitness-empty", text: "No exercises yet." });
    const list = root.createDiv({ cls: "brewin-fitness-list" });
    for (const ex of items) {
      const meta = [labelFor(ex), ex.muscleGroup, ex.equipment].filter(Boolean).join(" · ");
      this.row(list, ex.name, meta, ex.path, {
        onEdit: () => new ExerciseModal(this.app, this.plugin.exercises, this.plugin.settings, () => this.plugin.refreshViews(), ex).open(),
        onDelete: () => this.confirmDelete(`exercise "${ex.name}"`, async () => {
          await this.plugin.exercises.deleteExercise(ex.path);
        }),
      });
    }
  }

  private renderRoutines(root: HTMLElement): void {
    const items = this.plugin.routines.getRoutines();
    if (!items.length) return void root.createDiv({ cls: "brewin-fitness-empty", text: "No routines yet." });
    const list = root.createDiv({ cls: "brewin-fitness-list" });
    for (const r of items) {
      const meta = `${r.exercises.length} exercise${r.exercises.length === 1 ? "" : "s"}`;
      this.row(list, r.name, meta, r.path, {
        onEdit: () => new RoutineModal(this.app, this.plugin, () => this.plugin.refreshViews(), r).open(),
        onDelete: () => this.confirmDelete(`routine "${r.name}"`, async () => {
          await this.plugin.routines.deleteRoutine(r.path);
        }),
      });
    }
  }

  private renderPlans(root: HTMLElement): void {
    const items = this.plugin.plans.getPlans();
    if (!items.length) return void root.createDiv({ cls: "brewin-fitness-empty", text: "No plans yet." });
    const list = root.createDiv({ cls: "brewin-fitness-list" });
    for (const p of items) {
      const active = this.plugin.settings.activePlanPath === p.path;
      const days = trainingDaysPerWeek(p);
      const meta = `${days} day${days === 1 ? "" : "s"}/week`;
      this.row(list, p.name, meta, p.path, {
        badge: active ? "active" : undefined,
        extra: active
          ? undefined
          : {
              label: "Set active",
              onClick: async () => {
                this.plugin.plans.setActivePath(p.path);
                await this.plugin.saveSettings();
                this.plugin.refreshViews();
              },
            },
        onEdit: () => new PlanModal(this.app, this.plugin, () => this.plugin.refreshViews(), p).open(),
        onDelete: () => this.confirmDelete(`plan "${p.name}"`, async () => {
          await this.plugin.plans.deletePlan(p.path);
          await this.plugin.saveSettings(); // active pointer may have cleared
        }),
      });
    }
  }

  private row(
    parent: HTMLElement,
    name: string,
    meta: string,
    path: string,
    opts: {
      badge?: string;
      extra?: { label: string; onClick: () => void };
      onEdit: () => void;
      onDelete: () => void;
    }
  ): void {
    const row = parent.createDiv({ cls: "brewin-fitness-lib-row" });
    const main = row.createDiv({ cls: "brewin-fitness-lib-main" });
    const title = main.createSpan({ cls: "brewin-fitness-lib-name", text: name });
    title.addEventListener("click", () => this.plugin.openFile(path));
    if (opts.badge) main.createSpan({ cls: "brewin-fitness-badge", text: opts.badge });
    main.createSpan({ cls: "brewin-fitness-lib-meta", text: meta });

    const actions = row.createDiv({ cls: "brewin-fitness-lib-actions" });
    if (opts.extra) actions.createEl("button", { cls: "brewin-fitness-icon", text: opts.extra.label }).addEventListener("click", opts.extra.onClick);
    actions.createEl("button", { cls: "brewin-fitness-icon", text: "✎" }).addEventListener("click", opts.onEdit);
    actions.createEl("button", { cls: "brewin-fitness-icon", text: "🗑" }).addEventListener("click", opts.onDelete);
  }

  private confirmDelete(what: string, run: () => Promise<void>): void {
    new ConfirmModal(this.app, {
      title: "Delete",
      body: `Move ${what} to trash? Logged sessions that reference it are left as-is.`,
      cta: "Delete",
      onConfirm: async () => {
        await run();
        this.plugin.refreshViews();
      },
    }).open();
  }
}

function labelFor(ex: Exercise): string {
  switch (ex.measurementType) {
    case "weighted-reps":
      return "Weighted";
    case "bodyweight-reps":
      return "Bodyweight";
    case "timed-hold":
      return "Timed hold";
    case "cardio-distance":
      return "Cardio";
  }
}
