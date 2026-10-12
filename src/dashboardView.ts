import { ItemView, WorkspaceLeaf } from "obsidian";
import type BrewinFitnessPlugin from "./main";
import { todayISO } from "./dates";
import { WEEKDAY_LABELS, weekdayKey } from "./schedule";
import { sessionVolume } from "./stats";
import { weeklyActivitySummary, weekDailyPoints, WeekSummary } from "./activityStats";
import { Activity } from "./activity";
import { renderBarChart } from "./charts";
import { ActivityModal } from "./activityModal";
import { PlanModal } from "./planModal";

export const FITNESS_DASHBOARD_VIEW_TYPE = "brewin-fitness-dashboard";

export class DashboardView extends ItemView {
  constructor(leaf: WorkspaceLeaf, private plugin: BrewinFitnessPlugin) {
    super(leaf);
  }

  getViewType(): string {
    return FITNESS_DASHBOARD_VIEW_TYPE;
  }
  getDisplayText(): string {
    return "Fitness";
  }
  getIcon(): string {
    return "dumbbell";
  }

  async onOpen(): Promise<void> {
    this.render();
  }

  render(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("brewin-fitness-dashboard");
    const today = todayISO();

    // Toolbar
    const bar = root.createDiv({ cls: "brewin-fitness-toolbar" });
    bar.createEl("button", { text: "＋ Session", cls: "mod-cta" }).addEventListener("click", () => this.plugin.startSessionFlow());
    bar.createEl("button", { text: "Library" }).addEventListener("click", () => this.plugin.activateLibrary());
    bar.createEl("button", { text: "📈" }).addEventListener("click", () => this.plugin.activateProgression());
    bar.createEl("button", { text: "⟳" }).addEventListener("click", () => this.render());

    // Today card
    const plan = this.plugin.plans.getActivePlan();
    const wk = weekdayKey(today);
    const card = root.createDiv({ cls: "brewin-fitness-today" });
    card.createDiv({ cls: "brewin-fitness-today-date", text: `${wk ? WEEKDAY_LABELS[wk] : ""} · ${today}` });

    if (!plan) {
      card.createDiv({ cls: "brewin-fitness-hint", text: "No active plan. Create a plan to schedule your week." });
      card.createEl("button", { text: "＋ New plan", cls: "mod-cta" }).addEventListener("click", () =>
        new PlanModal(this.app, this.plugin, () => this.plugin.refreshViews()).open()
      );
    } else {
      card.createDiv({ cls: "brewin-fitness-today-plan", text: `Plan: ${plan.name}` });
      const slots = this.plugin.plans.slotsFor(today);

      if (slots.length === 0) {
        const rest = this.plugin.plans.isRestDay(today);
        card.createDiv({ cls: "brewin-fitness-today-rest", text: rest ? "🛌 Rest day" : "Nothing scheduled today" });
        card.createEl("button", { text: "Start a session anyway" }).addEventListener("click", () => this.plugin.startSessionFlow());
      } else {
        // A day can hold a morning and an evening session, so each scheduled routine gets its own
        // row: open it if it is already going, start it if it is not.
        for (const routine of slots) {
          const row = card.createDiv({ cls: "brewin-fitness-today-slot" });
          const logged = this.plugin.sessions.getForRoutineOnDate(routine, today);
          row.createSpan({ cls: "brewin-fitness-today-routine", text: routine });
          if (logged) {
            row.createSpan({ cls: "brewin-fitness-today-flag", text: logged.status === "complete" ? "✓ done" : "in progress" });
            row.createEl("button", { text: "Open" }).addEventListener("click", () => this.plugin.openSession(logged.path));
          } else {
            row.createEl("button", { text: "Start", cls: "mod-cta" }).addEventListener("click", () => this.plugin.startScheduledRoutine(routine, today));
          }
        }
        // Anything logged today that the plan did not ask for — an extra or a swapped session.
        for (const s of this.plugin.sessions.getAllForDate(today)) {
          if (s.routine && slots.some((r) => r.toLowerCase() === s.routine!.toLowerCase())) continue;
          const row = card.createDiv({ cls: "brewin-fitness-today-slot" });
          row.createSpan({ cls: "brewin-fitness-today-routine", text: s.routine ?? "Ad-hoc" });
          row.createSpan({ cls: "brewin-fitness-today-flag", text: "unplanned" });
          row.createEl("button", { text: "Open" }).addEventListener("click", () => this.plugin.openSession(s.path));
        }
      }
    }

    // Recent sessions
    root.createDiv({ cls: "brewin-fitness-section-header", text: "Recent sessions" });
    const recent = this.plugin.sessions
      .getSessions()
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
      .slice(0, 8);

    if (!recent.length) {
      root.createDiv({ cls: "brewin-fitness-empty", text: "No sessions logged yet." });
    } else {
      for (const s of recent) {
        const row = root.createDiv({ cls: "brewin-fitness-recent-row" });
        row.addEventListener("click", () => this.plugin.openSession(s.path));
        row.createSpan({ cls: "brewin-fitness-recent-date", text: s.date });
        row.createSpan({ cls: "brewin-fitness-recent-name", text: s.routine ?? "Ad-hoc" });
        const done = s.sets.filter((x) => x.done).length;
        row.createSpan({
          cls: "brewin-fitness-recent-meta",
          text: `${done}/${s.sets.length} sets · vol ${Math.round(sessionVolume(s))}`,
        });
        if (s.status !== "complete") row.createSpan({ cls: "brewin-fitness-badge", text: "active" });
      }
    }

    this.renderActivities(root, today);
  }

