import { Menu, Notice, setIcon } from "obsidian";
import type BrewinFitnessPlugin from "./main";
import { ExercisePicker } from "./exercisePicker";
import { formatTally, hourStrip, tallyAmount, tallyDay, tallyField, TallyField, totalsByDay, wakingHours } from "./tally";
import { formatISO, parseISO, todayISO, weekDates } from "./dates";
import { MeasurementType } from "./types";
import { runAsync } from "./runAsync";

/** An amount changed with − / + before logging, per exercise, until the plugin reloads. */
const nextAmount = new Map<string, number>();

const STEP: Record<TallyField, number> = { reps: 1, duration: 5, distance: 0.5 };
const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];

/**
 * Today's tally: one card per pinned exercise with a big "+10", today's total, and a strip of
 * waking hours that fills in as the day goes — the trial is "ten every hour", so the strip is the
 * honest scoreboard. Shared by the dashboard and the quick-log window, so the two never disagree.
 */
export function renderTallyPanel(parent: HTMLElement, plugin: BrewinFitnessPlugin, redraw: () => void, opts: { week?: boolean } = {}): void {
  const s = plugin.settings;
  const today = todayISO();
  const history = plugin.tallies.history();
  const day = plugin.tallies.day(today);
  const hours = wakingHours(s.tallyDayStart, s.tallyDayEnd);
  const clock = new Date();
  const now = clock.getHours() * 60 + clock.getMinutes();

  const list = parent.createDiv({ cls: "brewin-fitness-tally" });
  if (!s.tallyExercises.length) {
    list.createDiv({ cls: "brewin-fitness-hint", text: "Pin an exercise to tally small sets through the day — ten push-ups every hour, say." });
  }

  for (const name of s.tallyExercises) {
    const ex = plugin.exercises.getByName(name);
    const type: MeasurementType = ex?.measurementType ?? "bodyweight-reps";
    const field = tallyField(type);
    const label = ex?.name ?? name;
    const t = tallyDay(day, label, type);
    const amount = nextAmount.get(label.toLowerCase()) ?? tallyAmount(history, label, type);

    const row = list.createDiv({ cls: "brewin-fitness-tally-row" });
    const head = row.createDiv({ cls: "brewin-fitness-tally-head" });
    const info = head.createDiv({ cls: "brewin-fitness-tally-info" });
    info.createDiv({ cls: "brewin-fitness-tally-name", text: label });
    info.createDiv({
      cls: "brewin-fitness-tally-meta",
      text: t.sets ? `${formatTally(t.total, type)} today · ${t.sets} set${t.sets === 1 ? "" : "s"} · last ${t.last ?? "—"}` : "Nothing yet today",
    });
    const more = head.createEl("button", { cls: "clickable-icon brewin-fitness-tally-more" });
    setIcon(more, "more-horizontal");
    more.setAttr("aria-label", `${label} options`);
    more.addEventListener("click", (e) => rowMenu(e, plugin, label, redraw));

    const ctl = row.createDiv({ cls: "brewin-fitness-tally-ctl" });
    const minus = ctl.createEl("button", { cls: "brewin-fitness-tally-step", text: "−" });
    const go = ctl.createEl("button", { cls: "mod-cta brewin-fitness-tally-go", text: `+${formatTally(amount, type)}` });
    const plus = ctl.createEl("button", { cls: "brewin-fitness-tally-step", text: "+" });
    minus.setAttr("aria-label", `Smaller ${label} set`);
    plus.setAttr("aria-label", `Bigger ${label} set`);
    go.setAttr("aria-label", `Log ${formatTally(amount, type)} ${label}`);
    const adjust = (dir: number) => {
      const next = Math.max(STEP[field], Math.round((amount + dir * STEP[field]) * 100) / 100);
      nextAmount.set(label.toLowerCase(), next);
      redraw();
    };
    minus.addEventListener("click", () => adjust(-1));
    plus.addEventListener("click", () => adjust(1));
    go.addEventListener("click", () => {
      void plugin.logTally(label, amount);
      redraw();
    });

    // One cell per waking hour: filled once a set is logged in it, outlined for the hour you are in.
    if (hours.length) {
      const strip = row.createDiv({ cls: "brewin-fitness-tally-hours" });
      const cells = strip.createDiv({ cls: "brewin-fitness-tally-cells" });
      for (const h of hourStrip(t, hours, now, true)) {
        const cell = cells.createSpan({ cls: `brewin-fitness-hour is-${h.state}` });
        cell.setAttr("aria-label", `${String(h.hour).padStart(2, "0")}:00 — ${h.state}`);
      }
      const done = hours.filter((h) => t.hours.has(h)).length;
      strip.createSpan({ cls: "brewin-fitness-tally-count", text: `${done}/${hours.length} h` });
    }

    // The week so far, for watching a trial.
    if (opts.week) {
      const dates = weekDates(parseISO(today)!, s.firstDayOfWeek).map(formatISO);
      const totals = totalsByDay(history, label, type, dates);
      const wk = row.createDiv({ cls: "brewin-fitness-tally-week" });
      dates.forEach((d, i) => {
        const cell = wk.createDiv({ cls: "brewin-fitness-tally-weekday" + (d === today ? " is-today" : "") });
        cell.createDiv({ cls: "brewin-fitness-tally-weekday-name", text: DAY_LETTERS[parseISO(d)!.getUTCDay()] });
        cell.createDiv({ cls: "brewin-fitness-tally-weekday-total", text: totals[i] ? formatTally(totals[i], type) : "·" });
      });
    }
  }

  const add = list.createEl("button", { cls: "brewin-fitness-tally-add" });
  setIcon(add.createSpan(), "plus");
  add.createSpan({ text: "Tally another exercise" });
  add.addEventListener("click", () =>
    new ExercisePicker(plugin.app, plugin.exercisesByRecency(), (ex) => runAsync(async () => {
      if (!plugin.settings.tallyExercises.some((n) => n.toLowerCase() === ex.name.toLowerCase())) {
        // Replaced, not pushed: until first saved, this list is DEFAULT_SETTINGS' own array.
        plugin.settings.tallyExercises = [...plugin.settings.tallyExercises, ex.name];
        await plugin.saveSettings();
        plugin.syncTallyCommands();
      }
      redraw();
    }), "Tally which exercise?").open()
  );
}

function rowMenu(e: MouseEvent, plugin: BrewinFitnessPlugin, name: string, redraw: () => void): void {
  const menu = new Menu();
  menu.addItem((i) =>
    i.setTitle(`Undo last ${name}`).setIcon("undo-2").onClick(async () => {
      const r = await plugin.tallies.undo(name);
      new Notice(r ? `Removed the ${r.at ?? "last"} ${name} set.` : `No ${name} sets today.`);
      redraw();
      plugin.refreshDashboards();
    })
  );
  menu.addItem((i) =>
    i.setTitle("Stop tallying this").setIcon("pin-off").onClick(async () => {
      plugin.settings.tallyExercises = plugin.settings.tallyExercises.filter((n) => n.toLowerCase() !== name.toLowerCase());
      await plugin.saveSettings();
      plugin.syncTallyCommands();
      redraw();
    })
  );
  menu.showAtMouseEvent(e);
}
