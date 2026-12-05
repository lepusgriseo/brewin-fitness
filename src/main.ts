import { Menu, Notice, Platform, Plugin, TAbstractFile, TFile, WorkspaceLeaf } from "obsidian";
import { BrewinFitnessSettings, BrewinFitnessSettingTab, DEFAULT_SETTINGS } from "./settings";
import { ExerciseStore } from "./exerciseStore";
import type { KitChoice } from "./exercisePicker";
import { parseKits } from "./kits";
import { RoutineStore } from "./routineStore";
import { PlanStore } from "./planStore";
import { SessionStore } from "./sessionStore";
import { ActivityStore } from "./activityStore";
import { BacklogStore } from "./backlogStore";
import { ActivityModal } from "./activityModal";
import { BODY_FORM, WellnessModal } from "./wellnessModal";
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
import { Exercise, Session } from "./types";
import { focusOf, musclesWorked, pickCooldown } from "./cooldown";
import { CooldownStep } from "./guided";
import { hasCooldown } from "./session";
import { TallyStore } from "./tallyStore";
import { TallyModal } from "./tallyModal";
import { formatTally, tallyAmount, tallyDay } from "./tally";
import { fitnessRange, FitnessRange } from "./rangeSummary";
import { applyRung } from "./ladder";
import { Routine } from "./types";
import { runAsync } from "./runAsync";

export default class BrewinFitnessPlugin extends Plugin {
  settings!: BrewinFitnessSettings;
  exercises!: ExerciseStore;
  routines!: RoutineStore;
  plans!: PlanStore;
  sessions!: SessionStore;
  activities!: ActivityStore;
  backlog!: BacklogStore;
  tallies!: TallyStore;
  /** Commands registered for tallied exercises, so unpinning one removes its command. */
  private tallyCommandIds = new Set<string>();
  private lastTallyTap = new Map<string, number>();
  private refreshQueued = false;

  /**
   * Read-only, for notes: `app.plugins.plugins["brewin-fitness"].api.range("2026-10-19", "2026-10-25")`
   * from dataviewjs — plan adherence, workouts, tallies, activities and records over the range.
   * The review notes (`00_Systems/Scripts/Review/view.js`) are the caller; `version` lets them
   * notice a change of shape.
   */
  readonly api = {
    version: 1,
    range: (fromISO: string, toISO: string): FitnessRange =>
      fitnessRange({
        from: fromISO,
        to: toISO,
        today: todayISO(),
        plan: this.plans.getActivePlan(),
        sessions: this.sessions.getSessions(),
        activities: this.activities.getActivities(),
        daily: { routine: this.dailyRoutine()?.name ?? null, days: this.settings.dailyDays },
      }),
  };

