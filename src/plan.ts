// Pure Plan <-> frontmatter mapping. No Obsidian imports so it is unit-testable.

import { coerceISO } from "./dates";
import { parseWikiLink, toWikiLink } from "./links";
import { ensureTag } from "./exercise";
import { emptySchedule, WEEKDAYS } from "./schedule";
import { DaySchedule, Plan, PlanSchedule, ScheduleValue } from "./types";

export const PLAN_TAG = "brewin-plan";

function scheduleValue(raw: unknown): ScheduleValue {
  if (raw == null || raw === "") return null;
  if (typeof raw === "string" && raw.trim().toLowerCase() === "rest") return "rest";
  return parseWikiLink(raw);
}

/** One day, which may be a single value or a list. A one-item list collapses back to a value. */
function dayValue(raw: unknown): DaySchedule {
  if (!Array.isArray(raw)) return scheduleValue(raw);
  const list = raw.map(scheduleValue).filter((v): v is Exclude<ScheduleValue, null> => v != null);
  return list.length === 0 ? null : list.length === 1 ? list[0] : list;
}

export function planFromFrontmatter(fm: Record<string, unknown>, path: string, basename: string): Plan {
  const name = typeof fm.name === "string" && fm.name.trim() ? fm.name.trim() : basename;
  const rawSched = (fm.schedule ?? {}) as Record<string, unknown>;
  const schedule = emptySchedule() as PlanSchedule;
  for (const day of WEEKDAYS) schedule[day] = dayValue(rawSched[day]);
  return {
    path,
    name,
    schedule,
    created: coerceISO(fm.created),
    modified: coerceISO(fm.modified),
  };
}

function one(v: ScheduleValue): string {
  return v == null ? "" : v === "rest" ? "rest" : toWikiLink(v);
}

/**
 * Serialize a schedule to a plain snake-day object with wikilinks / "rest".
 *
 * A day with one session stays a string, so plans written before multi-session days existed are
 * byte-identical after a round trip; only a day that actually has two sessions becomes a list.
 */
export function scheduleToObject(schedule: PlanSchedule): Record<string, string | string[]> {
  const o: Record<string, string | string[]> = {};
  for (const day of WEEKDAYS) {
    const v = schedule[day];
    if (Array.isArray(v)) {
      const list = v.filter((x) => x != null).map(one);
      o[day] = list.length === 1 ? list[0] : list;
    } else {
      o[day] = one(v);
    }
  }
  return o;
}

/**
 * The `schedule:` block for a newly created plan note, as YAML lines. A two-session day becomes a
 * list; a single session stays a quoted string, matching what processFrontMatter writes later.
 */
export function scheduleYamlLines(schedule: PlanSchedule): string[] {
  const sched = scheduleToObject(schedule);
  const lines = ["schedule:"];
  for (const day of Object.keys(sched)) {
    const v = sched[day];
    if (Array.isArray(v)) {
      lines.push(`  ${day}:`);
      for (const item of v) lines.push(item === "rest" ? "    - rest" : `    - "${item}"`);
    } else {
      lines.push(`  ${day}: ${v ? `"${v}"` : '""'}`);
    }
  }
  return lines;
}

export function applyPlanToFrontmatter(fm: Record<string, unknown>, plan: Plan): void {
  ensureTag(fm, PLAN_TAG);
  fm.schedule = scheduleToObject(plan.schedule);
}
