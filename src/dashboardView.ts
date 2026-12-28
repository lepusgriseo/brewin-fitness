import { ItemView, Menu, setIcon, WorkspaceLeaf } from "obsidian";
import { addBtn, iconBtn, MoreItem, moreBtn, viewBar } from "./bar";
import type BrewinFitnessPlugin from "./main";
import { formatISO, parseISO, shiftISO, todayISO, weekDates } from "./dates";
import { cooldownCount } from "./cooldown";
import { isStretch } from "./exercise";
import { hasCooldown } from "./session";
import { sessionCounts, WeekDay, weekStatus } from "./stats";
import { formatBeat, testTrend } from "./comparison";
import { exerciseProgress } from "./logging";
import { inferMeasurement } from "./setMetrics";
import { sameLink } from "./links";
import { SessionModal } from "./sessionModal";
import { renderTallyPanel } from "./tallyPanel";
import { Routine, RoutineExercise, Session } from "./types";
import { DailyDay, dailyStreak, dailyWeek } from "./daily";
import { formatBar, LadderState, ladderState, SESSIONS_TO_MOVE_UP } from "./ladder";
import { formatClock } from "./logging";
import { weeklyActivitySummary, weekDailyPoints, WeekSummary } from "./activityStats";
import { Activity } from "./activity";
import { renderBarChart } from "./charts";
import { ActivityModal } from "./activityModal";
import { BODY_FORM, WellnessModal } from "./wellnessModal";
import { runAsync } from "./runAsync";
import { IntroCounts, introSteps, nextIntroStep } from "./intro";
import { deloadCheck, slotIn } from "./deload";
import { ExerciseModal } from "./exerciseModal";
import { RoutineModal } from "./routineModal";
import { PlanModal } from "./planModal";

export const FITNESS_DASHBOARD_VIEW_TYPE = "brewin-fitness-dashboard";

export class DashboardView extends ItemView {
  private sessions: Session[] = [];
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
    // Keep your place: this re-renders whenever a session or plan changes, and used to jump to the top.
    const scroll = root.scrollTop;
    root.empty();
    root.addClass("brewin-fitness-dashboard");
    const today = todayISO();

