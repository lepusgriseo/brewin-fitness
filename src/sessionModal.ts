import { App, Modal, Notice, setIcon } from "obsidian";
import type BrewinFitnessPlugin from "./main";
import { shiftISO, todayISO, parseISO } from "./dates";
import { sameLink } from "./links";
import { dayList, WEEKDAYS } from "./schedule";
import { Routine } from "./types";
import { runAsync } from "./runAsync";

/**
 * Start a session: the day's scheduled sessions first, then any routine by search, then a blank one.
 *
 * The date defaults to today, with Yesterday one tap away — forgetting to log until the next morning
 * is the most common way a session goes missing, and the backlog then counts it as missed.
 */
export class SessionModal extends Modal {
  private date = todayISO();
  private query = "";
  private listEl!: HTMLElement;
  private dayEl!: HTMLElement;

  constructor(app: App, private plugin: BrewinFitnessPlugin, private onStarted: (path: string) => void, initialDate?: string) {
    super(app);
    if (initialDate) this.date = initialDate;
  }

  onOpen(): void {
    this.modalEl.addClass("brewin-fitness-window");
    const { contentEl } = this;
    contentEl.addClass("brewin-fitness-start");
    contentEl.createEl("h3", { text: "Start a session" });

    const when = contentEl.createDiv({ cls: "brewin-fitness-start-when" });
    const today = todayISO();
    const yesterday = shiftISO(today, -1) ?? today;
    const chip = (label: string, iso: string) => {
      const b = when.createEl("button", { text: label, cls: "brewin-fitness-chip-btn" });
      b.toggleClass("is-active", this.date === iso);
      b.addEventListener("click", () => {
        this.date = iso;
        this.onOpenRefresh();
      });
      return b;
    };
    chip("Today", today);
    chip("Yesterday", yesterday);
    const picker = when.createEl("input", { type: "date", cls: "brewin-fitness-start-date" });
    picker.value = this.date;
    picker.max = today;
    picker.addEventListener("change", () => {
      if (picker.value) {
        this.date = picker.value;
        this.onOpenRefresh();
      }
    });

    this.dayEl = contentEl.createDiv();
    this.drawDay();

    contentEl.createDiv({ cls: "brewin-fitness-section-header", text: "Any routine" });
    const search = contentEl.createEl("input", { type: "search", cls: "brewin-fitness-search", placeholder: "Search routines…" });
    search.value = this.query;
    search.addEventListener("input", () => {
      this.query = search.value;
      this.drawList();
    });
    this.listEl = contentEl.createDiv({ cls: "brewin-fitness-pick-list" });
    this.drawList();

    const blank = contentEl.createEl("button", { cls: "brewin-fitness-pick brewin-fitness-pick-subtle" });
    setIcon(blank.createSpan(), "plus");
    blank.createSpan({ text: "Blank session" });
    blank.addEventListener("click", () => void this.start(null));
  }

  /** Re-render the parts that depend on the chosen date, keeping the search box and its keyboard. */
  private onOpenRefresh(): void {
    this.contentEl.querySelectorAll(".brewin-fitness-chip-btn").forEach((b) => {
      const label = b.textContent;
      const iso = label === "Today" ? todayISO() : shiftISO(todayISO(), -1);
      b.toggleClass("is-active", iso === this.date);
    });
    const picker = this.contentEl.querySelector<HTMLInputElement>(".brewin-fitness-start-date");
    if (picker) picker.value = this.date;
    this.drawDay();
  }

  private drawDay(): void {
    const el = this.dayEl;
    el.empty();
    const plan = this.plugin.plans.getActivePlan();
    const slots = this.plugin.plans.slotsFor(this.date);
    const label = this.date === todayISO() ? "Today" : dayName(this.date);
    if (!plan) {
      el.createDiv({ cls: "brewin-fitness-hint", text: "No active plan: choose a routine below." });
      return;
    }
    if (!slots.length) {
      el.createDiv({ cls: "brewin-fitness-hint", text: this.plugin.plans.isRestDay(this.date) ? `${label}: rest day.` : `${label}: nothing scheduled.` });
      return;
    }
    el.createDiv({ cls: "brewin-fitness-section-header", text: `${label} · ${plan.name}` });
    for (const name of slots) {
      const logged = this.plugin.sessions.getForRoutineOnDate(name, this.date);
      const b = el.createEl("button", { cls: "brewin-fitness-pick is-scheduled" + (logged ? " is-logged" : "") });
      setIcon(b.createSpan({ cls: "brewin-fitness-pick-icon" }), logged ? (logged.status === "complete" ? "check-circle-2" : "play-circle") : "circle");
      b.createSpan({ cls: "brewin-fitness-pick-name", text: name });
      b.createSpan({ cls: "brewin-fitness-pick-meta", text: logged ? (logged.status === "complete" ? "done · open" : "continue") : "start" });
      b.addEventListener("click", () => runAsync(async () => {
        await this.plugin.startScheduledRoutine(name, this.date);
        this.close();
      }));
    }
  }

  /** Routines in the active plan first, in plan order; then the rest alphabetically. */
  private drawList(): void {
    const el = this.listEl;
    el.empty();
    const plan = this.plugin.plans.getActivePlan();
    const inPlan: string[] = [];
    if (plan) {
      for (const d of WEEKDAYS)
        for (const v of dayList(plan.schedule[d] ?? null))
          if (typeof v === "string" && v !== "rest" && !inPlan.some((x) => sameLink(x, v))) inPlan.push(v);
    }
    const rank = (r: Routine) => {
      const i = inPlan.findIndex((x) => sameLink(x, r.name));
      return i < 0 ? 1000 : i;
    };
    const q = this.query.trim().toLowerCase();
    const routines = this.plugin.routines
      .getRoutines()
      .filter((r) => !q || r.name.toLowerCase().includes(q))
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    if (!routines.length) {
      el.createDiv({ cls: "brewin-fitness-hint", text: q ? "No routine matches." : "No routines yet." });
      return;
    }
    for (const r of routines) {
      const b = el.createEl("button", { cls: "brewin-fitness-pick" });
      b.createSpan({ cls: "brewin-fitness-pick-name", text: r.name });
      b.createSpan({ cls: "brewin-fitness-pick-meta", text: `${r.exercises.length} exercise${r.exercises.length === 1 ? "" : "s"}` });
      b.addEventListener("click", () => void this.start(r));
    }
  }

  private async start(routine: Routine | null): Promise<void> {
    // A scheduled routine reuses the session already started for that day rather than duplicating it.
    if (routine) {
      const existing = this.plugin.sessions.getForRoutineOnDate(routine.name, this.date);
      if (existing) {
        this.onStarted(existing.path);
        this.close();
        return;
      }
    }
    const plan = this.plugin.plans.getActivePlan();
    const file = await this.plugin.sessions.startSession(routine, this.date, plan?.name ?? null);
    if (this.date !== todayISO()) new Notice(`Logging for ${dayName(this.date)}`);
    this.onStarted(file.path);
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** "Thu 10 Dec". */
function dayName(iso: string): string {
  const d = parseISO(iso);
  return d ? d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "") : iso;
}
