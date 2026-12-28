import { ItemView, Platform, setIcon, WorkspaceLeaf } from "obsidian";
import { iconBtn, viewBar } from "./bar";
import type BrewinFitnessPlugin from "./main";
import { renderBarChart, renderLineChart } from "./charts";
import { exerciseSeries, routineSeries, setsForExercise } from "./progression";
import { personalRecords, planAdherence, PRKind, recordBoard, sessionVolume } from "./stats";
import { ACTIVITY_METRICS, ActivityMetric, activitySeries, activityTypes } from "./activityStats";
import { formatPaceSec } from "./activity";
import { formatISO, parseISO, shiftISO, todayISO } from "./dates";
import { formatPace } from "./setMetrics";
import { ChartPoint, ExerciseMetric, MeasurementType, Session, SessionMetric } from "./types";
import { ExercisePicker } from "./exercisePicker";
import { formatClock } from "./logging";
import { BODY_MEASURES, bodyReadings, change, KG_TO_LB, lastPerWeek, volumePerWeek, weeksBetween } from "./body";
import { notesIn } from "./notesIn";
import { BODY_FORM, WellnessModal } from "./wellnessModal";

export const FITNESS_PROGRESSION_VIEW_TYPE = "brewin-fitness-progression";

type Mode = "exercise" | "records" | "routine" | "plan" | "body" | "activity";

