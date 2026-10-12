import { ItemView, setIcon, WorkspaceLeaf } from "obsidian";
import type BrewinFitnessPlugin from "./main";
import { renderBarChart, renderLineChart } from "./charts";
import { exerciseSeries, routineSeries, setsForExercise } from "./progression";
import { personalRecords, planAdherence, PRKind, sessionVolume } from "./stats";
import { ACTIVITY_METRICS, ActivityMetric, activitySeries, activityTypes } from "./activityStats";
import { formatPaceSec } from "./activity";
import { formatISO, parseISO, shiftISO, todayISO } from "./dates";
import { formatPace } from "./setMetrics";
import { ChartPoint, ExerciseMetric, MeasurementType, Session, SessionMetric } from "./types";
import { ExercisePicker } from "./exercisePicker";
import { formatClock } from "./logging";

export const FITNESS_PROGRESSION_VIEW_TYPE = "brewin-fitness-progression";

type Mode = "exercise" | "routine" | "plan" | "activity";

const EX_METRICS: { key: ExerciseMetric; label: string; prKind?: PRKind }[] = [
  { key: "weight", label: "Top weight", prKind: "weight" },
  { key: "e1rm", label: "Est. 1RM", prKind: "e1rm" },
  { key: "volume", label: "Volume" },
  { key: "reps", label: "Top reps", prKind: "reps" },
  { key: "duration", label: "Hold (s)", prKind: "hold" },
  { key: "distance", label: "Distance", prKind: "distance" },
  { key: "pace", label: "Pace", prKind: "pace" },
  { key: "tally", label: "Daily tally" },
];

/**
 * The metrics that mean something for each kind of exercise. Offering "Est. 1RM" for push-ups — the
 * old default for everything — produced an empty chart for nearly every exercise actually logged.
 */
const METRICS_FOR: Record<MeasurementType, ExerciseMetric[]> = {
  "weighted-reps": ["weight", "e1rm", "reps", "volume"],
  "bodyweight-reps": ["reps", "volume"],
  "timed-hold": ["duration"],
  "cardio-distance": ["pace", "distance"],
};

export class ProgressionView extends ItemView {
  private mode: Mode = "exercise";
  private exercise = "";
  private exMetric: ExerciseMetric = "e1rm";
  private routine = "";
  private routineMetric: SessionMetric = "volume";
  private activityType = "";
  private activityMetric: ActivityMetric = "distance";

  constructor(leaf: WorkspaceLeaf, private plugin: BrewinFitnessPlugin) {
    super(leaf);
  }

  getViewType(): string {
    return FITNESS_PROGRESSION_VIEW_TYPE;
  }
  getDisplayText(): string {
    return "Fitness progression";
  }
  getIcon(): string {
    return "line-chart";
  }

  async onOpen(): Promise<void> {
    this.render();
  }

  private inWindow(): Session[] {
    const cutoff = shiftISO(todayISO(), -this.plugin.settings.chartWeeks * 7) ?? "0000-00-00";
    return this.plugin.sessions.getSessions().filter((s) => s.date >= cutoff);
  }

  render(): void {
    const root = this.contentEl;
    const scroll = root.scrollTop;
    root.empty();
    root.addClass("brewin-fitness-progression");

    const tabs = root.createDiv({ cls: "brewin-fitness-tabs" });
    (["exercise", "routine", "plan", "activity"] as Mode[]).forEach((m) => {
      const b = tabs.createEl("button", { text: m[0].toUpperCase() + m.slice(1), cls: this.mode === m ? "active" : "" });
      b.addEventListener("click", () => {
        this.mode = m;
        this.render();
      });
    });

    if (this.mode === "exercise") this.renderExercise(root);
    else if (this.mode === "routine") this.renderRoutine(root);
    else if (this.mode === "activity") this.renderActivity(root);
    else this.renderPlan(root);
    root.scrollTop = scroll;
  }