  async onload(): Promise<void> {
    await this.loadSettings();
    this.exercises = new ExerciseStore(this.app, this.settings);
    this.routines = new RoutineStore(this.app, this.settings);
    this.plans = new PlanStore(this.app, this.settings);
    this.sessions = new SessionStore(this.app, this.settings);
    this.tallies = new TallyStore(this.app, this.settings, this.sessions);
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

    this.addCommand({ id: "dashboard", name: "Open dashboard", callback: () => this.activateDashboard() });
    this.addCommand({ id: "progression", name: "Open progression", callback: () => this.activateProgression() });
    this.addCommand({ id: "library", name: "Open library (edit exercises, routines, plans)", callback: () => this.activateLibrary() });
    this.addCommand({ id: "start-session", name: "Start a session", callback: () => this.startSessionFlow() });
    this.addCommand({ id: "start-today", name: "Start today's scheduled session", callback: () => this.startScheduledToday() });
    // A feature switched off in settings takes its commands out of the palette.
    const when = (on: () => boolean, run: () => void) => (checking: boolean) => {
      if (!on()) return false;
      if (!checking) run();
      return true;
    };
    this.addCommand({ id: "start-daily", name: "Start today's daily workout", checkCallback: when(() => this.settings.dailyOn, () => void this.startDaily(todayISO())) });
    this.addCommand({ id: "cool-down", name: "Cool down after today's workout", checkCallback: when(() => this.settings.cooldownOn, () => void this.cooldownToday()) });
    // Quick log for the mobile toolbar: one tap opens it, one tap per exercise.
    this.addCommand({ id: "tally", name: "Quick tally…", icon: "plus-circle", callback: () => new TallyModal(this.app, this).open() });
    this.syncTallyCommands();
    this.addCommand({
      id: "new-exercise",
      name: "New exercise",
      callback: () => new ExerciseModal(this.app, this.exercises, this.settings, () => this.refreshViews()).open(),
    });
    this.addCommand({
      id: "new-routine",
      name: "New routine",
      callback: () => new RoutineModal(this.app, this, () => this.refreshViews()).open(),
    });
    this.addCommand({
      id: "new-plan",
      name: "New plan",
      callback: () => new PlanModal(this.app, this, () => this.refreshViews()).open(),
    });
    this.addCommand({ id: "archive-old", name: "Archive old sessions", callback: () => this.archiveOldFlow() });
    this.addCommand({
      id: "new-activity",
      name: "New activity (manual — Garmin fallback)",
      checkCallback: when(() => this.settings.garminOn, () => new ActivityModal(this.app, this.activities, () => this.refreshViews()).open()),
    });
    this.addCommand({
      id: "log-body",
      name: "Log body measurements (weight, body fat, tape)",
      callback: () => new WellnessModal(this.app, this.settings, () => this.refreshViews(), BODY_FORM).open(),
    });
    this.addCommand({
      id: "log-wellness",
      name: "Log today's wellness (manual — Garmin fallback)",
      checkCallback: when(() => this.settings.garminOn, () => new WellnessModal(this.app, this.settings, () => this.refreshViews()).open()),
    });

    this.addSettingTab(new BrewinFitnessSettingTab(this.app, this));

    // A phone restores its layout from its own workspace file, so a dashboard saved in the right
    // drawer by an earlier version would sit there until next opened. Clear it out on load; the
    // next "Open dashboard" puts it in the main area.
    this.app.workspace.onLayoutReady(() => {
      if (!Platform.isMobile) return;
      const { workspace } = this.app;
      for (const leaf of workspace.getLeavesOfType(FITNESS_DASHBOARD_VIEW_TYPE)) {
        const root = leaf.getRoot();
        if (root === workspace.leftSplit || root === workspace.rightSplit) leaf.detach();
      }
    });

    // Refresh dashboards/progression when notes change. Session views manage their own state.
    // Skip our own Fitness Backlog.md — otherwise writing it would re-trigger this listener,
    // recompute it again, write again, forever.
    //
    // Only changes under the plugin's own folders count. Listening to the whole vault meant that
    // editing any note — or a sync landing — rebuilt the dashboard and threw you back to its top.
    const onVaultChange = (file: TAbstractFile, oldPath?: string) => {
      if (file.path === this.backlog.notePath) return;
      // The daily routine is held by path, so follow it when its note is renamed or moved.
      if (oldPath && oldPath === this.settings.dailyRoutinePath) {
        this.settings.dailyRoutinePath = file.path;
        void this.saveSettings();
      }
      this.tallies?.noteChanged(file.path);
      if (!this.isOurs(file.path) && !(oldPath && this.isOurs(oldPath))) return;
      this.queueRefresh();
    };
    this.registerEvent(this.app.metadataCache.on("changed", (f) => onVaultChange(f)));
    this.registerEvent(this.app.vault.on("create", (f) => onVaultChange(f)));
    this.registerEvent(this.app.vault.on("delete", (f) => onVaultChange(f)));
    this.registerEvent(this.app.vault.on("rename", (f, old) => onVaultChange(f, old)));
  }

  onunload(): void {
    // Leaves are cleaned up by Obsidian.
  }

  private isOurs(path: string): boolean {
    const s = this.settings;
    return [s.plansFolder, s.routinesFolder, s.exercisesFolder, s.sessionsFolder, s.activitiesFolder].some(
      (folder) => folder && (path === `${folder}.md` || path.startsWith(`${folder}/`))
    );
  }

  /** The equipment kit chips for the exercise picker; the kit chosen is kept per device. */
  kitChoice(): KitChoice {
    return {
      kits: parseKits(this.settings.kits),
      current: () => {
        const v: unknown = this.app.loadLocalStorage("brewin-fitness-kit");
        return typeof v === "string" ? v : "";
      },
      set: (name: string) => this.app.saveLocalStorage("brewin-fitness-kit", name || null),
    };
  }

