import { App, normalizePath, TFile, TFolder } from "obsidian";
import { BrewinFitnessSettings } from "./settings";
import { Plan, Session } from "./types";
import { missedSessionsInWindow } from "./stats";

const OWN_FILE = "Fitness Backlog.md";

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

/**
 * Writes the shared cross-plugin backlog note this plugin owns, under `accountabilityFolder`.
 * Fitness has no consumers of its own — Brewin Planner and Brewin Habits both read this note,
 * but Fitness itself doesn't read either sibling's. Same "state lives in a note" idiom as
 * Brewin Habits' Rewards.md.
 */
export class BacklogStore {
  constructor(private app: App, private settings: BrewinFitnessSettings) {}

  private get path(): string {
    return normalizePath(`${this.settings.accountabilityFolder}/${OWN_FILE}`);
  }

  /** Exposed so main.ts's vault-change listeners can ignore our own writes and avoid
   *  re-triggering themselves. */
  get notePath(): string {
    return this.path;
  }

  private async ensureFolder(): Promise<void> {
    const norm = normalizePath(this.settings.accountabilityFolder);
    if (this.app.vault.getAbstractFileByPath(norm) instanceof TFolder) return;
    if (this.app.vault.getAbstractFileByPath(norm)) return;
    try {
      await this.app.vault.createFolder(norm);
    } catch {
      /* already exists / race */
    }
  }

  private async ensureFile(): Promise<TFile> {
    const existing = this.app.vault.getAbstractFileByPath(this.path);
    if (existing instanceof TFile) return existing;
    await this.ensureFolder();
    const lines = [
      "---",
      "missed_sessions_count: 0",
      "generated:",
      "---",
      "",
      "# Fitness Backlog",
      "",
      "Written automatically by Brewin Fitness. Read by Brewin Planner's digest and by Brewin " +
        "Habits' cash-in gate — don't hand-edit, it'll just be overwritten on the next refresh.",
      "",
    ];
    return this.app.vault.create(this.path, lines.join("\n"));
  }

  /**
   * Recompute and write our own backlog — but only if something actually changed, so an
   * unchanged recompute never produces a redundant `changed` event on our own file (which would
   * otherwise re-trigger the vault-change listener that calls this in the first place).
   */
  async writeOwn(plan: Plan | null, sessions: Session[], todayISO: string): Promise<void> {
    const missed = missedSessionsInWindow(plan, sessions, todayISO, this.settings.backlogWindowDays);
    const file = await this.ensureFile();
    const fm = (this.app.metadataCache.getFileCache(file)?.frontmatter ?? {}) as Record<string, unknown>;
    if (num(fm.missed_sessions_count) === missed) return;
    await this.app.fileManager.processFrontMatter(file, (f: Record<string, unknown>) => {
      f.missed_sessions_count = missed;
      f.generated = new Date().toISOString();
    });
  }
}
