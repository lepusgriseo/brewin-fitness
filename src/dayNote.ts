import { App, TFile, normalizePath } from "obsidian";
import { ensureFolder, fileByPath } from "./storeUtils";
import { newDayNote } from "./dayTemplate";

/**
 * Merge a set of scalar frontmatter keys into a daily note, creating it from the day-note
 * template (the same note `garmin-sync` and core Daily notes make) when it doesn't exist yet.
 * Only the passed keys are written; everything else in the note is left alone.
 */
export async function upsertDayMetrics(
  app: App,
  folder: string,
  dateISO: string,
  metrics: Record<string, number | string>,
  templatePath = "",
): Promise<void> {
  const path = normalizePath(`${folder}/${dateISO}.md`);
  let file = fileByPath(app, path);
  if (!(file instanceof TFile)) {
    await ensureFolder(app, folder);
    const template = templatePath ? fileByPath(app, templatePath) : null;
    const text = template instanceof TFile ? await app.vault.read(template) : null;
    file = await app.vault.create(path, newDayNote(text, dateISO));
  }
  await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(metrics)) {
      if (v === "" || v == null) continue;
      fm[k] = v;
    }
  });
}
