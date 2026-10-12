import { Notice, Plugin, TAbstractFile, TFile, WorkspaceLeaf } from "obsidian";
import { BrewinFitnessSettings, BrewinFitnessSettingTab, DEFAULT_SETTINGS } from "./settings";
import { ExerciseStore } from "./exerciseStore";
import { RoutineStore } from "./routineStore";
import { PlanStore } from "./planStore";
import { SessionStore } from "./sessionStore";
import { ActivityStore } from "./activityStore";
import { BacklogStore } from "./backlogStore";
import { ActivityModal } from "./activityModal";
import { WellnessModal } from "./wellnessModal";
import { DashboardView, FITNESS_DASHBOARD_VIEW_TYPE } from "./dashboardView";
import { FITNESS_SESSION_VIEW_TYPE, SessionView } from "./sessionView";
import { FITNESS_PROGRESSION_VIEW_TYPE, ProgressionView } from "./progressionView";
import { FITNESS_LIBRARY_VIEW_TYPE, LibraryView } from "./libraryView";
import { ExerciseModal } from "./exerciseModal";
import { RoutineModal } from "./routineModal";
import { PlanModal } from "./planModal";
import { SessionModal } from "./sessionModal";
import { ConfirmModal } from "./confirmModal";
import { shiftISO, todayISO } from "./dates";

export default class BrewinFitnessPlugin extends Plugin {
  settings!: BrewinFitnessSettings;
  exercises!: ExerciseStore;
  routines!: RoutineStore;
  plans!: PlanStore;
  sessions!: SessionStore;
  activities!: ActivityStore;
  backlog!: BacklogStore;
  private refreshQueued = false;

  async onload(): Promise<void> {
    await this.loadSettings();
    this.exercises = new ExerciseStore(this.app, this.settings);
    this.routines = new RoutineStore(this.app, this.settings);
    this.plans = new PlanStore(this.app, this.settings);
    this.sessions = new SessionStore(this.app, this.settings);
    this.activities = new ActivityStore(this.app, this.settings);
    this.backlog = new BacklogStore(this.app, this.settings);

    this.registerView(FITNESS_DASHBOARD_VIEW_TYPE, (leaf: WorkspaceLeaf) => new DashboardView(leaf, this));
    this.registerView(FITNESS_SESSION_VIEW_TYPE, (leaf: WorkspaceLeaf) => new SessionView(leaf, this));
    this.registerView(FITNESS_PROGRESSION_VIEW_TYPE, (leaf: WorkspaceLeaf) => new ProgressionView(leaf, this));
    this.registerView(FITNESS_LIBRARY_VIEW_TYPE, (leaf: WorkspaceLeaf) => new LibraryView(leaf, this));

    this.addRibbonIcon("dumbbell", "Brewin Fitness dashboard", () => this.activateDashboard());
    this.addRibbonIcon("plus-circle", "Brewin Fitness: start session", () => this.startSessionFlow());
    this.addRibbonIcon("library", "Brewin Fitness: library", () => this.activateLibrary());
    this.addRibbonIcon("line-chart", "Brewin Fitness: progression", () => this.activateProgression());

    this.addCommand({ id: "brewin-fitness-dashboard", name: "Open dashboard", callback: () => this.activateDashboard() });
    this.addCommand({ id: "brewin-fitness-progression", name: "Open progression", callback: () => this.activateProgression() });
    this.addCommand({ id: "brewin-fitness-library", name: "Open library (edit exercises, routines, plans)", callback: () => this.activateLibrary() });
    this.addCommand({ id: "brewin-fitness-start-session", name: "Start a session", callback: () => this.startSessionFlow() });
    this.addCommand({ id: "brewin-fitness-start-today", name: "Start today's scheduled session", callback: () => this.startScheduledToday() });
    this.addCommand({
      id: "brewin-fitness-new-exercise",
      name: "New exercise",
      callback: () => new ExerciseModal(this.app, this.exercises, this.settings, () => this.refreshViews()).open(),
    });
    this.addCommand({
      id: "brewin-fitness-new-routine",
      name: "New routine",
      callback: () => new RoutineModal(this.app, this, () => this.refreshViews()).open(),
    });
    this.addCommand({
      id: "brewin-fitness-new-plan",
      name: "New plan",
      callback: () => new PlanModal(this.app, this, () => this.refreshViews()).open(),
    });
    this.addCommand({ id: "brewin-fitness-archive-old", name: "Archive old sessions", callback: () => this.archiveOldFlow() });
    this.addCommand({
      id: "brewin-fitness-new-activity",
      name: "New activity (manual — Garmin fallback)",
      callback: () => new ActivityModal(this.app, this.activities, () => this.refreshViews()).open(),
    });
    this.addCommand({
      id: "brewin-fitness-log-wellness",
      name: "Log today's wellness (manual — Garmin fallback)",
      callback: () => new WellnessModal(this.app, this.settings, () => this.refreshViews()).open(),
    });

    this.addSettingTab(new BrewinFitnessSettingTab(this.app, this));

    // Refresh dashboards/progression when notes change. Session views manage their own state.
    // Skip our own Fitness Backlog.md — otherwise writing it would re-trigger this listener,
    // recompute it again, write again, forever.
    const onVaultChange = (file: TAbstractFile) => {
      if (file.path === this.backlog.notePath) return;
      this.queueRefresh();
    };
    this.registerEvent(this.app.metadataCache.on("changed", onVaultChange));
    this.registerEvent(this.app.vault.on("create", onVaultChange));
    this.registerEvent(this.app.vault.on("delete", onVaultChange));
    this.registerEvent(this.app.vault.on("rename", onVaultChange));
  }

