// Equipment kits: named lists of what you have to hand ("Home", "Gym", "Travel"), so the exercise
// picker can show only what can be done today. Pure, no Obsidian imports.
//
// Written one kit per line in settings: "Home: Bodyweight, Pull-up bar, Dumbbell". A kit with nothing
// after the colon has everything. An exercise with no equipment set is always shown: unknown is not
// the same as unavailable.

export interface Kit {
  name: string;
  /** Lower-cased equipment names; empty = everything. */
  equipment: string[];
}

export const DEFAULT_KITS = "Home: Bodyweight, None, Pull-up bar, Dumbbell, Band\nGym:\nTravel: Bodyweight, None, Band, Jump rope";

export function parseKits(text: string): Kit[] {
  const out: Kit[] = [];
  for (const line of text.split("\n")) {
    const m = /^\s*([^:]+?)\s*:(.*)$/.exec(line);
    if (!m || !m[1]) continue;
    if (out.some((k) => k.name.toLowerCase() === m[1].toLowerCase())) continue;
    const equipment = m[2].split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
    out.push({ name: m[1], equipment });
  }
  return out;
}

/** Can an exercise needing `equipment` be done with this kit? null kit = no filter. */
export function inKit(equipment: string | null | undefined, kit: Kit | null): boolean {
  if (!kit || !kit.equipment.length) return true;
  const e = (equipment ?? "").trim().toLowerCase();
  if (!e) return true;
  return kit.equipment.includes(e);
}
