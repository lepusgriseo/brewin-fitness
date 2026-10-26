// The text of a new day note. Pure, so the rule is tested: the day-note template when there is one
// (the vault's template carries no Templater syntax, so every creator can copy it as is), else the
// bare skeleton garmin-sync used to write.

/** What a day note starts as when there is no template to copy. */
export function daySkeleton(dateISO: string): string {
  return `---\nup: "[[Days]]"\ntags:\n  - Periodic/Day\n---\n\n# ${dateISO}\n`;
}

/** The new note's text. `{{date}}` and `{{title}}` (core Daily notes' placeholders) become the date. */
export function newDayNote(template: string | null, dateISO: string): string {
  if (!template || !template.trim()) return daySkeleton(dateISO);
  return template.replace(/\{\{\s*(date|title)\s*\}\}/g, dateISO);
}
