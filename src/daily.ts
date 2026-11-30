// The daily workout: one routine, done on the chosen weekdays, outside the plan. It keeps a streak,
// never a debt: a missed day ends the streak and that is all. Nothing is owed, nothing goes to the
// backlog, and the plan's numbers never see it. No Obsidian imports, so it is unit-testable.

import { addDays, formatISO, parseISO, dayOfWeek } from "./dates";
import { WEEKDAYS, weekdayKey } from "./schedule";
import { isLogged } from "./stats";
import { Session, Weekday } from "./types";

/** A daily session that holds something, or was finished. One opened and left empty doesn't count. */
export const isDailyDone = (s: Session): boolean => s.kind === "daily" && isLogged(s);

/** No days chosen reads as every day: switching the daily workout off is done by clearing its routine. */
const onDays = (days: Weekday[]) => new Set<Weekday>(days.length ? days : WEEKDAYS);

function doneDates(sessions: Session[]): Set<string> {
  return new Set(sessions.filter(isDailyDone).map((s) => s.date));
}

export type DailyState = "done" | "missed" | "today" | "upcoming" | "off";

export interface DailyDay {
  date: string;
  isToday: boolean;
  state: DailyState;
  /** That day's daily session, done or only started — what tapping the day opens. */
  sessionPath: string | null;
}

/** The seven days of this week, for the dots on the daily card. */
export function dailyWeek(sessions: Session[], todayISO: string, days: Weekday[], firstDayOfWeek: number): DailyDay[] {
  const today = parseISO(todayISO);
  if (!today) return [];
  const on = onDays(days);
  const done = doneDates(sessions);
  const start = addDays(today, -((dayOfWeek(today) - firstDayOfWeek + 7) % 7));
  const out: DailyDay[] = [];
  for (let i = 0; i < 7; i++) {
    const iso = formatISO(addDays(start, i));
    const mine = sessions.filter((s) => s.kind === "daily" && s.date === iso);
    const session = mine.find(isDailyDone) ?? mine[0] ?? null;
    const scheduled = on.has(weekdayKey(iso)!);
    const state: DailyState = done.has(iso)
      ? "done"
      : iso === todayISO
        ? scheduled ? "today" : "off"
        : !scheduled
          ? "off"
          : iso < todayISO
            ? "missed"
            : "upcoming";
    out.push({ date: iso, isToday: iso === todayISO, state, sessionPath: session?.path ?? null });
  }
  return out;
}

export interface DailyStreak {
  /** Days in a row up to today. Today still to do doesn't break it; a day off neither counts nor breaks it. */
  current: number;
  best: number;
}

export function dailyStreak(sessions: Session[], todayISO: string, days: Weekday[]): DailyStreak {
  const done = doneDates(sessions);
  if (!done.size) return { current: 0, best: 0 };
  const on = onDays(days);
  const scheduled = (iso: string) => on.has(weekdayKey(iso)!);
  const earliest = [...done].sort()[0];

  let current = 0;
  for (let iso: string | null = todayISO; iso && iso >= earliest; iso = shift(iso, -1)) {
    if (done.has(iso)) current++;
    else if (iso !== todayISO && scheduled(iso)) break;
  }

  let best = 0;
  let run = 0;
  for (let iso: string | null = earliest; iso && iso <= todayISO; iso = shift(iso, 1)) {
    if (done.has(iso)) best = Math.max(best, ++run);
    else if (iso !== todayISO && scheduled(iso)) run = 0;
  }
  return { current, best };
}

export interface DailyRange {
  routine: string | null;
  /** Days in the range with the daily workout done. */
  done: number;
  /** Days it was due: chosen days up to yesterday, plus today or a day off when it was done anyway. */
  due: number;
}

/** The daily workout over a date range, for the weekly and monthly reviews. */
export function dailyRange(sessions: Session[], from: string, to: string, todayISO: string, days: Weekday[], routine: string | null): DailyRange | null {
  const done = doneDates(sessions);
  const any = [...done].some((d) => d >= from && d <= to);
  if (!routine && !any) return null;
  const on = onDays(days);
  let due = 0;
  let count = 0;
  for (let iso: string | null = from; iso && iso <= to && iso <= todayISO; iso = shift(iso, 1)) {
    const hit = done.has(iso);
    if (hit) count++;
    if (hit || (iso < todayISO && on.has(weekdayKey(iso)!))) due++;
  }
  return { routine, done: count, due };
}

function shift(iso: string, n: number): string | null {
  const d = parseISO(iso);
  return d ? formatISO(addDays(d, n)) : null;
}