const PR_LABEL: Record<PRKind, string> = { weight: "Top weight", e1rm: "Est. 1RM", reps: "Reps", hold: "Hold", distance: "Distance", pace: "Pace" };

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

    if (this.mode === "activity" && !this.plugin.settings.garminOn) this.mode = "exercise";
    const modes = (["exercise", "records", "routine", "plan", "body", "activity"] as Mode[]).filter((m) => m !== "activity" || this.plugin.settings.garminOn);
    const name = (m: Mode) => m[0].toUpperCase() + m.slice(1);
    const bar = viewBar(root, "Progress");
    const go = (m: Mode) => {
      this.mode = m;
      this.render();
    };
    // Six tabs don't fit across a phone, so there the same choice is one picker in the bar.
    if (Platform.isPhone) {
      const pick = bar.createEl("select", { cls: "dropdown brewin-fitness-topbar-pick", attr: { "aria-label": "What to look at" } });
      for (const m of modes) pick.createEl("option", { text: name(m), value: m });
      pick.value = this.mode;
      pick.addEventListener("change", () => go(pick.value as Mode));
    }
    iconBtn(bar, "dumbbell", "Back to fitness", () => void this.plugin.activateDashboard());
    if (!Platform.isPhone) {
      const tabs = root.createDiv({ cls: "brewin-fitness-tabs" });
      for (const m of modes) tabs.createEl("button", { text: name(m), cls: this.mode === m ? "active" : "" }).addEventListener("click", () => go(m));
    }

    if (this.mode === "exercise") this.renderExercise(root);
    else if (this.mode === "records") this.renderRecords(root);
    else if (this.mode === "routine") this.renderRoutine(root);
    else if (this.mode === "activity") this.renderActivity(root);
    else if (this.mode === "body") this.renderBody(root);
    else this.renderPlan(root);
    root.scrollTop = scroll;
  }

  private bodyKey = "weight_kg";

  /**
   * Body: one measure over the chart weeks (the last reading each week), and under it the same weeks'
   * training volume. Two charts lined up week for week, each with its own axis.
   */
  private renderBody(root: HTMLElement): void {
    const settings = this.plugin.settings;
    const today = todayISO();
    const from = shiftISO(today, -settings.chartWeeks * 7) ?? today;
    const weeks = weeksBetween(from, today, settings.firstDayOfWeek);
    const days = notesIn(this.app, settings.dayNotesFolder)
      .filter((f) => /^\d{4}-\d{2}-\d{2}$/.test(f.basename))
      .map((f) => ({ date: f.basename, fm: (this.app.metadataCache.getFileCache(f)?.frontmatter ?? {}) }));
    const withData = BODY_MEASURES.filter((m) => bodyReadings(days, m.key, from, today).length);

    const log = () => new WellnessModal(this.app, settings, () => this.render(), BODY_FORM).open();
    const bar = root.createDiv({ cls: "brewin-fitness-body-bar" });
    const chips = bar.createDiv({ cls: "brewin-fitness-body-chips" });
    if (!withData.some((m) => m.key === this.bodyKey) && withData.length) this.bodyKey = withData[0].key;
    for (const m of withData) {
      const b = chips.createEl("button", { cls: "brewin-fitness-body-chip" + (m.key === this.bodyKey ? " is-on" : ""), text: m.label });
      b.setAttr("aria-pressed", String(m.key === this.bodyKey));
      b.addEventListener("click", () => {
        this.bodyKey = m.key;
        this.render();
      });
    }
    const add = bar.createEl("button", { cls: "brewin-fitness-body-log" });
    setIcon(add.createSpan(), "plus");
    add.createSpan({ text: "Log" });
    add.setAttr("aria-label", "Log body measurements");
    add.addEventListener("click", log);

    const measure = BODY_MEASURES.find((m) => m.key === this.bodyKey) ?? BODY_MEASURES[0];
    const lb = measure.unit === "kg" && settings.weightUnit === "lb";
    const unit = lb ? "lb" : measure.unit;
    const shown = (v: number) => Math.round((lb ? v * KG_TO_LB : v) * 10) / 10;
    const per = lastPerWeek(bodyReadings(days, measure.key, from, today), weeks, settings.firstDayOfWeek).map((v) => (v == null ? null : shown(v)));
    const t = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
    const step = 7 * 86400000;
    // Each week's point sits over that week's bar below.
    const xDomain: [number, number] = [t(weeks[0]) - step / 2, t(weeks[weeks.length - 1]) + step / 2];
    const weekLabel = this.xFormat;

    const top = root.createDiv({ cls: "brewin-fitness-chart-wrap" });
    if (!withData.length) {
      top.createDiv({ cls: "brewin-fitness-section-header", text: "Body" });
      top.createDiv({
        cls: "brewin-fitness-empty",
        text: `No weight or measurements in the last ${settings.chartWeeks} weeks. Log them with ＋ Log (they go in your day notes), or let garmin-sync bring weight from a Garmin scale.`,
      });
    } else {
      const latest = [...per].reverse().find((v) => v != null);
      const d = change(per);
      top.createDiv({
        cls: "brewin-fitness-section-header",
        text: `${measure.label}` + (latest != null ? ` · ${latest} ${unit}` : "") + (d != null ? ` · ${d > 0 ? "+" : ""}${d} ${unit} over ${settings.chartWeeks} weeks` : ""),
      });
      const points: ChartPoint[] = [];
      per.forEach((v, i) => {
        if (v != null) points.push({ x: t(weeks[i]), y: v, label: weeks[i] });
      });
      renderLineChart(top.createDiv(), { name: measure.label, points }, { xDomain, xFormat: weekLabel, yFormat: (n) => `${n}`, height: 160, minLeft: 52 });
    }

    const vol = volumePerWeek(this.plugin.sessions.getSessions(), weeks, settings.firstDayOfWeek);
    const bottom = root.createDiv({ cls: "brewin-fitness-chart-wrap" });
    bottom.createDiv({ cls: "brewin-fitness-section-header", text: `Training volume by week (${settings.weightUnit} × reps)` });
    renderBarChart(bottom.createDiv(), { name: "Volume", points: vol.map((v, i) => ({ x: t(weeks[i]), y: v, label: weeks[i] })) }, {
      xFormat: weekLabel,
      minLeft: 52,
      yFormat: (n) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : `${n}`),
      height: 140,
    });
    root.createDiv({ cls: "brewin-fitness-hint", text: "Same weeks, one above the other: each point is the last reading of its week, over that week's bar." });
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

  private xFormat = (ms: number) => dayMonth(formatISO(new Date(ms)));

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

  /** What a record says: "70 kg", "15 reps", "1:30", "5:12/km". */
  private prText(kind: PRKind, v: number): string {
    const unit = this.plugin.settings.weightUnit;
    switch (kind) {
      case "weight":
      case "e1rm":
        return `${v} ${unit}`;
      case "reps":
        return `${v} rep${v === 1 ? "" : "s"}`;
      case "hold":
        return formatClock(v);
      case "distance":
        return `${v} km`;
      case "pace":
        return `${formatPace(v)}/km`;
    }
  }

  private recordFilter = "";

  /**
   * The records board: every exercise's bests, the one with the newest record first; a ★ marks a
   * record set in the last 7 days. Tapping an exercise opens its chart.
   */
  private renderRecords(root: HTMLElement): void {
    const rows = recordBoard(this.plugin.sessions.getSessions());
    if (!rows.length) {
      root.createDiv({ cls: "brewin-fitness-empty", text: "No records yet. Log a session and your bests show up here, one row per exercise." });
      return;
    }
    const recent = shiftISO(todayISO(), -6) ?? todayISO();
    const fresh = rows.filter((r) => r.latest >= recent).length;
    root.createDiv({
      cls: "brewin-fitness-records-sum",
      text: `${rows.length} exercise${rows.length === 1 ? "" : "s"} with records` + (fresh ? ` · ★ ${fresh} new in the last 7 days` : ""),
    });
    const search = root.createEl("input", { type: "text", cls: "brewin-fitness-search brewin-fitness-records-search", placeholder: "Filter exercises…" });
    search.setAttr("aria-label", "Filter the records by exercise");
    search.value = this.recordFilter;
    const list = root.createDiv({ cls: "brewin-fitness-records" });
    const draw = () => {
      list.empty();
      const q = this.recordFilter.trim().toLowerCase();
      const shown = q ? rows.filter((r) => r.exercise.toLowerCase().includes(q)) : rows;
      if (!shown.length) list.createDiv({ cls: "brewin-fitness-empty", text: "No exercise matches." });
      for (const r of shown) {
        const row = list.createDiv({ cls: "brewin-fitness-record-row", attr: { role: "button", tabindex: "0" } });
        row.setAttr("aria-label", `${r.exercise}: ` + r.records.map((p) => `${PR_LABEL[p.kind]} ${this.prText(p.kind, p.value)} on ${p.dateISO}`).join(", ") + ". Open its chart.");
        const head = row.createDiv({ cls: "brewin-fitness-record-head" });
        head.createSpan({ cls: "brewin-fitness-record-name", text: r.exercise });
        if (r.latest >= recent) head.createSpan({ cls: "brewin-fitness-record-new", text: "★ new" });
        const chips = row.createDiv({ cls: "brewin-fitness-record-chips" });
        for (const p of r.records) {
          const chip = chips.createDiv({ cls: "brewin-fitness-pr-chip" + (p.dateISO >= recent ? " is-new" : "") });
          chip.createSpan({ cls: "brewin-fitness-pr-kind", text: PR_LABEL[p.kind] });
          chip.createSpan({ cls: "brewin-fitness-pr-val", text: this.prText(p.kind, p.value) });
          chip.createSpan({ cls: "brewin-fitness-pr-date", text: recordDate(p.dateISO) });
        }
        const open = () => {
          this.exercise = r.exercise;
          this.mode = "exercise";
          this.render();
        };
        row.addEventListener("click", open);
        row.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            open();
          }
        });
      }
    };
    search.addEventListener("input", () => {
      this.recordFilter = search.value;
      draw();
    });
    draw();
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
      chip.createSpan({ cls: "brewin-fitness-pr-date", text: recordDate(v.dateISO) });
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
    renderBarChart(chart, { name: "Adherence", points }, { xFormat: this.xFormat, yFormat: (n) => `${Math.round(n)}%`, minLeft: 52 });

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
    renderLineChart(chart2, { name: "Volume", points: volPoints }, { xFormat: this.xFormat, yFormat: (n) => String(Math.round(n)), includeZero: true, minLeft: 52 });
  }
}

/** Flag chart points whose date is a PR date. */
function markPRs(points: ChartPoint[], prDates: string[]): void {
  const set = new Set(prDates);
  for (const p of points) if (p.label && set.has(p.label)) p.pr = true;
}

/** "10 Dec". */
function dayMonth(iso: string): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${Number(iso.slice(8))} ${months[Number(iso.slice(5, 7)) - 1]}`;
}

/** A record's date, with its year when that isn't this one. */
function recordDate(iso: string): string {
  return dayMonth(iso) + (iso.slice(0, 4) === todayISO().slice(0, 4) ? "" : ` ${iso.slice(0, 4)}`);
}