  /**
   * The catalog with what you have actually done recently at the top, so a picker opens on the
   * exercises you are likely to want rather than on "Archer Push-up".
   */
  exercisesByRecency(): Exercise[] {
    const last = new Map<string, string>();
    for (const s of this.sessions.getSessions()) {
      for (const set of s.sets) {
        const k = set.exercise.toLowerCase();
        if ((last.get(k) ?? "") < s.date) last.set(k, s.date);
      }
    }
    return this.exercises.getExercises().sort((a, b) => {
      const da = last.get(a.name.toLowerCase()) ?? "";
      const db = last.get(b.name.toLowerCase()) ?? "";
      return da === db ? a.name.localeCompare(b.name) : da < db ? 1 : -1;
    });
  }

  /**
   * Log one tally set now. With no amount, it repeats what was tallied last for that exercise
   * (10 by default), so the hourly ten is a single tap.
   */
  async logTally(name: string, amount?: number): Promise<void> {
    const ex = this.exercises.getByName(name);
    const type = ex?.measurementType ?? "bodyweight-reps";
    const label = ex?.name ?? name;
    // A double tap is nearly always one set tapped twice; "Undo last" covers the rest.
    const key = label.toLowerCase();
    const now = Date.now();
    if (now - (this.lastTallyTap.get(key) ?? 0) < 700) return;
    this.lastTallyTap.set(key, now);

    const n = amount ?? tallyAmount(this.tallies.history(), label, type);
    // The day in memory changes now and the note follows, so the screen answers the tap at once.
    const saved = this.tallies.add(label, type, n);
    const t = tallyDay(this.tallies.day(), label, type);
    if (this.settings.restVibrate) {
      try {
        navigator.vibrate?.(12);
      } catch {
        /* iOS has no vibrate */
      }
    }
    new Notice(`+${formatTally(n, type)} ${label} · ${formatTally(t.total, type)} today`, 2500);
    this.refreshDashboards();
    try {
      await saved;
    } catch (e) {
      new Notice(`That ${label} set was not saved: ${e instanceof Error ? e.message : String(e)}`);
      this.refreshDashboards();
    }
  }

  /**
   * One command per tallied exercise — "Tally Push-up" — so a single mobile-toolbar tap logs a
   * set. Kept in step with the pinned list: pinning adds a command, unpinning removes it.
   */
  syncTallyCommands(): void {
    const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const pinned = this.settings.tallyCard ? this.settings.tallyExercises : [];
    const wanted = new Map(pinned.map((name) => [`tally-${slug(name)}`, name]));
    for (const id of [...this.tallyCommandIds]) {
      if (wanted.has(id)) continue;
      if (typeof this.removeCommand === "function") this.removeCommand(id); // Obsidian 1.7.2+
      this.tallyCommandIds.delete(id);
    }
    for (const [id, name] of wanted) {
      if (this.tallyCommandIds.has(id)) continue;
      this.addCommand({ id, name: `Tally ${name}`, icon: "plus", callback: () => void this.logTally(name) });
      this.tallyCommandIds.add(id);
    }
  }

  /** Choose the plan that drives the schedule. One tap from the dashboard instead of three screens. */
  choosePlan(evt: MouseEvent): void {
    const menu = new Menu();
    const active = this.settings.activePlanPath;
    for (const p of this.plans.getPlans()) {
      menu.addItem((i) =>
        i
          .setTitle(p.name)
          .setChecked(p.path === active)
          .onClick(async () => {
            this.plans.setActivePath(p.path);
            await this.saveSettings();
            this.queueRefresh();
            new Notice(`Active plan: ${p.name}`);
          })
      );
    }
    menu.addSeparator();
    menu.addItem((i) =>
      i.setTitle("New plan…").setIcon("plus").onClick(() => new PlanModal(this.app, this, () => this.refreshViews()).open())
    );
    if (active) {
      menu.addItem((i) =>
        i.setTitle("No active plan").setIcon("x").onClick(async () => {
          this.plans.setActivePath("");
          await this.saveSettings();
          this.queueRefresh();
        })
      );
    }
    menu.showAtMouseEvent(evt);
  }

  // ── Session flows ────────────────────────────────────────────────────────

  startSessionFlow(): void {
    new SessionModal(this.app, this, (path) => runAsync(async () => this.openSession(path))).open();
  }

