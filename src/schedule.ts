// Pure weekday-map scheduling. Turns "which day is it" into "which routine".
// No Obsidian imports.

import { dayOfWeek, parseISO } from "./dates";
import { Plan, ScheduleValue, Weekday } from "./types";

/** Monday-first, matching how the plan modal lays out the week. */
export const WEEKDAYS: Weekday[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

export const WEEKDAY_LABELS: Record<Weekday, string> = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
};

/** Map an ISO date to its weekday key (UTC, so no DST drift). */
export function weekdayKey(dateISO: string): Weekday | null {
  const d = parseISO(dateISO);
  if (!d) return null;
  // dayOfWeek: 0=Sun..6=Sat; WEEKDAYS is Mon-first.
  const idx = (dayOfWeek(d) + 6) % 7;
  return WEEKDAYS[idx];
}

/** The scheduled value (routine basename, "rest", or null) for a date under a plan. */
export function routineForDate(plan: Plan | null, dateISO: string): ScheduleValue {
  if (!plan) return null;
  const key = weekdayKey(dateISO);
  if (!key) return null;
  return plan.schedule[key] ?? null;
}

/** An empty schedule (every day unset). */
export function emptySchedule(): Record<Weekday, ScheduleValue> {
  return {
    monday: null,
    tuesday: null,
    wednesday: null,
    thursday: null,
    friday: null,
    saturday: null,
    sunday: null,
  };
}
