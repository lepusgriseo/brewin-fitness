import { App, Modal, Notice } from "obsidian";
import type BrewinFitnessPlugin from "./main";
import { todayISO } from "./dates";

/** Start-a-session picker: today's scheduled routine, any routine, or a blank session. */
export class SessionModal extends Modal {
  constructor(app: App, private plugin: BrewinFitnessPlugin, private onStarted: (path: string) => void) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.createEl("h3", { text: "Start a session" });
    const today = todayISO();

    const scheduled = this.plugin.plans.scheduledFor(today);
    const activePlan = this.plugin.plans.getActivePlan();

    if (scheduled && scheduled !== "rest") {
      this.button(contentEl, `📅 Today: ${scheduled}`, async () => {
        const routine = this.plugin.routines.getByName(scheduled);
        if (!routine) {
          new Notice(`Routine "${scheduled}" not found.`);
          return;
        }
        await this.start(routine, today, activePlan?.name ?? null);
      });
    } else if (scheduled === "rest") {
      contentEl.createDiv({ cls: "brewin-fitness-hint", text: "Today is a scheduled rest day." });
    }

    contentEl.createEl("div", { cls: "brewin-fitness-section", text: "Choose a routine" });
    const routines = this.plugin.routines.getRoutines();
    if (!routines.length) contentEl.createDiv({ cls: "brewin-fitness-hint", text: "No routines yet." });
    routines.forEach((r) =>
      this.button(contentEl, r.name, async () => this.start(r, today, activePlan?.name ?? null))
    );

    this.button(contentEl, "＋ Blank / ad-hoc session", async () => this.start(null, today, activePlan?.name ?? null), true);

    const btns = contentEl.createDiv({ cls: "brewin-fitness-buttons" });
    btns.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
  }

  private button(parent: HTMLElement, label: string, onClick: () => void, subtle = false): void {
    const b = parent.createEl("button", { text: label, cls: subtle ? "brewin-fitness-pick brewin-fitness-pick-subtle" : "brewin-fitness-pick" });
    b.addEventListener("click", onClick);
  }

  private async start(routine: Parameters<BrewinFitnessPlugin["sessions"]["startSession"]>[0], dateISO: string, planName: string | null): Promise<void> {
    const file = await this.plugin.sessions.startSession(routine, dateISO, planName);
    this.onStarted(file.path);
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
