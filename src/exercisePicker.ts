import { App, FuzzyMatch, FuzzySuggestModal } from "obsidian";
import { Exercise } from "./types";

const KIND: Record<Exercise["measurementType"], string> = {
  "weighted-reps": "Weighted",
  "bodyweight-reps": "Bodyweight",
  "timed-hold": "Hold",
  "cardio-distance": "Cardio",
};

/**
 * Type-to-find over the exercise catalog. It replaces native dropdowns of 130-odd entries, which on
 * a phone meant scrolling a wheel past every exercise ever imported from Garmin. With nothing typed,
 * the list keeps the order it was given — callers pass recently used exercises first.
 */
export class ExercisePicker extends FuzzySuggestModal<Exercise> {
  constructor(
    app: App,
    private items: Exercise[],
    private onPick: (exercise: Exercise) => void,
    placeholder = "Find an exercise…"
  ) {
    super(app);
    this.setPlaceholder(placeholder);
    this.limit = 60;
  }

  getItems(): Exercise[] {
    return this.items;
  }

  getItemText(item: Exercise): string {
    return item.name;
  }

  renderSuggestion(match: FuzzyMatch<Exercise>, el: HTMLElement): void {
    super.renderSuggestion(match, el);
    const meta = [KIND[match.item.measurementType], match.item.muscleGroup].filter(Boolean).join(" · ");
    if (meta) el.createDiv({ cls: "brewin-fitness-suggest-meta", text: meta });
  }

  onChooseItem(item: Exercise): void {
    this.onPick(item);
  }
}
