import { App, Modal } from "obsidian";
import type BrewinFitnessPlugin from "./main";
import { renderTallyPanel } from "./tallyPanel";

/**
 * Quick log, for the mobile toolbar: one tap opens it, one tap per exercise logs — push-ups and
 * squats on the hour is two taps after opening. It stays open so both can be logged in one go.
 */
export class TallyModal extends Modal {
  constructor(app: App, private plugin: BrewinFitnessPlugin) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("brewin-fitness-window");
    this.modalEl.addClass("brewin-fitness-tally-modal");
    this.draw();
  }

  private draw(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: "Tally" });
    renderTallyPanel(contentEl, this.plugin, () => this.draw());
    const btns = contentEl.createDiv({ cls: "brewin-fitness-buttons" });
    btns.createEl("button", { text: "Done", cls: "mod-cta" }).addEventListener("click", () => this.close());
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
