import { App, setIcon, TFile } from "obsidian";
import { classifyMedia } from "./media";

/**
 * An exercise's pictures, GIFs and links. Pictures come from the vault; a web address is drawn as a
 * link that opens in the browser and is never fetched here. Returns false when nothing could be drawn.
 */
export function renderMedia(app: App, parent: HTMLElement, entries: readonly string[], sourcePath: string): boolean {
  let drawn = false;
  const wrap = parent.createDiv({ cls: "brewin-fitness-media" });
  for (const raw of entries) {
    const m = classifyMedia(raw);
    if (!m) continue;
    if (m.kind === "image") {
      const file = app.metadataCache.getFirstLinkpathDest(m.target, sourcePath);
      if (!(file instanceof TFile)) {
        wrap.createDiv({ cls: "brewin-fitness-hint", text: `Picture not found: ${m.target}` });
        continue;
      }
      wrap.createEl("img", { cls: "brewin-fitness-media-img", attr: { src: app.vault.getResourcePath(file), alt: file.basename, loading: "lazy" } });
    } else if (m.kind === "link") {
      const a = wrap.createEl("a", { cls: "brewin-fitness-media-link", href: m.url, attr: { target: "_blank", rel: "noopener" } });
      setIcon(a.createSpan(), "external-link");
      a.createSpan({ text: m.label });
    } else {
      const a = wrap.createEl("a", { cls: "brewin-fitness-media-link internal-link", text: m.target, href: "#" });
      a.addEventListener("click", (e) => {
        e.preventDefault();
        void app.workspace.openLinkText(m.target, sourcePath);
      });
    }
    drawn = true;
  }
  if (!drawn && !wrap.childElementCount) wrap.remove();
  return drawn;
}
