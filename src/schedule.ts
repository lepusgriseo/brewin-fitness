// Pure weekday-map scheduling. Turns "which day is it" into "which routine".
// No Obsidian imports.

import { dayOfWeek, parseISO } from "./dates";
import { DaySchedule, Plan, ScheduleValue, Weekday } from "./types";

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

/** A day's slots as a list, whether it was stored as one value or several. */
export function dayList(value: DaySchedule): ScheduleValue[] {
  return Array.isArray(value) ? value : [value];
}

/** The whole day under a plan, in training order. */
export function dayForDate(plan: Plan | null, dateISO: string): ScheduleValue[] {
  if (!plan) return [];
  const key = weekdayKey(dateISO);
  if (!key) return [];
  return dayList(plan.schedule[key] ?? null).filter((v) => v != null || false);
}

/** Just the routines to train on a date — "rest" and unset slots dropped. */
export function slotsForDate(plan: Plan | null, dateISO: string): string[] {
  return dayForDate(plan, dateISO).filter((v): v is string => typeof v === "string" && v !== "rest");
}

/** A rest day is one that says "rest" and schedules nothing — not merely an empty one. */
export function isRestDay(plan: Plan | null, dateISO: string): boolean {
  const day = dayForDate(plan, dateISO);
  return day.some((v) => v === "rest") && slotsForDate(plan, dateISO).length === 0;
}

/** The first slot of a date. Kept so single-session callers read unchanged. */
export function routineForDate(plan: Plan | null, dateISO: string): ScheduleValue {
  const day = dayForDate(plan, dateISO);
  return day.find((v) => typeof v === "string" && v !== "rest") ?? day[0] ?? null;
}

/** An empty schedule (every day unset). */
export function emptySchedule(): Record<Weekday, DaySchedule> {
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