  /**
   * Start (or reopen) one named routine on a date. The dashboard calls this per slot, so a day with
   * a morning and an evening session opens the right one rather than whichever came first.
   */
  async startScheduledRoutine(routineName: string, dateISO: string): Promise<void> {
    const already = this.sessions.getForRoutineOnDate(routineName, dateISO);
    if (already) {
      void this.openSession(already.path);
      return;
    }
    const routine = this.routines.getByName(routineName);
    if (!routine) {
      new Notice(`Routine "${routineName}" not found.`);
      return;
    }
    const plan = this.plans.getActivePlan();
    const file = await this.sessions.startSession(routine, dateISO, plan?.name ?? null);
    void this.openSession(file.path);
  }

  // ── The cool-down ────────────────────────────────────────────────────────

  /** The stretches for a cool-down after this session, and the muscles it worked most. */
  cooldownFor(session: Session): { steps: CooldownStep[]; focus: string[] } {
    const catalog = this.exercises.getExercises();
    const byName = new Map(catalog.map((e) => [e.name.toLowerCase(), e]));
    const worked = musclesWorked(session, (n) => byName.get(n.toLowerCase()) ?? null);
    const steps = pickCooldown(worked, catalog, { minutes: this.settings.cooldownMinutes, holdSec: this.settings.stretchHoldSec });
    return { steps, focus: focusOf(worked) };
  }

  /** Today's finished workout that has had no cool-down yet: the one finished last. */
  cooldownCandidate(dateISO = todayISO()): Session | null {
    const mtime = (s: Session) => {
      const f = this.app.vault.getAbstractFileByPath(s.path);
      return f instanceof TFile ? f.stat.mtime : 0;
    };
    const finished = this.sessions
      .getAllForDate(dateISO)
      .filter((s) => s.kind !== "tally" && s.status === "complete" && !hasCooldown(s))
      .sort((a, b) => mtime(b) - mtime(a));
    return finished[0] ?? null;
  }

  /** Open a finished session with its cool-down offered at the top. */
  async cooldownAfter(path: string): Promise<void> {
    await this.openSession(path);
    const leaf = this.app.workspace.getLeavesOfType(FITNESS_SESSION_VIEW_TYPE).find((l) => (l.view as SessionView).getState().path === path);
    if (leaf?.view instanceof SessionView) leaf.view.offerCooldown();
  }

  private async cooldownToday(): Promise<void> {
    const s = this.cooldownCandidate();
    if (!s) {
      new Notice("Finish a workout first: a cool-down follows one finished today.");
      return;
    }
    await this.cooldownAfter(s.path);
  }

  // ── The daily workout ────────────────────────────────────────────────────

  /** The routine done every day outside the plan, or null when none is chosen (or it was deleted). */
  dailyRoutine(): Routine | null {
    const path = this.settings.dailyRoutinePath;
    return path ? this.routines.getByPath(path) : null;
  }

  /** Open the day's daily session, starting it if it isn't there yet. */
  async startDaily(dateISO: string): Promise<void> {
    const routine = this.dailyRoutine();
    if (!routine) {
      new Notice("Choose a daily workout first: Fitness settings → Daily workout, or the dashboard's Daily card.");
      return;
    }
    const existing = this.sessions.getAllForDate(dateISO).find((s) => s.kind === "daily") ?? null;
    if (existing) {
      void this.openSession(existing.path);
      return;
    }
    const file = await this.sessions.startSession(routine, dateISO, null);
    void this.openSession(file.path);
  }

  /** Choose the daily routine from the dashboard, as the plan is chosen. */
  chooseDaily(evt: MouseEvent): void {
    const menu = new Menu();
    const current = this.settings.dailyRoutinePath;
    for (const r of this.routines.getRoutines()) {
      menu.addItem((i) =>
        i
          .setTitle(r.name)
          .setChecked(r.path === current)
          .onClick(async () => {
            this.settings.dailyRoutinePath = r.path;
            await this.saveSettings();
            this.queueRefresh();
            new Notice(`Daily workout: ${r.name}`);
          })
      );
    }
    if (current) {
      menu.addSeparator();
      menu.addItem((i) =>
        i.setTitle("No daily workout").setIcon("x").onClick(async () => {
          this.settings.dailyRoutinePath = "";
          await this.saveSettings();
          this.queueRefresh();
        })
      );
    }
    menu.showAtMouseEvent(evt);
  }

