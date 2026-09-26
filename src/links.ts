// Pure wikilink helpers. Exercises and routines are referenced by wikilink so
// the notes stay navigable in Obsidian; internally we key on the link's basename.
// No Obsidian imports.

/**
 * Extract the target basename from a wikilink string.
 *   "[[Barbell Back Squat]]"        -> "Barbell Back Squat"
 *   "[[Squats/Barbell Back Squat]]" -> "Barbell Back Squat"
 *   "[[Barbell Back Squat|Squat]]"  -> "Barbell Back Squat"
 *   "Barbell Back Squat"            -> "Barbell Back Squat" (bare string tolerated)
 * Returns null for empty / non-string input.
 */
export function parseWikiLink(v: unknown): string | null {
  if (v == null) return null;
  let s = String(v).trim();
  if (!s) return null;
  const m = /^\[\[(.+?)\]\]$/.exec(s);
  if (m) s = m[1];
  s = s.split("|")[0]; // drop alias
  s = s.split("/").pop() ?? s; // drop path, keep basename
  s = s.split("#")[0]; // drop heading ref
  return s.trim() || null;
}

/** Wrap a note basename as a wikilink. */
export function toWikiLink(name: string): string {
  return `[[${name}]]`;
}

/** True when two link/name values resolve to the same basename (case-insensitive). */
export function sameLink(a: unknown, b: unknown): boolean {
  const x = parseWikiLink(a);
  const y = parseWikiLink(b);
  return !!x && !!y && x.toLowerCase() === y.toLowerCase();
}
