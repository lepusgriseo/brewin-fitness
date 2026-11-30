import { App, TFile } from "obsidian";
import { BrewinFitnessSettings } from "./settings";
import { applyRoutineToFrontmatter, ROUTINE_TAG, routineExerciseToObject, routineFromFrontmatter } from "./routine";
import { todayISO } from "./dates";
import { collectTags, ensureFolder, fileByPath, filesInFolder, renameNote, trashNote, uniquePath } from "./storeUtils";
import { Routine, RoutineExercise } from "./types";

/** Reads and mutates routine (workout-day) notes. All file I/O lives here. */
export class RoutineStore {
  constructor(private app: App, private settings: BrewinFitnessSettings) {}

  getRoutines(): Routine[] {
    const out: Routine[] = [];
    for (const file of filesInFolder(this.app, this.settings.routinesFolder)) {
      const cache = this.app.metadataCache.getFileCache(file);
      const fm = (cache?.frontmatter ?? {}) as Record<string, unknown>;
      if (!collectTags(fm, cache).includes(ROUTINE_TAG)) continue;
      out.push(routineFromFrontmatter(fm, file.path, file.basename));
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  getByPath(path: string): Routine | null {
    return this.getRoutines().find((r) => r.path === path) ?? null;
  }

  getByName(name: string): Routine | null {
    const lc = name.toLowerCase();
    return this.getRoutines().find((r) => r.name.toLowerCase() === lc) ?? null;
  }

  async createRoutine(name: string, exercises: RoutineExercise[]): Promise<TFile> {
    await ensureFolder(this.app, this.settings.routinesFolder);
    const path = uniquePath(this.app, this.settings.routinesFolder, name, "Routine");
    const today = todayISO();
    const lines = ["---", `up: "[[${this.settings.hubNote}]]"`, "tags:", `  - ${ROUTINE_TAG}`, "exercises:"];
    for (const re of exercises) {
      const o = routineExerciseToObject(re) as Record<string, unknown>;
      lines.push(`  - exercise: "${o.exercise}"`);
      for (const k of Object.keys(o)) {
        if (k === "exercise") continue;
        const v = o[k];
        if (Array.isArray(v)) {
          lines.push(`    ${k}:`);
          // Always quoted: a bare [[link]] in a YAML list reads as a nested list.
          for (const x of v) lines.push(`      - "${String(x).replace(/"/g, '\\"')}"`);
        } else {
          lines.push(`    ${k}: ${formatScalar(v)}`);
        }
      }
    }
    if (!exercises.length) lines[lines.length - 1] = "exercises: []";
    lines.push(`created: ${today}`, `modified: ${today}`, "---", "", `# ${name}`, "");
    return this.app.vault.create(path, lines.join("\n"));
  }

  async updateRoutine(routine: Routine): Promise<void> {
    const file = fileByPath(this.app, routine.path);
    if (!file) return;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      applyRoutineToFrontmatter(fm, routine);
      fm.modified = todayISO();
    });
  }

  /** Rename the note (updates every wikilink referencing it). Returns the new path. */
  async renameRoutine(path: string, newName: string): Promise<string> {
    return renameNote(this.app, path, this.settings.routinesFolder, newName, "Routine");
  }

  async deleteRoutine(path: string): Promise<void> {
    await trashNote(this.app, path);
  }
}

function formatScalar(v: unknown): string {
  if (typeof v === "number") return String(v);
  const s = String(v);
  return /[:#"']/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s;
}