  /**
   * Move one slot of a routine to another step of its ladder. Done on the note's own frontmatter,
   * and only if the slot is still on `from`, so a double tap can't skip a step.
   */
  async setRung(routine: Routine, index: number, from: string, to: string): Promise<boolean> {
    const file = this.app.vault.getAbstractFileByPath(routine.path);
    if (!(file instanceof TFile)) return false;
    let moved = false;
    await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
      moved = applyRung(fm, index, from, to);
      if (moved) fm.modified = todayISO();
    });
    if (moved) new Notice(`${routine.name}: ${from} → ${to}`);
    this.queueRefresh();
    return moved;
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
      void this.openSession(last.path);
      return;
    }
    await this.startScheduledRoutine(next, today);
  }

  async openSession(path: string): Promise<void> {
    let leaf = this.app.workspace
      .getLeavesOfType(FITNESS_SESSION_VIEW_TYPE)
      .find((l) => (l.view as SessionView).getState().path === path);
    if (!leaf) leaf = this.app.workspace.getLeaf("tab");
    await leaf.setViewState({ type: FITNESS_SESSION_VIEW_TYPE, state: { path }, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }

  openFile(path: string): void {
    const f = this.app.vault.getAbstractFileByPath(path);
    if (f instanceof TFile) void this.app.workspace.getLeaf(false).openFile(f);
  }

  archiveOldFlow(): void {
    const cutoff = shiftISO(todayISO(), -this.settings.chartWeeks * 7) ?? todayISO();
    new ConfirmModal(this.app, {
      title: "Archive old sessions",
      body: `Move sessions dated before ${cutoff} into "${this.settings.sessionsArchiveFolder}"? They stay counted in progression.`,
      cta: "Archive",
      onConfirm: () => runAsync(async () => {
        const n = await this.sessions.archiveOldSessions(cutoff);
        new Notice(`Archived ${n} session${n === 1 ? "" : "s"}.`);
        this.refreshViews();
      }),
    }).open();
  }

  // ── View activation ──────────────────────────────────────────────────────

  async activateDashboard(): Promise<void> {
    // On a phone the right sidebar is a drawer, so a dashboard opened there was hidden behind a
    // swipe. Phones always get the main area; desktops keep the sidebar only if asked for.
    const sidebar = this.settings.dashboardInSidebar && !Platform.isMobile;
    await this.reveal(FITNESS_DASHBOARD_VIEW_TYPE, sidebar ? "sidebar" : "main");
  }

  async activateProgression(): Promise<void> {
    await this.reveal(FITNESS_PROGRESSION_VIEW_TYPE, "main");
  }

  async activateLibrary(): Promise<void> {
    await this.reveal(FITNESS_LIBRARY_VIEW_TYPE, "main");
  }

  /**
   * Show a view where it belongs. An existing leaf in the wrong place is closed rather than reused —
   * otherwise a dashboard saved in the sidebar by an older version would keep reappearing there no
   * matter what the default became, because Obsidian restores leaves where they were left.
   */
  private async reveal(type: string, where: "main" | "sidebar"): Promise<void> {
    const { workspace } = this.app;
    const inSidebar = (l: WorkspaceLeaf) => {
      const root = l.getRoot();
      return root === workspace.leftSplit || root === workspace.rightSplit;
    };
    const wantSidebar = where === "sidebar";
    let leaf: WorkspaceLeaf | null = null;
    for (const l of workspace.getLeavesOfType(type)) {
      if (inSidebar(l) === wantSidebar && !leaf) leaf = l;
      else if (inSidebar(l) !== wantSidebar) l.detach();
    }
    if (!leaf) {
      leaf = wantSidebar ? workspace.getRightLeaf(false) ?? workspace.getLeaf("tab") : workspace.getLeaf("tab");
      await leaf.setViewState({ type, active: true });
    }
    await workspace.revealLeaf(leaf);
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

  queueRefresh(): void {
    if (this.refreshQueued) return;
    this.refreshQueued = true;
    window.setTimeout(() => {
      this.refreshQueued = false;
      void this.backlog.writeOwn(this.plans.getActivePlan(), this.sessions.getSessions(), todayISO());
      this.refreshViews();
    }, 300);
  }

  async loadSettings(): Promise<void> {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, (await this.loadData()) as Partial<BrewinFitnessSettings> | null);
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