  onunload(): void {
    // Leaves are cleaned up by Obsidian.
  }

  // ── Session flows ────────────────────────────────────────────────────────

  startSessionFlow(): void {
    new SessionModal(this.app, this, (path) => this.openSession(path)).open();
  }

  /**
   * Start (or reopen) one named routine on a date. The dashboard calls this per slot, so a day with
   * a morning and an evening session opens the right one rather than whichever came first.
   */
  async startScheduledRoutine(routineName: string, dateISO: string): Promise<void> {
    const already = this.sessions.getForRoutineOnDate(routineName, dateISO);
    if (already) {
      this.openSession(already.path);
      return;
    }
    const routine = this.routines.getByName(routineName);
    if (!routine) {
      new Notice(`Routine "${routineName}" not found.`);
      return;
    }
    const plan = this.plans.getActivePlan();
    const file = await this.sessions.startSession(routine, dateISO, plan?.name ?? null);
    this.openSession(file.path);
  }

  async startScheduledToday(): Promise<void> {
    const today = todayISO();
    const slots = this.plans.slotsFor(today);
    if (slots.length === 0) {
      new Notice(this.plans.isRestDay(today) ? "Today is a rest day." : "Nothing scheduled today.");
      this.startSessionFlow();
      return;
    }
    // The next one not yet logged, so running the command twice in a day gives you the evening
    // session rather than reopening the morning one.
    const next = slots.find((r) => !this.sessions.getForRoutineOnDate(r, today));
    if (!next) {
      const last = this.sessions.getForRoutineOnDate(slots[slots.length - 1], today)!;
      this.openSession(last.path);
      return;
    }
    await this.startScheduledRoutine(next, today);
  }

  async openSession(path: string): Promise<void> {
    let leaf = this.app.workspace
      .getLeavesOfType(FITNESS_SESSION_VIEW_TYPE)
      .find((l) => (l.view as SessionView).getState().path === path);
    if (!leaf) leaf = this.app.workspace.getLeaf(true);
    await leaf.setViewState({ type: FITNESS_SESSION_VIEW_TYPE, state: { path }, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  openFile(path: string): void {
    const f = this.app.vault.getAbstractFileByPath(path);
    if (f instanceof TFile) this.app.workspace.getLeaf(false).openFile(f);
  }

  archiveOldFlow(): void {
    const cutoff = shiftISO(todayISO(), -this.settings.chartWeeks * 7) ?? todayISO();
    new ConfirmModal(this.app, {
      title: "Archive old sessions",
      body: `Move sessions dated before ${cutoff} into "${this.settings.sessionsArchiveFolder}"? They stay counted in progression.`,
      cta: "Archive",
      onConfirm: async () => {
        const n = await this.sessions.archiveOldSessions(cutoff);
        new Notice(`Archived ${n} session${n === 1 ? "" : "s"}.`);
        this.refreshViews();
      },
    }).open();
  }

  // ── View activation ──────────────────────────────────────────────────────

  async activateDashboard(): Promise<void> {
    await this.reveal(FITNESS_DASHBOARD_VIEW_TYPE, false);
  }

  async activateProgression(): Promise<void> {
    await this.reveal(FITNESS_PROGRESSION_VIEW_TYPE, true);
  }

  async activateLibrary(): Promise<void> {
    await this.reveal(FITNESS_LIBRARY_VIEW_TYPE, true);
  }

  private async reveal(type: string, mainPane: boolean): Promise<void> {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(type)[0];
    if (!leaf) {
      leaf = mainPane ? workspace.getLeaf(true) : workspace.getRightLeaf(false) ?? workspace.getLeaf(true);
      await leaf.setViewState({ type, active: true });
    }
    workspace.revealLeaf(leaf);
  }

  refreshViews(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(FITNESS_DASHBOARD_VIEW_TYPE)) {
      if (leaf.view instanceof DashboardView) leaf.view.render();
    }
    for (const leaf of this.app.workspace.getLeavesOfType(FITNESS_PROGRESSION_VIEW_TYPE)) {
      if (leaf.view instanceof ProgressionView) leaf.view.render();
    }
    for (const leaf of this.app.workspace.getLeavesOfType(FITNESS_LIBRARY_VIEW_TYPE)) {
      if (leaf.view instanceof LibraryView) leaf.view.render();
    }
  }

  /** Refresh only dashboards (used after session edits that shouldn't rebuild the logger). */
  refreshDashboards(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(FITNESS_DASHBOARD_VIEW_TYPE)) {
      if (leaf.view instanceof DashboardView) leaf.view.render();
    }
  }

  private queueRefresh(): void {
    if (this.refreshQueued) return;
    this.refreshQueued = true;
    window.setTimeout(() => {
      this.refreshQueued = false;
      void this.backlog.writeOwn(this.plans.getActivePlan(), this.sessions.getSessions(), todayISO());
      this.refreshViews();
    }, 300);
  }

  async loadSettings(): Promise<void> {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
