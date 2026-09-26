import { App, TFile } from "obsidian";
import { ensureFolder, fileByPath } from "./storeUtils";

/**
 * Merge a set of scalar frontmatter keys into a daily note, creating a minimal
 * note (matching what `garmin-sync` would create) when it doesn't exist yet.
 * Only the passed keys are written; everything else in the note is left alone.
 */
export async function upsertDayMetrics(
  app: App,
  folder: string,
  dateISO: string,
  metrics: Record<string, number | string>,
): Promise<void> {
  const path = `${folder}/${dateISO}.md`;
  let file = fileByPath(app, path);
  if (!(file instanceof TFile)) {
    await ensureFolder(app, folder);
    const skeleton = `---\nup: "[[Days]]"\ntags:\n  - Periodic/Day\n---\n\n# ${dateISO}\n`;
    file = await app.vault.create(path, skeleton);
  }
  await app.fileManager.processFrontMatter(file, (fm) => {
    for (const [k, v] of Object.entries(metrics)) {
      if (v === "" || v == null) continue;
      fm[k] = v;
    }
  });
}
