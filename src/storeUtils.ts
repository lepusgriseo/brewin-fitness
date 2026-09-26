// Shared Obsidian file-I/O helpers for the domain stores. Keeps ensureFolder /
// uniquePath / tag scanning in one place instead of duplicated per store.

import { App, CachedMetadata, normalizePath, TFile, TFolder } from "obsidian";

export async function ensureFolder(app: App, path: string): Promise<void> {
  const norm = normalizePath(path);
  const existing = app.vault.getAbstractFileByPath(norm);
  if (existing) return;
  try {
    await app.vault.createFolder(norm);
  } catch {
    /* already exists / race — ignore */
  }
}

export function uniquePath(app: App, folder: string, title: string, fallback = "Untitled"): string {
  const safe = title.replace(/[\\/:*?"<>|#^[\]]/g, "").trim() || fallback;
  let candidate = normalizePath(`${folder}/${safe}.md`);
  let n = 2;
  while (app.vault.getAbstractFileByPath(candidate)) {
    candidate = normalizePath(`${folder}/${safe} ${n}.md`);
    n++;
  }
  return candidate;
}

/** All markdown files under a folder (or the folder note itself). */
export function filesInFolder(app: App, folder: string): TFile[] {
  return app.vault
    .getMarkdownFiles()
    .filter((f) => f.path.startsWith(folder + "/") || f.path === folder + ".md");
}

/** Collected tag list (frontmatter + inline), with leading # stripped. */
export function collectTags(fm: Record<string, unknown>, cache: CachedMetadata | null): string[] {
  const tags = new Set<string>();
  const fmTags = fm.tags;
  if (Array.isArray(fmTags)) fmTags.forEach((t) => tags.add(String(t).replace(/^#/, "")));
  else if (typeof fmTags === "string") tags.add(fmTags.replace(/^#/, ""));
  cache?.tags?.forEach((t) => tags.add(t.tag.replace(/^#/, "")));
  return [...tags];
}

export function fileByPath(app: App, path: string): TFile | null {
  const f = app.vault.getAbstractFileByPath(path);
  return f instanceof TFile ? f : null;
}

/**
 * Rename a note within its folder to a new basename. Uses fileManager.renameFile
 * so Obsidian rewrites every wikilink that pointed at it. Returns the new path,
 * or the old path if nothing needed to change / the file is missing.
 */
export async function renameNote(app: App, oldPath: string, folder: string, newName: string, fallback: string): Promise<string> {
  const file = fileByPath(app, oldPath);
  if (!file) return oldPath;
  const safe = newName.replace(/[\\/:*?"<>|#^[\]]/g, "").trim() || fallback;
  if (safe === file.basename) return oldPath;
  const dest = uniquePath(app, folder, safe, fallback);
  await app.fileManager.renameFile(file, dest);
  return dest;
}

/** Move a note to trash (honouring the vault's trash preference). */
export async function trashNote(app: App, path: string): Promise<void> {
  const file = fileByPath(app, path);
  if (file) await app.fileManager.trashFile(file);
}

/** Resolve a wikilink basename to a concrete file, if one exists. */
export function resolveLink(app: App, basename: string, fromPath = ""): TFile | null {
  return app.metadataCache.getFirstLinkpathDest(basename, fromPath);
}

export { TFolder };