  private renderActivity(root: HTMLElement): void {
    const cutoff = shiftISO(todayISO(), -this.plugin.settings.chartWeeks * 7) ?? "0000-00-00";
    const all = this.plugin.activities.getActivities().filter((a) => a.date >= cutoff);
    if (!all.length) {
      root.createDiv({ cls: "brewin-fitness-empty", text: "No Garmin activities in range. Run garmin-sync." });
      return;
    }
    const types = ["All", ...activityTypes(all)];
    if (!types.includes(this.activityType)) this.activityType = "All";

    const bar = root.createDiv({ cls: "brewin-fitness-toolbar" });
    const tSel = bar.createEl("select");
    types.forEach((t) => tSel.createEl("option", { text: t, value: t }));
    tSel.value = this.activityType;
    tSel.addEventListener("change", () => {
      this.activityType = tSel.value;
      this.render();
    });
    const mSel = bar.createEl("select");
    ACTIVITY_METRICS.forEach((m) => mSel.createEl("option", { text: m.label, value: m.key }));
    mSel.value = this.activityMetric;
    mSel.addEventListener("change", () => {
      this.activityMetric = mSel.value as ActivityMetric;
      this.render();
    });

    const label = this.activityType === "All" ? null : this.activityType;
    const points = activitySeries(all, label, this.activityMetric, this.plugin.settings.firstDayOfWeek);
    const spec = ACTIVITY_METRICS.find((m) => m.key === this.activityMetric);
    const perWeek = ["count", "distance", "duration"].includes(this.activityMetric);
    const yFormat =
      this.activityMetric === "pace"
        ? (n: number) => formatPaceSec(n * 60)
        : (n: number) => String(Math.round(n * 10) / 10);

    const chart = root.createDiv({ cls: "brewin-fitness-chart-wrap" });
    const series = { name: `${this.activityType} — ${spec?.label ?? ""}`, points };
    if (perWeek) renderBarChart(chart, series, { xFormat: this.xFormat, yFormat });
    else renderLineChart(chart, series, { xFormat: this.xFormat, yFormat, includeZero: false });

    if (perWeek) root.createDiv({ cls: "brewin-fitness-hint", text: "One bar per ISO week." });
  }

  private xFormat = (ms: number) => formatISO(new Date(ms)).slice(5);

  private renderExercise(root: HTMLElement): void {
    // Most recently trained first, so the view opens on something with a line on it.
    const catalog = this.plugin.exercisesByRecency();
    if (!catalog.length) {
      root.createDiv({ cls: "brewin-fitness-empty", text: "No exercises yet." });
      return;
    }
    if (!this.exercise) this.exercise = catalog[0].name;
    const type = this.plugin.exercises.getByName(this.exercise)?.measurementType ?? "bodyweight-reps";
    // "Daily tally" is offered for an exercise once it has been tallied.
    const tallied = this.plugin.sessions.getSessions().some((s) => s.kind === "tally" && setsForExercise(s, this.exercise).length > 0);
    const allowed: ExerciseMetric[] = tallied ? [...METRICS_FOR[type], "tally"] : METRICS_FOR[type];
    if (!allowed.includes(this.exMetric)) this.exMetric = allowed[0];

    const bar = root.createDiv({ cls: "brewin-fitness-toolbar" });
    const pick = bar.createEl("button", { cls: "brewin-fitness-picker-btn" });
    pick.createSpan({ text: this.exercise });
    setIcon(pick.createSpan(), "search");
    pick.setAttr("aria-label", "Choose an exercise");
    pick.addEventListener("click", () =>
      new ExercisePicker(this.app, catalog, (ex) => {
        this.exercise = ex.name;
        this.render();
      }).open()
    );

    const mSel = bar.createEl("select");
    EX_METRICS.filter((m) => allowed.includes(m.key)).forEach((m) => mSel.createEl("option", { text: m.label, value: m.key }));
    mSel.value = this.exMetric;
    mSel.addEventListener("change", () => {
      this.exMetric = mSel.value as ExerciseMetric;
      this.render();
    });

    const sessions = this.inWindow();
    const points = exerciseSeries(sessions, this.exercise, this.exMetric);
    const metric = EX_METRICS.find((m) => m.key === this.exMetric);

    if (metric?.prKind) {
      const prs = personalRecords(this.plugin.sessions.getSessions(), this.exercise).filter((p) => p.kind === metric.prKind);
      markPRs(points, prs.map((p) => p.dateISO));
    }

    const yFormat = this.exMetric === "pace" ? (n: number) => formatPace(n) : (n: number) => String(Math.round(n * 10) / 10);
    const chart = root.createDiv({ cls: "brewin-fitness-chart-wrap" });
    renderLineChart(chart, { name: this.exercise, points }, { xFormat: this.xFormat, yFormat, includeZero: this.exMetric === "volume" || this.exMetric === "tally" });

    this.renderPRSummary(root);
  }

