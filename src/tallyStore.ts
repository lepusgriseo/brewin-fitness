import { App, normalizePath, TFile } from "obsidian";
import { BrewinFitnessSettings } from "./settings";
import { SessionStore } from "./sessionStore";
import { SESSION_TAG, setToObject } from "./session";
import { clockNow, TALLY_LABEL, tallySet } from "./tally";
import { todayISO } from "./dates";
import { ensureFolder, fileByPath } from "./storeUtils";
import { sameLink } from "./links";
import { MeasurementType, Session } from "./types";

/**
 * Reads and appends to the day's tally note.
 *
 * Two quick taps of "+10" must both count. A naive read-modify-write can lose one: each tap reads
 * the note before the other's write has landed. So the day is kept in memory — the screen updates
 * on the tap — and writes go out one at a time, in order, each appending to whatever the file holds
 * at that moment. The note is re-read only when it changes from outside (sync from the phone, an
 * edit by hand) with nothing of ours still waiting to be written.
 */
export class TallyStore {
  private queue: Promise<void> = Promise.resolve();
  private pending = 0;
  private current: Session | null = null;

  constructor(private app: App, private settings: BrewinFitnessSettings, private sessions: SessionStore) {}

  private pathFor(date: string): string {
    return normalizePath(`${this.settings.sessionsFolder}/${date} ${TALLY_LABEL}.md`);
  }

  /** The tally for a date — from memory for today, from the vault otherwise. */
  day(date: string = todayISO()): Session | null {
    if (this.current?.date === date) return this.current;
    // getSessions() parses afresh on every call, so what it returns is ours to change.
    const found = this.sessions.getSessions().find((s) => s.kind === "tally" && s.date === date) ?? null;
    if (date === todayISO()) this.current = found;
    return found;
  }

  /** Every session, with today's tally as it stands in memory — taps the vault has not caught up with included. */
  history(): Session[] {
    const all = this.sessions.getSessions();
    const today = this.day();
    if (!today) return all;
    return [today, ...all.filter((s) => !(s.kind === "tally" && s.date === today.date))];
  }

  /** A note changed. If it is ours and nothing is waiting to be written, forget the memory copy. */
  noteChanged(path: string): void {
    if (this.pending === 0 && this.current && (this.current.path === path || path === this.pathFor(this.current.date))) {
      this.current = null;
    }
  }

  /** Log one set now. Resolves once it is on disk; the in-memory day changes immediately. */
  async add(exercise: string, type: MeasurementType, amount: number): Promise<Session> {
    const date = todayISO();
    const set = tallySet(exercise, type, amount, clockNow());
    const day = this.day(date) ?? this.blank(date);
    day.sets.push(set);
    this.current = day;
    try {
      await this.enqueue(async () => {
        const file = await this.ensureFile(date);
        day.path = file.path;
        await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
          const list = Array.isArray(fm.sets) ? fm.sets : [];
          list.push(setToObject(set));
          fm.sets = list;
          fm.modified = todayISO();
        });
      });
    } catch (e) {
      // Not on disk, so not on screen either.
      const i = day.sets.lastIndexOf(set);
      if (i >= 0) day.sets.splice(i, 1);
      throw e;
    }
    return day;
  }

  /** Remove the most recent set — of one exercise, or of any. Returns what was removed. */
  async undo(exercise?: string): Promise<{ exercise: string; at: string | null } | null> {
    const date = todayISO();
    const day = this.day(date);
    if (!day?.sets.length) return null;
    let index = -1;
    for (let i = day.sets.length - 1; i >= 0; i--) {
      if (!exercise || sameLink(day.sets[i].exercise, exercise)) {
        index = i;
        break;
      }
    }
    if (index < 0) return null;
    const [removed] = day.sets.splice(index, 1);
    this.current = day;
    await this.enqueue(async () => {
      const file = fileByPath(this.app, day.path || this.pathFor(date));
      if (!file) return;
      await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
        const list: Array<Record<string, unknown>> = Array.isArray(fm.sets) ? (fm.sets as Array<Record<string, unknown>>) : [];
        // Remove the matching entry nearest the end — the file may hold sets this memory has not
        // seen yet (synced from another device), so position alone is not enough.
        for (let i = list.length - 1; i >= 0; i--) {
          const o = list[i];
          if (sameLink(o.exercise, removed.exercise) && (o.at ?? null) === (removed.at ?? null)) {
            list.splice(i, 1);
            break;
          }
        }
        fm.sets = list;
        fm.modified = todayISO();
      });
    });
    return { exercise: removed.exercise, at: removed.at ?? null };
  }

  private enqueue(job: () => Promise<void>): Promise<void> {
    this.pending++;
    const run = this.queue.then(job).finally(() => {
      this.pending--;
    });
    // Keep the chain alive even if one write fails, so later taps still write.
    this.queue = run.catch(() => undefined);
    return run;
  }

  private blank(date: string): Session {
    return {
      path: "",
      kind: "tally",
      date,
      routine: null,
      plan: null,
      status: "active",
      sets: [],
      vitals: { avgHr: null, maxHr: null, calories: null, trainingEffect: null, totalTime: null },
      created: date,
      modified: date,
    };
  }

  private async ensureFile(date: string): Promise<TFile> {
    const path = this.pathFor(date);
    const existing = fileByPath(this.app, path);
    if (existing) return existing;
    await ensureFolder(this.app, this.settings.sessionsFolder);
    const body = [
      "---",
      `up: "[[${this.settings.hubNote}]]"`,
      "tags:",
      `  - ${SESSION_TAG}`,
      "kind: tally",
      `date: ${date}`,
      "status: active",
      "sets: []",
      `created: ${date}`,
      `modified: ${date}`,
      "---",
      "",
      `# ${date} ${TALLY_LABEL}`,
      "",
      "Small sets logged through the day from the Brewin Fitness dashboard. Each entry records the time it was logged.",
      "",
    ].join("\n");
    return this.app.vault.create(path, body);
  }
}
