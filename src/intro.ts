// First use: the four things Fitness is made of, and which one to make next. Pure, no Obsidian imports.
//
// Read top-down, a plan says which routine is on which day, a routine lists exercises with their sets
// and reps, an exercise is one movement in your library, and a session is one workout as you did it.
// They are made bottom-up, though: an exercise before a routine can list it, and so on.

export type IntroKind = "plan" | "routine" | "exercise" | "session";

export interface IntroStep {
  kind: IntroKind;
  title: string;
  /** What it is, in one line. */
  what: string;
  /** How many there are. */
  count: number;
  /** The button that makes one. */
  action: string;
}

export interface IntroCounts {
  plans: number;
  routines: number;
  exercises: number;
  sessions: number;
}

/** The order they're made in: each needs the one before (a session can be ad hoc, so it needs only exercises). */
export const BUILD_ORDER: IntroKind[] = ["exercise", "routine", "plan", "session"];

/** The four, in the order they're explained (plan → routine → exercise → session). */
export function introSteps(c: IntroCounts): IntroStep[] {
  return [
    { kind: "plan", title: "Plan", what: "Which routine is on which day of the week.", count: c.plans, action: "New plan" },
    { kind: "routine", title: "Routine", what: "A workout to repeat: exercises in order, with sets, reps and rest.", count: c.routines, action: "New routine" },
    { kind: "exercise", title: "Exercise", what: "One movement in your library, and how it's measured.", count: c.exercises, action: "New exercise" },
    { kind: "session", title: "Session", what: "One workout as you did it: every set logged, from a routine or as you go.", count: c.sessions, action: "Start a session" },
  ];
}

/** The one to make next (the first missing in build order), or null once there's one of each. */
export function nextIntroStep(c: IntroCounts): IntroKind | null {
  const count: Record<IntroKind, number> = { plan: c.plans, routine: c.routines, exercise: c.exercises, session: c.sessions };
  return BUILD_ORDER.find((k) => count[k] === 0) ?? null;
}