    // One scan of the sessions per render; every section below reads from it.
    this.sessions = this.plugin.sessions.getSessions();
    this.renderToolbar(root);
    this.renderGettingStarted(root);
    // One column on a phone; side by side when the pane has the room.
    const cols = root.createDiv({ cls: "brewin-fitness-columns" });
    const day = cols.createDiv();
    const behind = cols.createDiv();
    this.renderToday(day, today);
    if (this.plugin.settings.dailyOn) this.renderDaily(day, today);
    if (this.plugin.settings.cooldownOn) this.renderCooldown(day, today);
    if (this.plugin.settings.tallyCard) this.renderTally(day);
    if (this.plugin.settings.deloadHints) this.renderDeload(day, today);
    this.renderWeek(behind, today);
    this.renderBenchmarks(behind, today);
    this.renderRecent(behind);
    if (this.plugin.settings.garminOn) this.renderActivities(behind, today);
    root.scrollTop = scroll;
  }

  private renderToolbar(root: HTMLElement): void {
    const bar = viewBar(root, "Fitness");
    iconBtn(bar, "line-chart", "Progress", () => void this.plugin.activateProgression());
    moreBtn(bar, "More for fitness", () => {
      const items: MoreItem[] = [
        { title: "Library: exercises, routines, plans", icon: "library", run: () => void this.plugin.activateLibrary() },
        { title: "Log an activity…", icon: "footprints", run: () => this.newActivity() },
        { title: "Log body measurements…", icon: "ruler", run: () => new WellnessModal(this.app, this.plugin.settings, () => this.plugin.refreshViews(), BODY_FORM).open() },
      ];
      if (this.plugin.settings.garminOn) items.push({ title: "Log today's wellness…", icon: "heart-pulse", run: () => new WellnessModal(this.app, this.plugin.settings, () => this.plugin.refreshViews()).open() });
      return items;
    });
    addBtn(bar, "Start a session", () => this.plugin.startSessionFlow());
  }

  /**
   * First use: the four things Fitness is made of, explained top-down (plan → routine → exercise →
   * session), each ticked once there is one, with a button on the one to make next (bottom-up: an
   * exercise before a routine can list it). Gone once there's one of each, or hidden in settings.
   */
  private renderGettingStarted(root: HTMLElement): void {
    if (!this.plugin.settings.gettingStarted) return;
    const counts: IntroCounts = {
      plans: this.plugin.plans.getPlans().length,
      routines: this.plugin.routines.getRoutines().length,
      exercises: this.plugin.exercises.getExercises().length,
      sessions: this.sessions.length,
    };
    const next = nextIntroStep(counts);
    if (!next) return;
    const card = root.createDiv({ cls: "brewin-fitness-intro" });
    const head = card.createDiv({ cls: "brewin-fitness-intro-head" });
    head.createDiv({ cls: "brewin-fitness-section-header", text: "Getting started" });
    const hide = head.createEl("button", { cls: "clickable-icon brewin-fitness-intro-hide" });
    setIcon(hide, "x");
    hide.setAttr("aria-label", "Hide the getting started card (it can come back in settings)");
    hide.addEventListener("click", () => runAsync(async () => {
      this.plugin.settings.gettingStarted = false;
      await this.plugin.saveSettings();
      this.render();
    }));
    card.createDiv({ cls: "brewin-fitness-hint", text: "A plan puts routines on days; a routine is a list of exercises; a session is one workout as you did it." });
    const list = card.createEl("ol", { cls: "brewin-fitness-intro-list" });
    const refresh = () => this.plugin.refreshViews();
    const make: Record<string, () => void> = {
      exercise: () => new ExerciseModal(this.app, this.plugin.exercises, this.plugin.settings, refresh).open(),
      routine: () => new RoutineModal(this.app, this.plugin, refresh).open(),
      plan: () => new PlanModal(this.app, this.plugin, refresh).open(),
      session: () => this.plugin.startSessionFlow(),
    };
    for (const step of introSteps(counts)) {
      const done = step.count > 0;
      const li = list.createEl("li", { cls: "brewin-fitness-intro-step" + (done ? " is-done" : "") + (step.kind === next ? " is-next" : "") });
      const mark = li.createSpan({ cls: "brewin-fitness-intro-mark", attr: { "aria-hidden": "true" } });
      if (done) setIcon(mark, "check");
      const body = li.createDiv({ cls: "brewin-fitness-intro-body" });
      const title = body.createDiv({ cls: "brewin-fitness-intro-title" });
      title.createSpan({ text: step.title });
      title.createSpan({ cls: "brewin-fitness-intro-count", text: done ? ` · ${step.count}` : " · none yet" });
      body.createDiv({ cls: "brewin-fitness-intro-what", text: step.what });
      if (step.kind === next) {
        const b = body.createEl("button", { cls: "mod-cta brewin-fitness-intro-btn", text: step.action });
        b.addEventListener("click", make[step.kind]);
      }
    }
    if (next === "plan") card.createDiv({ cls: "brewin-fitness-hint", text: "A plan is optional: Start runs any routine, or a session with no routine at all." });
  }

  /**
   * A lighter week, suggested when the last two weeks' missed reps or RPE have climbed. "Not this
   * week" hides it until the next week starts (kept per device).
   */
  private renderDeload(root: HTMLElement, today: string): void {
    const weekStart = formatISO(weekDates(parseISO(today)!, this.plugin.settings.firstDayOfWeek)[0]);
    const KEY = "brewin-fitness-deload-hidden";
    if (this.app.loadLocalStorage(KEY) === weekStart) return;
    const routines = new Map(this.plugin.routines.getRoutines().map((r) => [r.name.toLowerCase(), r]));
    const check = deloadCheck(this.sessions, (s, ex) => slotIn(routines.get((s.routine ?? "").toLowerCase())?.exercises, ex), today);
    if (!check.suggest) return;
    const card = root.createDiv({ cls: "brewin-fitness-deload" });
    const head = card.createDiv({ cls: "brewin-fitness-deload-head" });
    setIcon(head.createSpan({ cls: "brewin-fitness-deload-icon" }), "battery-low");
    head.createSpan({ cls: "brewin-fitness-deload-title", text: "Time for a lighter week?" });
    for (const r of check.reasons) card.createDiv({ cls: "brewin-fitness-deload-reason", text: r });
    if (check.stalling.length) card.createDiv({ cls: "brewin-fitness-hint", text: `Falling short most: ${check.stalling.join(", ")}.` });
    card.createDiv({
      cls: "brewin-fitness-deload-plan",
      text: "A deload: the same routines for a week with about half the sets and 10% less weight, then carry on where you left off.",
    });
    const hide = card.createEl("button", { cls: "brewin-fitness-deload-hide", text: "Not this week" });
    hide.addEventListener("click", () => {
      this.app.saveLocalStorage(KEY, weekStart);
      this.render();
    });
  }

  /**
   * Today: every scheduled session with one big button each — start it, continue it, or open it once
   * it is done. The plan name is the switcher, since changing plan used to take three screens.
   */
  private renderToday(root: HTMLElement, today: string): void {
    const plan = this.plugin.plans.getActivePlan();
    const card = root.createDiv({ cls: "brewin-fitness-today" });
    const head = card.createDiv({ cls: "brewin-fitness-today-head" });
    head.createDiv({ cls: "brewin-fitness-today-date", text: longDate(today) });
    const planBtn = head.createEl("button", { cls: "brewin-fitness-plan-btn" });
    planBtn.createSpan({ text: plan ? plan.name : "Choose a plan" });
    setIcon(planBtn.createSpan(), "chevrons-up-down");
    planBtn.setAttr("aria-label", "Change the active plan");
    planBtn.addEventListener("click", (e) => this.plugin.choosePlan(e));

    if (!plan) {
      card.createDiv({ cls: "brewin-fitness-hint", text: "No active plan — pick one above, or just start a session." });
      return;
    }
    const slots = this.plugin.plans.slotsFor(today);
    if (!slots.length) {
      card.createDiv({ cls: "brewin-fitness-today-rest", text: this.plugin.plans.isRestDay(today) ? "Rest day" : "Nothing scheduled today" });
    }
    for (const routine of slots) {
      const logged = this.sessions.find((s) => s.date === today && sameLink(s.routine, routine)) ?? null;
      const row = card.createDiv({ cls: "brewin-fitness-today-slot" + (logged?.status === "complete" ? " is-done" : "") });
      const info = row.createDiv({ cls: "brewin-fitness-today-info" });
      info.createDiv({ cls: "brewin-fitness-today-routine", text: routine });
      if (logged) info.createDiv({ cls: "brewin-fitness-today-flag", text: logged.status === "complete" ? "done" : this.progressText(logged) });
      const b = row.createEl("button", { cls: logged?.status === "complete" ? "" : "mod-cta", text: logged ? (logged.status === "complete" ? "Open" : "Continue") : "Start" });
      b.addEventListener("click", () => runAsync(async () => (logged ? this.plugin.openSession(logged.path) : this.plugin.startScheduledRoutine(routine, today))));
    }
    // The day's tally and the daily workout have their own cards; neither is an unplanned session.
    for (const s of this.sessions.filter((x) => x.date === today && x.kind !== "tally" && x.kind !== "daily")) {
      if (s.routine && slots.some((r) => sameLink(r, s.routine))) continue;
      const row = card.createDiv({ cls: "brewin-fitness-today-slot is-extra" });
      const info = row.createDiv({ cls: "brewin-fitness-today-info" });
      info.createDiv({ cls: "brewin-fitness-today-routine", text: s.routine ?? "Ad-hoc" });
      info.createDiv({ cls: "brewin-fitness-today-flag", text: s.status === "complete" ? "extra · done" : "extra · " + this.progressText(s) });
      row.createEl("button", { text: "Open" }).addEventListener("click", () => runAsync(async () => this.plugin.openSession(s.path)));
    }
  }

  /**
   * The daily workout, outside the plan: one button, the streak and this week's days, then each
   * ladder with where it stands. Once a step has been cleared two sessions running, its row offers
   * the next one; nothing moves until you say so.
   */
  private renderDaily(root: HTMLElement, today: string): void {
    const { settings } = this.plugin;
    const routine = this.plugin.dailyRoutine();
    const card = root.createDiv({ cls: "brewin-fitness-today brewin-fitness-daily" });
    const head = card.createDiv({ cls: "brewin-fitness-today-head" });
    head.createDiv({ cls: "brewin-fitness-today-date brewin-fitness-daily-title", text: "Daily" });
    const pick = head.createEl("button", { cls: "brewin-fitness-plan-btn" });
    pick.createSpan({ text: routine ? routine.name : "Choose a routine" });
    setIcon(pick.createSpan(), "chevrons-up-down");
    pick.setAttr("aria-label", "Change the daily workout");
    pick.addEventListener("click", (e) => this.plugin.chooseDaily(e));
    if (!routine) {
      card.createDiv({ cls: "brewin-fitness-hint", text: "A workout done every day outside the plan: a foundation the plan builds on. Pick a routine above." });
      return;
    }

    const week = dailyWeek(this.sessions, today, settings.dailyDays, settings.firstDayOfWeek);
    const streak = dailyStreak(this.sessions, today, settings.dailyDays);
    const todays = week.find((d) => d.isToday);
    const session = todays?.sessionPath ? this.sessions.find((s) => s.path === todays.sessionPath) ?? null : null;

    const row = card.createDiv({ cls: "brewin-fitness-today-slot" + (session?.status === "complete" ? " is-done" : "") });
    const info = row.createDiv({ cls: "brewin-fitness-today-info" });
    const line = info.createDiv({ cls: "brewin-fitness-daily-streak" });
    line.createSpan({ cls: "brewin-fitness-daily-streak-num", text: streak.current ? `${streak.current} ${streak.current === 1 ? "day" : "days"} in a row` : "No streak yet" });
    if (streak.best > streak.current) line.createSpan({ cls: "brewin-fitness-today-flag", text: `best ${streak.best}` });
    const flag =
      session?.status === "complete"
        ? "Done today"
        : session
          ? this.progressText(session)
          : todays?.state === "off"
            ? "Day off: it's optional today"
            : "Not done yet today";
    info.createDiv({ cls: "brewin-fitness-today-flag", text: flag });
    const go = row.createEl("button", {
      cls: session?.status === "complete" ? "" : "mod-cta",
      text: session ? (session.status === "complete" ? "Open" : "Continue") : "Start",
    });
    go.addEventListener("click", () => void this.plugin.startDaily(today));

    const strip = card.createDiv({ cls: "brewin-fitness-daily-week" });
    for (const day of week) this.renderDailyDay(strip, day, today);

    const typeOf = (name: string) => this.plugin.exercises.getByName(name)?.measurementType ?? "bodyweight-reps";
    const ladders = routine.exercises
      .map((slot, index) => ({ slot, index, state: ladderState(slot, routine.name, this.sessions, typeOf) }))
      .filter((x): x is { slot: RoutineExercise; index: number; state: LadderState } => x.state != null);
    if (ladders.length) {
      const list = card.createDiv({ cls: "brewin-fitness-ladders" });
      for (const l of ladders) this.renderLadder(list, routine, l.slot, l.index, l.state);
    }
  }

  private renderDailyDay(strip: HTMLElement, day: DailyDay, today: string): void {
    const d = parseISO(day.date)!;
    const cell = strip.createEl("button", { cls: "brewin-fitness-daily-day" + (day.isToday ? " is-today" : "") });
    cell.createDiv({ cls: "brewin-fitness-week-name", text: DAY_LETTERS[d.getUTCDay()] });
    const dot = cell.createSpan({ cls: "brewin-fitness-dot" });
    // A missed day is drawn faint, not red: it ends a streak, it isn't owed.
    dot.addClass(day.state === "done" ? "is-done" : day.state === "missed" ? "is-skipped" : day.state === "off" ? "is-rest" : day.state === "today" ? "is-today" : "is-upcoming");
    const words = { done: "done", missed: "not done", today: "to do today", upcoming: "to come", off: "day off" }[day.state];
    cell.setAttr("aria-label", `${longDate(day.date)}: ${words}`);
    if (day.date > today) {
      cell.disabled = true;
      return;
    }
    // A past day without one starts it on that day: logging one you did but forgot to record.
    cell.addEventListener("click", () => runAsync(async () => (day.sessionPath ? this.plugin.openSession(day.sessionPath) : void this.plugin.startDaily(day.date))));
  }

  private renderLadder(list: HTMLElement, routine: Routine, slot: RoutineExercise, index: number, state: LadderState): void {
    const row = list.createDiv({ cls: "brewin-fitness-ladder" + (state.ready ? " is-ready" : "") });
    const main = row.createDiv({ cls: "brewin-fitness-ladder-main", attr: { role: "button", tabindex: "0" } });
    const top = main.createDiv({ cls: "brewin-fitness-ladder-top" });
    top.createSpan({ cls: "brewin-fitness-ladder-name", text: slot.exercise });
    top.createSpan({ cls: "brewin-fitness-ladder-step", text: state.index >= 0 ? `${state.index + 1}/${state.rungs.length}` : `–/${state.rungs.length}` });
    const fmt = (v: number) => (state.bar?.field === "duration" ? formatClock(v) : String(v));
    const sub =
      state.index < 0
        ? "Not on its ladder: tap to pick a step"
        : state.ready
          ? `Ready for ${state.next}`
          : !state.next
            ? `Top of the ladder${state.last != null ? ` · last ${fmt(state.last)}` : ""}`
            : state.bar
              ? [
                  state.last != null ? `last ${fmt(state.last)}` : "not done yet",
                  `aim ${Math.max(1, slot.targetSets ?? 1) > 1 ? `${slot.targetSets} × ` : ""}${formatBar(state.bar)}`,
                  `${state.streak}/${SESSIONS_TO_MOVE_UP} sessions`,
                ].join(" · ")
              : `next: ${state.next}`;
    main.createDiv({ cls: "brewin-fitness-ladder-sub", text: sub });
    main.setAttr("aria-label", `${slot.exercise}, ${sub}. Choose a step`);
    const menu = (evt: MouseEvent | KeyboardEvent) => {
      const m = new Menu();
      state.rungs.forEach((rung, i) =>
        m.addItem((item) =>
          item
            .setTitle(`${i + 1}. ${rung}`)
            .setChecked(i === state.index)
            .onClick(() => void this.plugin.setRung(routine, index, slot.exercise, rung))
        )
      );
      if (evt instanceof MouseEvent) m.showAtMouseEvent(evt);
      else {
        const r = main.getBoundingClientRect();
        m.showAtPosition({ x: r.left, y: r.bottom });
      }
    };
    main.addEventListener("click", menu);
    main.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        menu(e);
      }
    });
    if (state.ready && state.next) {
      const next = state.next;
      const up = row.createEl("button", { cls: "mod-cta brewin-fitness-ladder-up", text: "Move up" });
      up.setAttr("aria-label", `Move ${slot.exercise} up to ${next}`);
      up.addEventListener("click", () => runAsync(async () => {
        up.disabled = true;
        await this.plugin.setRung(routine, index, slot.exercise, next);
      }));
    }
  }

  /** Small sets through the day — one tap per set, with the hours that are done filled in. */
  /**
   * The cool-down, where the Tally card used to be: how many of this week's finished workouts had
   * one, and a button for today's when it hasn't.
   */
  private renderCooldown(root: HTMLElement, today: string): void {
    const settings = this.plugin.settings;
    const week = weekDates(parseISO(today)!, settings.firstDayOfWeek).map(formatISO);
    const count = cooldownCount(this.sessions, week[0], week[week.length - 1]);
    const candidate = this.plugin.cooldownCandidate(today);
    const hasStretches = this.plugin.exercises.getExercises().some(isStretch);
    if (!hasStretches && !count.done && !settings.cooldownOffer) return;

    root.createDiv({ cls: "brewin-fitness-section-header", text: "Cool-down this week" });
    const card = root.createDiv({ cls: "brewin-fitness-today brewin-fitness-cooldown-week" });
    if (!hasStretches) {
      card.createDiv({ cls: "brewin-fitness-hint", text: "Give exercises the type Stretch in the library, and finishing a workout offers a few minutes of stretches for the muscles it worked." });
      return;
    }
    const row = card.createDiv({ cls: "brewin-fitness-today-slot" });
    const info = row.createDiv({ cls: "brewin-fitness-today-info" });
    info.createDiv({
      cls: "brewin-fitness-today-routine",
      text: count.of ? `${count.done} of ${count.of} ${count.of === 1 ? "workout" : "workouts"} cooled down` : "No workouts finished yet",
    });
    if (candidate) {
      info.createDiv({ cls: "brewin-fitness-today-flag", text: `${candidate.routine ?? "Today's session"}: finished, not cooled down` });
      const go = row.createEl("button", { cls: "mod-cta" });
      setIcon(go.createSpan(), "wind");
      go.createSpan({ text: "Cool down" });
      go.addEventListener("click", () => runAsync(async () => this.plugin.cooldownAfter(candidate.path)));
    } else if (this.sessions.some((x) => x.date === today && x.kind !== "tally" && x.status === "complete" && hasCooldown(x))) {
      info.createDiv({ cls: "brewin-fitness-today-flag", text: "Done after today's workout" });
    }
  }

  private renderTally(root: HTMLElement): void {
    root.createDiv({ cls: "brewin-fitness-section-header", text: "Tally today" });
    renderTallyPanel(root, this.plugin, () => this.render(), { week: true });
  }

  private newActivity(): void {
    new ActivityModal(this.app, this.plugin.activities, () => this.render()).open();
  }

  private progressText(s: Session): string {
    const groups = new Map<string, Session["sets"]>();
    for (const set of s.sets) {
      const key = [...groups.keys()].find((k) => sameLink(k, set.exercise)) ?? set.exercise;
      groups.set(key, [...(groups.get(key) ?? []), set]);
    }
    let done = 0;
    for (const [name, sets] of groups) {
      const type = this.plugin.exercises.getByName(name)?.measurementType ?? inferMeasurement(sets[0]);
      const p = exerciseProgress(sets, type);
      if (p.total && p.done === p.total) done++;
    }
    return `${done}/${groups.size} exercises`;
  }

  /**
   * The week at a glance: a dot per scheduled session, filled when done, crossed when missed. Tap a
   * day to open what was logged — or to log a session you forgot, on the day it actually happened.
   */
  private renderWeek(root: HTMLElement, today: string): void {
    const plan = this.plugin.plans.getActivePlan();
    if (!plan) return;
    const week = weekStatus(plan, this.sessions, today, this.plugin.settings.firstDayOfWeek);
    const done = week.reduce((n, d) => n + d.slots.filter((s) => s.state === "done").length, 0);
    const total = week.reduce((n, d) => n + d.slots.length, 0);
    const header = root.createDiv({ cls: "brewin-fitness-section-header" });
    header.setText(`This week: ${done} of ${total} sessions`);
    const strip = root.createDiv({ cls: "brewin-fitness-week" });
    for (const day of week) {
      const cell = strip.createEl("button", { cls: "brewin-fitness-week-day" + (day.isToday ? " is-today" : "") });
      const d = parseISO(day.date)!;
      cell.createDiv({ cls: "brewin-fitness-week-name", text: DAY_LETTERS[d.getUTCDay()] });
      cell.createDiv({ cls: "brewin-fitness-week-num", text: String(d.getUTCDate()) });
      const dots = cell.createDiv({ cls: "brewin-fitness-week-dots" });
      if (day.rest && !day.slots.length && !day.extras.length) dots.createSpan({ cls: "brewin-fitness-dot is-rest" });
      for (const s of day.slots) dots.createSpan({ cls: `brewin-fitness-dot is-${s.state}` });
      for (let i = 0; i < day.extras.length; i++) dots.createSpan({ cls: "brewin-fitness-dot is-extra" });
      cell.setAttr("aria-label", this.dayLabel(day));
      cell.addEventListener("click", (e) => this.dayMenu(e, day));
    }
  }

  private dayLabel(day: WeekDay): string {
    if (!day.slots.length) return `${longDate(day.date)}: ${day.rest ? "rest" : "nothing scheduled"}`;
    return `${longDate(day.date)}: ` + day.slots.map((s) => `${s.routine} ${s.state}`).join(", ");
  }

  private dayMenu(evt: MouseEvent, day: WeekDay): void {
    const menu = new Menu();
    const future = day.date > todayISO();
    for (const s of day.slots) {
      if (s.sessionPath) {
        menu.addItem((i) => i.setTitle(`Open ${s.routine}`).setIcon("check-circle-2").onClick(() => this.plugin.openSession(s.sessionPath!)));
      } else if (!future) {
        menu.addItem((i) =>
          i
            .setTitle(`${s.state === "missed" ? "Log missed" : "Start"} ${s.routine}`)
            .setIcon(s.state === "missed" ? "history" : "play")
            .onClick(() => this.plugin.startScheduledRoutine(s.routine, day.date))
        );
      } else {
        menu.addItem((i) => i.setTitle(`${s.routine}: to come`).setIcon("calendar").setDisabled(true));
      }
    }
    for (const x of day.extras) {
      menu.addItem((i) => i.setTitle(`Open ${x.routine ?? "ad-hoc session"}`).setIcon("plus-circle").onClick(() => this.plugin.openSession(x.path)));
    }
    if (!future) {
      if (day.slots.length || day.extras.length) menu.addSeparator();
      menu.addItem((i) =>
        i.setTitle("Log another session…").setIcon("plus").onClick(() =>
          new SessionModal(this.app, this.plugin, (path) => runAsync(async () => this.plugin.openSession(path)), day.date).open()
        )
      );
    }
    menu.showAtMouseEvent(evt);
  }

  /**
   * The test results — every exercise typed "Test" in the catalog — with the latest number against
   * the one before. This is the "watch them move" line the weekly plan asks for.
   */
  private renderBenchmarks(root: HTMLElement, today: string): void {
    const tomorrow = shiftISO(today, 1) ?? today;
    const sessions = this.sessions;
    const rows = this.plugin.exercises
      .getExercises()
      .filter((e) => e.exerciseType.toLowerCase() === "test")
      .map((e) => ({ e, trend: testTrend(sessions, e.name, e.measurementType, tomorrow) }))
      .filter((r) => r.trend != null);
    if (!rows.length) return;
    root.createDiv({ cls: "brewin-fitness-section-header", text: "Benchmarks" });
    const card = root.createDiv({ cls: "brewin-fitness-bench" });
    for (const { e, trend } of rows) {
      const t = trend!;
      const row = card.createDiv({ cls: "brewin-fitness-bench-row" });
      row.createSpan({ cls: "brewin-fitness-bench-name", text: e.name.replace(/\s*\(test\)\s*$/i, "").replace(/\s+test$/i, "") });
      row.createSpan({ cls: "brewin-fitness-bench-val", text: formatBeat(t.latest, t.field) });
      const d = row.createSpan({ cls: "brewin-fitness-delta" + (t.verdict ? ` ${t.verdict}` : "") });
      if (t.verdict && t.previous != null) {
        d.setText(t.verdict === "same" ? "=" : `${t.verdict === "better" ? "▲" : "▼"} ${formatBeat(Math.abs(t.latest - t.previous), t.field)}`);
        d.setAttr("aria-label", `Previous ${formatBeat(t.previous, t.field)} on ${t.previousDate ? shortDate(t.previousDate) : "an earlier day"}`);
      } else {
        d.setText("first");
      }
      row.createSpan({ cls: "brewin-fitness-bench-date", text: shortDate(t.latestDate) });
    }
  }

  private renderRecent(root: HTMLElement): void {
    root.createDiv({ cls: "brewin-fitness-section-header", text: "Recent sessions" });
    const recent = [...this.sessions]
      .filter(sessionCounts)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
      .slice(0, 8);
    if (!recent.length) {
      root.createDiv({ cls: "brewin-fitness-empty", text: "No sessions logged yet." });
      return;
    }
    for (const s of recent) {
      const row = root.createDiv({ cls: "brewin-fitness-recent-row" });
      row.addEventListener("click", () => runAsync(async () => this.plugin.openSession(s.path)));
      row.createSpan({ cls: "brewin-fitness-recent-date", text: shortDate(s.date) });
      row.createSpan({ cls: "brewin-fitness-recent-name", text: s.routine ?? "Ad-hoc" });
      const exercises = new Set(s.sets.map((x) => x.exercise.toLowerCase())).size;
      row.createSpan({ cls: "brewin-fitness-recent-meta", text: `${exercises} ex · ${s.sets.length} sets` });
      if (s.status !== "complete") row.createSpan({ cls: "brewin-fitness-badge", text: "open" });
    }
  }

  private renderActivities(root: HTMLElement, today: string): void {
    const activities = this.plugin.activities.getActivities();

    const header = root.createDiv({ cls: "brewin-fitness-section-header" });
    header.setText("Activities");
    header.createEl("button", { text: "Log one", cls: "brewin-fitness-link", attr: { "aria-label": "Log an activity by hand" } }).addEventListener("click", () => this.newActivity());

    if (!activities.length) {
      root.createDiv({
        cls: "brewin-fitness-empty",
        text: "No activities yet. Run garmin-sync, or log one by hand.",
      });
      return;
    }

    const wk = weeklyActivitySummary(activities, today, this.plugin.settings.firstDayOfWeek);
    this.renderWeekAnalytics(root, wk, activities, today);

    // "Recent" is the rolling all-time list, older items only — this week's are above.
    const seen = new Set(wk.activities);
    // Newest first — this listed 2023 and 2024 entries as "Recent" because it kept file order.
    const older = activities
      .filter((a) => !seen.has(a))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
      .slice(0, 8);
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
    if (wk.durationMin) stats.push(wk.durationMin < 60 ? `${wk.durationMin} min` : `${Math.floor(wk.durationMin / 60)}h ${wk.durationMin % 60}m`);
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
    row.createSpan({ cls: "brewin-fitness-recent-date", text: shortDate(a.date) });
    row.createSpan({ cls: "brewin-fitness-recent-name", text: a.label });
    const meta: string[] = [];
    if (a.distanceKm) meta.push(`${a.distanceKm} km`);
    if (a.durationMin) meta.push(`${Math.round(a.durationMin)} min`);
    if (a.avgHr) meta.push(`${a.avgHr} bpm`);
    row.createSpan({ cls: "brewin-fitness-recent-meta", text: meta.join(" · ") || a.title });
    if (a.source === "manual") row.createSpan({ cls: "brewin-fitness-badge", text: "manual" });
  }
}

const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function longDate(iso: string): string {
  const d = parseISO(iso);
  return d ? `${DAY_NAMES[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : iso;
}

function shortDate(iso: string): string {
  const d = parseISO(iso);
  return d ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : iso;
}
