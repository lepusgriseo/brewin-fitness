import { App, FuzzyMatch, FuzzySuggestModal } from "obsidian";
import { Exercise } from "./types";
import { inKit, Kit } from "./kits";

/** The kit chips at the top of the picker: which kits there are, and the one chosen on this device. */
export interface KitChoice {
  kits: Kit[];
  current(): string;
  set(name: string): void;
}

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
    placeholder = "Find an exercise…",
    private kit: KitChoice | null = null
  ) {
    super(app);
    this.setPlaceholder(placeholder);
    this.limit = 60;
  }

  async onOpen(): Promise<void> {
    await super.onOpen();
    if (this.kit?.kits.length) this.drawKits();
  }

  /** All · Home · Gym · Travel: only what can be done with the kit to hand. */
  private kitRow: HTMLElement | null = null;
  private drawKits(): void {
    const kit = this.kit!;
    if (!this.kitRow) {
      this.kitRow = createDiv({ cls: "brewin-fitness-kit-row", attr: { role: "group", "aria-label": "Equipment to hand" } });
      this.inputEl.parentElement?.after(this.kitRow);
    }
    const row = this.kitRow;
    row.empty();
    const current = this.activeKit()?.name ?? "";
    this.emptyStateText = current ? `Nothing here with the ${current} kit. Tap All to see every exercise.` : "No exercise matches.";
    for (const name of ["", ...kit.kits.map((k) => k.name)]) {
      const on = current === name;
      const b = row.createEl("button", { cls: "brewin-fitness-kit-chip" + (on ? " is-on" : ""), text: name || "All" });
      b.setAttr("aria-pressed", String(on));
      b.addEventListener("click", () => {
        kit.set(name);
        this.drawKits();
        // Run the search again over the new list.
        this.inputEl.dispatchEvent(new Event("input"));
        this.inputEl.focus();
      });
    }
  }

  private activeKit(): Kit | null {
    const name = this.kit?.current() ?? "";
    return this.kit?.kits.find((k) => k.name === name) ?? null;
  }

  getItems(): Exercise[] {
    const k = this.activeKit();
    return k ? this.items.filter((e) => inKit(e.equipment, k)) : this.items;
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
