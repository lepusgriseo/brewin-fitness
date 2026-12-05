import { App, TFile } from "obsidian";
import { BrewinFitnessSettings } from "./settings";
import {
  applyExerciseToFrontmatter,
  EXERCISE_TAG,
  exerciseFromFrontmatter,
} from "./exercise";
import { todayISO } from "./dates";
import { collectTags, ensureFolder, fileByPath, filesInFolder, renameNote, trashNote, uniquePath } from "./storeUtils";
import { Exercise } from "./types";

export interface NewExerciseFields {
  name: string;
  measurementType: Exercise["measurementType"];
  muscleGroup: string;
  secondaryMuscles: string[];
  equipment: string;
  mechanics: Exercise["mechanics"];
  exerciseType: string;
  perSide?: boolean;
  holdSec?: number | null;
  media?: string[];
}

/** Reads and mutates the exercise catalog. All file I/O lives here. */
export class ExerciseStore {
  constructor(private app: App, private settings: BrewinFitnessSettings) {}

  getExercises(): Exercise[] {
    const out: Exercise[] = [];
    for (const file of filesInFolder(this.app, this.settings.exercisesFolder)) {
      const cache = this.app.metadataCache.getFileCache(file);
      const fm = (cache?.frontmatter ?? {}) as Record<string, unknown>;
      if (!collectTags(fm, cache).includes(EXERCISE_TAG)) continue;
      out.push(exerciseFromFrontmatter(fm, file.path, file.basename));
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  getByPath(path: string): Exercise | null {
    return this.getExercises().find((e) => e.path === path) ?? null;
  }

  getByName(name: string): Exercise | null {
    const lc = name.toLowerCase();
    return this.getExercises().find((e) => e.name.toLowerCase() === lc) ?? null;
  }

  async createExercise(f: NewExerciseFields): Promise<TFile> {
    await ensureFolder(this.app, this.settings.exercisesFolder);
    const path = uniquePath(this.app, this.settings.exercisesFolder, f.name, "Exercise");
    const today = todayISO();
    const lines = [
      "---",
      `up: "[[${this.settings.hubNote}]]"`,
      "tags:",
      `  - ${EXERCISE_TAG}`,
      `measurement_type: ${f.measurementType}`,
      `muscle_group: ${f.muscleGroup}`,
      `secondary_muscles: [${f.secondaryMuscles.join(", ")}]`,
      `equipment: ${f.equipment}`,
    ];
    if (f.mechanics) lines.push(`mechanics: ${f.mechanics}`);
    lines.push(
      `exercise_type: ${f.exerciseType}`,
      ...(f.perSide ? ["per_side: true"] : []),
      ...(f.holdSec != null ? [`hold_seconds: ${f.holdSec}`] : []),
      ...(f.media?.length ? ["media:", ...f.media.map((m) => `  - ${JSON.stringify(m)}`)] : []),
      `created: ${today}`,
      `modified: ${today}`,
      "---",
      "",
      `# ${f.name}`,
      ""
    );
    return this.app.vault.create(path, lines.join("\n"));
  }

  async updateExercise(exercise: Exercise): Promise<void> {
    const file = fileByPath(this.app, exercise.path);
    if (!file) return;
    await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
      applyExerciseToFrontmatter(fm, exercise);
      fm.modified = todayISO();
    });
  }

  /** Rename the note (updates every wikilink referencing it). Returns the new path. */
  async renameExercise(path: string, newName: string): Promise<string> {
    return renameNote(this.app, path, this.settings.exercisesFolder, newName, "Exercise");
  }

  async deleteExercise(path: string): Promise<void> {
    await trashNote(this.app, path);
  }
}
