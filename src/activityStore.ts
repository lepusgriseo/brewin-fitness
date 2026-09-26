import { App, TFile } from "obsidian";
import { BrewinFitnessSettings } from "./settings";
import {
  Activity,
  activityFromFrontmatter,
  GARMIN_ACTIVITY_TAG,
  labelFor,
  NewActivityFields,
  renderManualActivity,
} from "./activity";
import { collectTags, ensureFolder, fileByPath, filesInFolder, uniquePath } from "./storeUtils";

/**
 * Reads the `#garmin-activity` notes written by the `garmin-sync` script (or by hand
 * via the New-activity modal). Read-mostly: the only write is `createManual`.
 */
export class ActivityStore {
  constructor(private app: App, private settings: BrewinFitnessSettings) {}

  getActivities(): Activity[] {
    const out: Activity[] = [];
    for (const file of filesInFolder(this.app, this.settings.activitiesFolder)) {
      const cache = this.app.metadataCache.getFileCache(file);
      const fm = (cache?.frontmatter ?? {}) as Record<string, unknown>;
      if (!collectTags(fm, cache).includes(GARMIN_ACTIVITY_TAG)) continue;
      out.push(activityFromFrontmatter(fm, file.path, file.basename));
    }
    // newest first
    return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.title.localeCompare(a.title)));
  }

  getByPath(path: string): Activity | null {
    const file = fileByPath(this.app, path);
    if (!file) return null;
    const cache = this.app.metadataCache.getFileCache(file);
    const fm = (cache?.frontmatter ?? {}) as Record<string, unknown>;
    if (!collectTags(fm, cache).includes(GARMIN_ACTIVITY_TAG)) return null;
    return activityFromFrontmatter(fm, file.path, file.basename);
  }

  async createManual(f: NewActivityFields): Promise<TFile> {
    await ensureFolder(this.app, this.settings.activitiesFolder);
    const label = labelFor(f.typeKey);
    const base = `${f.date} ${label}` + (f.distanceKm ? ` ${f.distanceKm}km` : "");
    const path = uniquePath(this.app, this.settings.activitiesFolder, base, `${f.date} Activity`);
    const nowISO = new Date().toISOString().slice(0, 19);
    return this.app.vault.create(path, renderManualActivity(f, this.settings.hubNote, nowISO));
  }
}