  private renderPRSummary(root: HTMLElement): void {
    const prs = personalRecords(this.plugin.sessions.getSessions(), this.exercise);
    if (!prs.length) return;
    const best = new Map<PRKind, { value: number; dateISO: string }>();
    for (const p of prs) best.set(p.kind, { value: p.value, dateISO: p.dateISO });
    const wrap = root.createDiv({ cls: "brewin-fitness-pr-summary" });
    wrap.createDiv({ cls: "brewin-fitness-section-header", text: "Personal records" });
    for (const [kind, v] of best) {
      const chip = wrap.createDiv({ cls: "brewin-fitness-pr-chip" });
      chip.createSpan({ cls: "brewin-fitness-pr-kind", text: kind });
      const text = kind === "pace" ? `${formatPace(v.value)}/km` : kind === "hold" ? formatClock(v.value) : String(v.value);
      chip.createSpan({ cls: "brewin-fitness-pr-val", text });
      chip.createSpan({ cls: "brewin-fitness-pr-date", text: v.dateISO });
    }
  }

  private renderRoutine(root: HTMLElement): void {
    const routines = this.plugin.routines.getRoutines();
    if (!routines.length) {
      root.createDiv({ cls: "brewin-fitness-empty", text: "No routines yet." });
      return;
    }
    if (!this.routine) {
      // The routine you logged most recently, not the alphabetically first one.
      const latest = [...this.plugin.sessions.getSessions()].filter((s) => s.routine).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
      this.routine = latest?.routine && routines.some((r) => r.name === latest.routine) ? latest.routine : routines[0].name;
    }

    const bar = root.createDiv({ cls: "brewin-fitness-toolbar" });
    const rSel = bar.createEl("select");
    routines.forEach((r) => rSel.createEl("option", { text: r.name, value: r.name }));
    rSel.value = this.routine;
    rSel.addEventListener("change", () => {
      this.routine = rSel.value;
      this.render();
    });
    const mSel = bar.createEl("select");
    mSel.createEl("option", { text: "Volume", value: "volume" });
    mSel.createEl("option", { text: "Duration (min)", value: "duration" });
    mSel.value = this.routineMetric;
    mSel.addEventListener("change", () => {
      this.routineMetric = mSel.value as SessionMetric;
      this.render();
    });

    const points = routineSeries(this.inWindow(), this.routine, this.routineMetric);
    const chart = root.createDiv({ cls: "brewin-fitness-chart-wrap" });
    renderBarChart(chart, { name: this.routine, points }, { xFormat: this.xFormat, yFormat: (n) => String(Math.round(n)) });
  }

  private renderPlan(root: HTMLElement): void {
    const plan = this.plugin.plans.getActivePlan();
    if (!plan) {
      root.createDiv({ cls: "brewin-fitness-empty", text: "No active plan." });
      return;
    }
    root.createDiv({ cls: "brewin-fitness-section-header", text: `Adherence — ${plan.name}` });

    const weeks = Math.min(this.plugin.settings.chartWeeks, 16);
    const sessions = this.plugin.sessions.getSessions();
    const today = todayISO();
    const points: ChartPoint[] = [];
    for (let w = weeks - 1; w >= 0; w--) {
      const end = shiftISO(today, -w * 7)!;
      const start = shiftISO(end, -6)!;
      const a = planAdherence(plan, sessions, start, end);
      const d = parseISO(end)!;
      points.push({ x: d.getTime(), y: Math.round(a.ratio * 100), label: end });
    }
    const chart = root.createDiv({ cls: "brewin-fitness-chart-wrap" });
    renderBarChart(chart, { name: "Adherence", points }, { xFormat: this.xFormat, yFormat: (n) => `${Math.round(n)}%` });

    // Weekly volume line
    root.createDiv({ cls: "brewin-fitness-section-header", text: "Weekly volume" });
    const volPoints: ChartPoint[] = [];
    for (let w = weeks - 1; w >= 0; w--) {
      const end = shiftISO(today, -w * 7)!;
      const start = shiftISO(end, -6)!;
      const vol = sessions.filter((s) => s.kind !== "tally" && s.date >= start && s.date <= end).reduce((a, s) => a + sessionVolume(s), 0);
      volPoints.push({ x: parseISO(end)!.getTime(), y: Math.round(vol), label: end });
    }
    const chart2 = root.createDiv({ cls: "brewin-fitness-chart-wrap" });
    renderLineChart(chart2, { name: "Volume", points: volPoints }, { xFormat: this.xFormat, yFormat: (n) => String(Math.round(n)), includeZero: true });
  }
}

/** Flag chart points whose date is a PR date. */
function markPRs(points: ChartPoint[], prDates: string[]): void {
  const set = new Set(prDates);
  for (const p of points) if (p.label && set.has(p.label)) p.pr = true;
}
