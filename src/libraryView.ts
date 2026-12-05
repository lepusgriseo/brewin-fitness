import { ItemView, setIcon, WorkspaceLeaf } from "obsidian";
import type BrewinFitnessPlugin from "./main";
import { ExerciseModal } from "./exerciseModal";
import { RoutineModal } from "./routineModal";
import { PlanModal } from "./planModal";
import { ConfirmModal } from "./confirmModal";
import { sessionsPerWeek, trainingDaysPerWeek } from "./stats";
import { Exercise } from "./types";
import { runAsync } from "./runAsync";

export const FITNESS_LIBRARY_VIEW_TYPE = "brewin-fitness-library";

type Tab = "exercises" | "routines" | "plans";

/** Browse / edit / delete the exercise catalog, routines, and plans. */
export class LibraryView extends ItemView {
  private tab: Tab = "exercises";
  /** Kept across redraws so a refresh does not wipe what you were searching for. */
  private query = "";
  private listHost: HTMLElement | null = null;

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
    const scroll = root.scrollTop;
    root.empty();
    root.addClass("brewin-fitness-library");

    const tabs = root.createDiv({ cls: "brewin-fitness-tabs" });
    (["exercises", "routines", "plans"] as Tab[]).forEach((t) => {
      const b = tabs.createEl("button", { text: t[0].toUpperCase() + t.slice(1), cls: this.tab === t ? "active" : "" });
      b.addEventListener("click", () => {
        this.tab = t;
        this.query = "";
        this.render();
      });
    });

    const bar = root.createDiv({ cls: "brewin-fitness-toolbar" });
    const newLabel = this.tab === "exercises" ? "＋ New exercise" : this.tab === "routines" ? "＋ New routine" : "＋ New plan";
    bar.createEl("button", { text: newLabel, cls: "mod-cta" }).addEventListener("click", () => this.openNew());
    // A search box rather than a refresh button: the list refreshes itself, but 130-odd exercises
    // do not scroll themselves.
    const search = bar.createEl("input", { type: "search", cls: "brewin-fitness-search", placeholder: `Search ${this.tab}…` });
    search.value = this.query;
    search.addEventListener("input", () => {
      this.query = search.value;
      this.renderList();
    });

    this.listHost = root.createDiv();
    this.renderList();
    root.scrollTop = scroll;
  }

  private renderList(): void {
    const host = this.listHost;
    if (!host) return;
    host.empty();
    if (this.tab === "exercises") this.renderExercises(host);
    else if (this.tab === "routines") this.renderRoutines(host);
    else this.renderPlans(host);
  }

  private matches(...text: string[]): boolean {
    const q = this.query.trim().toLowerCase();
    return !q || text.some((x) => x.toLowerCase().includes(q));
  }

  private openNew(): void {
    const done = () => this.plugin.refreshViews();
    if (this.tab === "exercises") new ExerciseModal(this.app, this.plugin.exercises, this.plugin.settings, done).open();
    else if (this.tab === "routines") new RoutineModal(this.app, this.plugin, done).open();
    else new PlanModal(this.app, this.plugin, done).open();
  }

  private renderExercises(root: HTMLElement): void {
    const all = this.plugin.exercises.getExercises();
    if (!all.length) return void root.createDiv({ cls: "brewin-fitness-empty", text: "No exercises yet. An exercise is one movement and how it's measured (weight × reps, reps, a hold, a distance); routines and sessions are built from them. ＋ makes one." });
    const items = all.filter((ex) => this.matches(ex.name, ex.muscleGroup, ex.equipment, ex.exerciseType));
    if (!items.length) return void root.createDiv({ cls: "brewin-fitness-empty", text: "Nothing matches." });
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
    const all = this.plugin.routines.getRoutines();
    if (!all.length) return void root.createDiv({ cls: "brewin-fitness-empty", text: "No routines yet. A routine is a workout to repeat: exercises in order with sets, reps and rest. A session started from it shows last time's numbers. ＋ makes one." });
    const items = all.filter((r) => this.matches(r.name, ...r.exercises.map((e) => e.exercise)));
    if (!items.length) return void root.createDiv({ cls: "brewin-fitness-empty", text: "Nothing matches." });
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
    const all = this.plugin.plans.getPlans();
    if (!all.length) return void root.createDiv({ cls: "brewin-fitness-empty", text: "No plans yet. A plan puts a routine on each training day, so Today knows what's on. It's optional: Start runs any routine. ＋ makes one." });
    const items = all.filter((p) => this.matches(p.name));
    if (!items.length) return void root.createDiv({ cls: "brewin-fitness-empty", text: "Nothing matches." });
    const list = root.createDiv({ cls: "brewin-fitness-list" });
    for (const p of items) {
      const active = this.plugin.settings.activePlanPath === p.path;
      const days = trainingDaysPerWeek(p);
      const sessions = sessionsPerWeek(p);
      // A two-a-day plan reads as "6 days · 10 sessions", which is the honest size of it.
      const meta = sessions > days ? `${days} days · ${sessions} sessions/week` : `${days} day${days === 1 ? "" : "s"}/week`;
      this.row(list, p.name, meta, p.path, {
        badge: active ? "active" : undefined,
        extra: active
          ? undefined
          : {
              label: "Set active",
              onClick: () => runAsync(async () => {
                this.plugin.plans.setActivePath(p.path);
                await this.plugin.saveSettings();
                this.plugin.refreshViews();
              }),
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
    if (opts.extra) actions.createEl("button", { cls: "brewin-fitness-lib-extra", text: opts.extra.label }).addEventListener("click", opts.extra.onClick);
    const edit = actions.createEl("button", { cls: "clickable-icon" });
    setIcon(edit, "pencil");
    edit.setAttr("aria-label", `Edit ${name}`);
    edit.addEventListener("click", opts.onEdit);
    const del = actions.createEl("button", { cls: "clickable-icon" });
    setIcon(del, "trash-2");
    del.setAttr("aria-label", `Delete ${name}`);
    del.addEventListener("click", opts.onDelete);
  }

  private confirmDelete(what: string, run: () => Promise<void>): void {
    new ConfirmModal(this.app, {
      title: "Delete",
      body: `Move ${what} to trash? Logged sessions that reference it are left as-is.`,
      cta: "Delete",
      onConfirm: () => runAsync(async () => {
        await run();
        this.plugin.refreshViews();
      }),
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
