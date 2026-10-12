import { App, TFile } from "obsidian";
import { BrewinFitnessSettings } from "./settings";
import { applySessionToFrontmatter, SESSION_TAG, sessionFromFrontmatter, setToObject, vitalsToObject } from "./session";
import { lastPerformance as lastPerf } from "./progression";
import { todayISO } from "./dates";
import { collectTags, ensureFolder, fileByPath, filesInFolder, uniquePath } from "./storeUtils";
import { LoggedSet, Routine, Session, SessionStatus, SessionVitals } from "./types";

const emptyVitals = (): SessionVitals => ({ avgHr: null, maxHr: null, calories: null, trainingEffect: null, totalTime: null });

export function blankSet(exercise: string, seed: Partial<LoggedSet> = {}): LoggedSet {
  return {
    exercise,
    reps: null,
    weight: null,
    rpe: null,
    duration: null,
    distance: null,
    time: null,
    ascent: null,
    hr: null,
    done: false,
    ...seed,
  };
}

/** Reads and mutates session notes. All file I/O lives here. */
export class SessionStore {
  constructor(private app: App, private settings: BrewinFitnessSettings) {}

  getSessions(): Session[] {
    const out: Session[] = [];
    for (const file of filesInFolder(this.app, this.settings.sessionsFolder)) {
      const cache = this.app.metadataCache.getFileCache(file);
      const fm = (cache?.frontmatter ?? {}) as Record<string, unknown>;
      if (!collectTags(fm, cache).includes(SESSION_TAG)) continue;
      out.push(sessionFromFrontmatter(fm, file.path, file.basename));
    }
    return out;
  }

  getByPath(path: string): Session | null {
    const file = fileByPath(this.app, path);
    if (!file) return null;
    const cache = this.app.metadataCache.getFileCache(file);
    const fm = (cache?.frontmatter ?? {}) as Record<string, unknown>;
    if (!collectTags(fm, cache).includes(SESSION_TAG)) return null;
    return sessionFromFrontmatter(fm, file.path, file.basename);
  }

  /** An existing session for a date (first match), for dashboard "open vs start" logic. */
  getForDate(dateISO: string): Session | null {
    return this.getSessions().find((s) => s.date === dateISO) ?? null;
  }

  /** Every session on a date — a day can hold a morning and an evening session. */
  getAllForDate(dateISO: string): Session[] {
    return this.getSessions().filter((s) => s.date === dateISO);
  }

  /** The session logging a particular routine on a date, if it has been started. */
  getForRoutineOnDate(routineName: string, dateISO: string): Session | null {
    const want = routineName.toLowerCase();
    return this.getAllForDate(dateISO).find((s) => (s.routine ?? "").toLowerCase() === want) ?? null;
  }

  /**
   * Create a new session note for a date, pre-seeded from a routine's target scheme
   * (one blank set per target set). Ad-hoc sessions (routine=null) start empty.
   */
  async startSession(routine: Routine | null, dateISO: string, planName: string | null): Promise<TFile> {
    await ensureFolder(this.app, this.settings.sessionsFolder);
    const label = routine ? routine.name : "Session";
    const path = uniquePath(this.app, this.settings.sessionsFolder, `${dateISO} ${label}`, `${dateISO} Session`);

    const sets = routine ? seedSets(routine) : [];
    const session: Session = {
      path,
      date: dateISO,
      routine: routine ? routine.name : null,
      plan: planName,
      status: "active",
      sets,
      vitals: emptyVitals(),
      created: dateISO,
      modified: todayISO(),
    };

    const yaml = this.buildFrontmatter(session);
    return this.app.vault.create(path, yaml + `\n# ${dateISO} ${label}\n`);
  }