  private renderActivities(root: HTMLElement, today: string): void {
    const activities = this.plugin.activities.getActivities();

    const header = root.createDiv({ cls: "brewin-fitness-section-header" });
    header.setText("Activities");
    const add = header.createEl("button", { text: "＋", cls: "brewin-fitness-inline-add" });
    add.setAttr("aria-label", "Log an activity by hand");
    add.addEventListener("click", () =>
      new ActivityModal(this.app, this.plugin.activities, () => this.render()).open(),
    );

    if (!activities.length) {
      root.createDiv({
        cls: "brewin-fitness-empty",
        text: "No activities yet — run garmin-sync, or ＋ to log one.",
      });
      return;
    }

    const wk = weeklyActivitySummary(activities, today, this.plugin.settings.firstDayOfWeek);
    this.renderWeekAnalytics(root, wk, activities, today);

    // "Recent" is the rolling all-time list, older items only — this week's are above.
    const seen = new Set(wk.activities);
    const older = activities.filter((a) => !seen.has(a)).slice(0, 8);
    if (older.length) {
      root.createDiv({ cls: "brewin-fitness-section-header brewin-fitness-subheader", text: "Recent" });
      for (const a of older) this.renderActivityRow(root, a);
    }
  }

  /** "How many this week" + a breakdown, a 7-day mini chart, and the week's own log. */
  private renderWeekAnalytics(root: HTMLElement, wk: WeekSummary, all: Activity[], today: string): void {
    const card = root.createDiv({ cls: "brewin-fitness-week-card" });
    card.createDiv({
      cls: "brewin-fitness-week-count",
      text: `${wk.count} ${wk.count === 1 ? "activity" : "activities"} this week`,
    });

    if (!wk.count) {
      card.createDiv({ cls: "brewin-fitness-hint", text: "Nothing logged yet this week." });
      return;
    }

    const stats: string[] = [];
    if (wk.distanceKm) stats.push(`${wk.distanceKm} km`);
    if (wk.durationMin) stats.push(`${Math.floor(wk.durationMin / 60)}h ${wk.durationMin % 60}m`);
    if (wk.calories) stats.push(`${wk.calories} kcal`);
    if (wk.avgHr) stats.push(`${wk.avgHr} bpm avg`);
    if (wk.trainingLoad) stats.push(`load ${wk.trainingLoad}`);
    if (stats.length) card.createDiv({ cls: "brewin-fitness-activity-week", text: stats.join(" · ") });

    if (wk.byLabel.length > 1) {
      const bd = card.createDiv({ cls: "brewin-fitness-week-breakdown" });
      for (const b of wk.byLabel) {
        bd.createSpan({
          cls: "brewin-fitness-chip",
          text: b.distanceKm ? `${b.label} ×${b.count} · ${b.distanceKm}km` : `${b.label} ×${b.count}`,
        });
      }
    }

    // A 7-day mini chart — distance if anything logged one this week, else duration.
    const metric = wk.distanceKm > 0 ? "distanceKm" : "durationMin";
    const points = weekDailyPoints(all, today, this.plugin.settings.firstDayOfWeek, metric);
    if (points.some((p) => p.y > 0)) {
      // No `height` override — every chart in the plugin shares DEFAULT_CHART_HEIGHT so
      // the dashboard's mini chart and the Progression tab's charts read consistently.
      const chart = card.createDiv({ cls: "brewin-fitness-chart-wrap brewin-fitness-week-chart" });
      renderBarChart(
        chart,
        { name: metric === "distanceKm" ? "Distance (km)" : "Duration (min)", points },
        { yFormat: (n) => String(Math.round(n * 10) / 10) },
      );
    }

    for (const a of wk.activities) this.renderActivityRow(card, a);
  }

  private renderActivityRow(parent: HTMLElement, a: Activity): void {
    const row = parent.createDiv({ cls: "brewin-fitness-recent-row" });
    row.addEventListener("click", () => this.plugin.openFile(a.path));
    row.createSpan({ cls: "brewin-fitness-recent-date", text: a.date });
    row.createSpan({ cls: "brewin-fitness-recent-name", text: a.label });
    const meta: string[] = [];
    if (a.distanceKm) meta.push(`${a.distanceKm} km`);
    if (a.durationMin) meta.push(`${Math.round(a.durationMin)} min`);
    if (a.avgHr) meta.push(`${a.avgHr} bpm`);
    row.createSpan({ cls: "brewin-fitness-recent-meta", text: meta.join(" · ") || a.title });
    if (a.source === "manual") row.createSpan({ cls: "brewin-fitness-badge", text: "manual" });
  }
}
