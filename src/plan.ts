// Pure Plan <-> frontmatter mapping. No Obsidian imports so it is unit-testable.

import { coerceISO } from "./dates";
import { parseWikiLink, toWikiLink } from "./links";
import { ensureTag } from "./exercise";
import { emptySchedule, WEEKDAYS } from "./schedule";
import { Plan, PlanSchedule, ScheduleValue } from "./types";

export const PLAN_TAG = "brewin-plan";

function scheduleValue(raw: unknown): ScheduleValue {
  if (raw == null || raw === "") return null;
  if (typeof raw === "string" && raw.trim().toLowerCase() === "rest") return "rest";
  return parseWikiLink(raw);
}

export function planFromFrontmatter(fm: Record<string, unknown>, path: string, basename: string): Plan {
  const name = typeof fm.name === "string" && fm.name.trim() ? fm.name.trim() : basename;
  const rawSched = (fm.schedule ?? {}) as Record<string, unknown>;
  const schedule = emptySchedule() as PlanSchedule;
  for (const day of WEEKDAYS) schedule[day] = scheduleValue(rawSched[day]);
  return {
    path,
    name,
    schedule,
    created: coerceISO(fm.created),
    modified: coerceISO(fm.modified),
  };
}

/** Serialize a schedule to a plain snake-day object with wikilinks / "rest". */
export function scheduleToObject(schedule: PlanSchedule): Record<string, string> {
  const o: Record<string, string> = {};
  for (const day of WEEKDAYS) {
    const v = schedule[day];
    if (v == null) o[day] = "";
    else if (v === "rest") o[day] = "rest";
    else o[day] = toWikiLink(v);
  }
  return o;
}

export function applyPlanToFrontmatter(fm: Record<string, unknown>, plan: Plan): void {
  ensureTag(fm, PLAN_TAG);
  fm.schedule = scheduleToObject(plan.schedule);
}