  private buildFrontmatter(s: Session): string {
    const lines = ["---", `up: "[[${this.settings.hubNote}]]"`, "tags:", `  - ${SESSION_TAG}`, `date: ${s.date}`];
    if (s.routine) lines.push(`routine: "[[${s.routine}]]"`);
    if (s.plan) lines.push(`plan: "[[${s.plan}]]"`);
    lines.push(`status: ${s.status}`);
    lines.push("sets:");
    if (s.sets.length) {
      for (const set of s.sets) {
        const o = setToObject(set) as Record<string, unknown>;
        lines.push(`  - exercise: "${o.exercise}"`);
        for (const k of Object.keys(o)) {
          if (k === "exercise") continue;
          lines.push(`    ${k}: ${o[k]}`);
        }
      }
    } else {
      lines[lines.length - 1] = "sets: []";
    }
    const v = vitalsToObject(s.vitals);
    if (Object.keys(v).length) {
      lines.push("vitals:");
      for (const k of Object.keys(v)) lines.push(`  ${k}: ${v[k]}`);
    } else {
      lines.push("vitals: {}");
    }
    lines.push(`created: ${s.created ?? s.date}`, `modified: ${todayISO()}`, "---");
    return lines.join("\n");
  }

  /** Rewrite the whole session (sets + vitals + status) via processFrontMatter. */
  async persist(session: Session): Promise<void> {
    const file = fileByPath(this.app, session.path);
    if (!file) return;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      applySessionToFrontmatter(fm, session);
      fm.modified = todayISO();
    });
  }

  async updateSet(session: Session, index: number, patch: Partial<LoggedSet>): Promise<void> {
    const sets = session.sets.map((s, i) => (i === index ? { ...s, ...patch } : s));
    await this.persist({ ...session, sets });
  }

  async toggleSetDone(session: Session, index: number): Promise<void> {
    const sets = session.sets.map((s, i) => (i === index ? { ...s, done: !s.done } : s));
    await this.persist({ ...session, sets });
  }

  async addSet(session: Session, exerciseName: string, seed: Partial<LoggedSet> = {}): Promise<void> {
    await this.persist({ ...session, sets: [...session.sets, blankSet(exerciseName, seed)] });
  }

  async removeSet(session: Session, index: number): Promise<void> {
    await this.persist({ ...session, sets: session.sets.filter((_, i) => i !== index) });
  }

  async setVitals(session: Session, vitals: SessionVitals): Promise<void> {
    await this.persist({ ...session, vitals });
  }

  async setStatus(session: Session, status: SessionStatus): Promise<void> {
    await this.persist({ ...session, status });
  }

  /** The logged sets for an exercise from the most recent session before a date. */
  lastPerformance(exerciseName: string, beforeISO: string): LoggedSet[] {
    return lastPerf(this.getSessions(), exerciseName, beforeISO);
  }

  /** Move completed sessions dated before `beforeISO` into the archive folder. */
  async archiveOldSessions(beforeISO: string): Promise<number> {
    let moved = 0;
    await ensureFolder(this.app, this.settings.sessionsArchiveFolder);
    for (const s of this.getSessions()) {
      if (s.date >= beforeISO) continue;
      if (s.path.startsWith(this.settings.sessionsArchiveFolder + "/")) continue;
      const file = fileByPath(this.app, s.path);
      if (!(file instanceof TFile)) continue;
      const dest = uniquePath(this.app, this.settings.sessionsArchiveFolder, file.basename, "Session");
      await this.app.fileManager.renameFile(file, dest);
      moved++;
    }
    return moved;
  }
}

/** Expand a routine into pre-seeded blank sets (one per target set), seeding targets. */
function seedSets(routine: Routine): LoggedSet[] {
  const out: LoggedSet[] = [];
  for (const re of routine.exercises) {
    const count = Math.max(1, re.targetSets ?? 1);
    const seed: Partial<LoggedSet> = {};
    if (re.targetDistance != null) seed.distance = re.targetDistance;
    else if (re.targetDuration != null) seed.duration = re.targetDuration;
    else {
      const reps = firstInt(re.targetReps);
      if (reps != null) seed.reps = reps;
      if (re.targetWeight != null) seed.weight = re.targetWeight;
    }
    for (let i = 0; i < count; i++) out.push(blankSet(re.exercise, { ...seed }));
  }
  return out;
}

function firstInt(v: string | null): number | null {
  if (!v) return null;
  const m = /\d+/.exec(v);
  return m ? Number(m[0]) : null;
}
