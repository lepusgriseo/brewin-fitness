# Brewin Fitness

An Obsidian plugin that keeps training in the vault: a plan, its routines, an exercise catalogue, and
every set you actually logged — as notes, with the charts drawn from them.

## What it does

- **Plan → Routine → Exercise → Session.** A plan schedules routines onto weekdays; a routine lists
  exercises with their targets; a session is what happened, logged set by set in the app.
- **Set logging for more than barbells.** Strength (weight × reps), calisthenics (reps, assisted or
  weighted), cardio (distance, duration, pace) and vitals, each with the fields that make sense for
  it rather than one shape forced on all four. Estimated one-rep max is derived where it applies.
- **A tally for small sets through the day** — ten push-ups every waking hour, say. One tap per set
  from the dashboard, a quick-log window, or a per-exercise command on the phone's toolbar; a strip of
  waking hours shows which hours are done. Any catalogue exercise can be tallied (reps, seconds or km).
  A day's tally is one session note of `kind: tally` with each set timestamped; it never counts as a
  planned session, a "last time" or a record, and charts on its own as *Daily tally*. The card can be
  switched off (Settings → *Show the Tally card*); the pinned exercises are kept.
- **A guided cool-down after a workout.** Finish a session and a card offers a few minutes of
  stretches for the muscles it worked: each exercise's main muscle counts twice and its others once,
  and stretches are picked best first, each one moving the next pick on to somewhere else, until the
  time runs out (Settings → *Cool-down*, 5 minutes to start). Leave any out, then Start and put the
  phone down: a big countdown for each hold, a tone when a hold begins, a chime and a spoken cue to
  change sides or move on, with Back, Pause, Skip and End at the bottom. It runs on the wall clock, so
  a phone that sleeps comes back in the right place; a hold cut short logs only what was held. The
  holds go into the session's own note, and never chart, set a record or count toward the plan:
  ```yaml
  cooldown:
    - exercise: "[[Standing Quad Stretch]]"
      left: 45
      right: 45
    - exercise: "[[Child's Pose]]"
      seconds: 30
  ```
  A stretch is any exercise of type `Stretch`. Two properties shape it, both set in the exercise
  dialog as well: `per_side: true` holds it on the left, then the right; `hold_seconds: 45` is its
  hold (per side), else the setting's default.
- **A daily workout outside the plan** — a foundation done every day, with the plan on top for new
  skills. Choose any routine as the daily one (Settings → *Daily workout*, or the dashboard's Daily
  card) and the days it's due. It gets its own card: start or continue today's, the streak, and this
  week's days. Its sessions are `kind: daily`: they chart, set records and are "last time" for their
  own routine, but never fill a plan slot. A missed day ends the streak and nothing more: it isn't
  counted against the plan or sent to the backlog. The review notes get it as *days done of days due*.
- **Ladders.** Any routine slot can carry a `ladder:` of variations, easiest first (Push-up → Diamond
  → Archer). Clear the top of the rep range, or the hold time, on every target set two sessions
  running and the Daily card offers the next step; nothing moves until you accept. Tap a ladder on
  the card to put the slot on any step, up or down. The session logger shows the step and what
  unlocks the next. Ladders are edited in the routine dialog (*Add a ladder*) or in the note:
  ```yaml
  - exercise: "[[Diamond Push-up]]"
    target_sets: 2
    target_reps: "8-15"
    ladder: ["[[Push-up]]", "[[Diamond Push-up]]", "[[Archer Push-up]]"]
  ```
- **In the logger** (1.12): under each barbell set, what to load on each side for its weight
  (Settings → *Logging*: bar weight and the plates you have). Logging a set or finishing a session
  shows **Undo** for a few seconds. On a phone, swipe left or right to move between exercises; the
  rest timer stays in the bar at the bottom wherever you are. A ★ *New PB* badge shows when a set
  beats the exercise's best, and a ladder slot says what it needs to move up ("1 more session of
  2 × 15 reps → Archer Push-up").
- **Pictures and links per exercise.** `media:` on an exercise note (or *Pictures and links* in the
  exercise window), one per line: a picture or GIF in the vault (`[[Push-up.gif]]`) is shown under
  *How it's done* in the logger and in the cool-down player; a web address is a link, never fetched.
- **Equipment kits.** Adding an exercise offers *All · Home · Gym · Travel* chips that show only what
  the kit allows (Settings → *Logging* → *Equipment kits*, one per line: `Home: Bodyweight, Dumbbell`).
  The choice is kept per device. Exercises with no equipment set are always shown.
- **Routine presets.** *New routine* can start from Strength 5×5, Hypertrophy full body or
  Calisthenics foundation, filled with your library's own exercises (each slot tries a few names;
  any it can't find is left out and named).
- **Deload suggestions.** When, over the last two weeks, 30% or more of the sets with a rep target
  fall short of it and more than before, or the average RPE reaches 8.5 and climbs, the dashboard
  suggests a lighter week, says why and names the lifts falling short. *Not this week* hides it.
- **Body weight and measurements.** *Log body measurements* writes weight, body fat and tape
  measurements (`waist_cm`, `chest_cm`, `hips_cm`, `arm_cm`, `thigh_cm`) into the day note.
  Progression → *Body* charts the chosen one by week with training volume underneath, the two charts
  lined up week for week, each with its own axis.
- **Records.** Progression → *Records*: every exercise's bests (top weight, estimated 1RM, reps,
  hold, distance, pace), the newest record first, ★ for one set in the last 7 days; tap a row for
  its chart.
- **First use.** Until there's a plan, a routine, an exercise and a session, the dashboard explains
  the four and offers to make the next; the library's empty tabs say what goes in them.
- **Settings as pages**, as in the Planner: General (folders, units, logging, vocabularies, backlog)
  and a page per feature (Daily workout, Tally, Cool-down, Garmin) whose switch takes the feature's
  card, commands and buttons away; its notes are kept.
- **Progression charts** drawn as inline SVG from the logged sets — no chart library, no network, and
  they render the same on mobile.
- **A library view** for editing exercises, routines and plans without hand-writing frontmatter, with
  muscle groups, equipment and exercise types as configurable vocabularies.
- **Garmin activities.** Runs and rides arrive as their own notes (tagged `garmin-activity`, written
  by a separate sync script) and are read alongside logged sessions, so the dashboard shows both.
  There is also a manual *New activity* command for when the sync cannot reach Garmin.
- **Wellness into day notes.** A command writes the day's vitals into the periodic day note's
  frontmatter, where the rest of the vault's dashboards can already see them. A day note it has to
  create is made from the day-note template (Settings → *Day note template*), so it matches every other.
- **A missed-session backlog** shared with the sibling Brewin plugins, so falling behind here costs
  you something in Brewin Habits' reward economy.
- **Numbers for review notes.** A read-only `api.range("YYYY-MM-DD", "YYYY-MM-DD")`, called from
  dataviewjs, returns how much of the active plan was logged over those days (counted only from when
  the plan began, and only days that are over), the workouts, tally totals, activities by type, any
  personal record that beat an earlier best, and how many finished workouts a cool-down followed. The
  vault's weekly and monthly reviews use it.

## The notes it reads

Four tags, one per kind, in four folders: `brewin-plan`, `brewin-routine`, `brewin-exercise`,
`brewin-session`, plus `garmin-activity` for imported activities. A plan's schedule is frontmatter
keyed by weekday; a session records its sets as structured frontmatter so it stays queryable by
Dataview and readable without the plugin.

Old sessions are moved to an archive folder by a command rather than deleted.

## Views, commands, settings

Four views — dashboard, library, progression, and the session logger — on the `dumbbell`,
`plus-circle`, `library` and `line-chart` ribbon icons. Commands: open each view, *Start a session*,
*Start today's scheduled session*, *Start today's daily workout*, *Cool down after today's workout*, *Quick tally…* and one *Tally <exercise>* per pinned exercise, new exercise / routine / plan / activity, *Log wellness*, and
*Archive old sessions*.

Settings cover the five folders, the active plan, weight and distance units, the first day of the
week, how many weeks the charts cover, the muscle-group / equipment / exercise-type vocabularies,
the day-notes folder, the shared backlog folder, the daily workout and its days, the tally's
waking hours and card, and the cool-down (offered or not, its length, the default hold, spoken cues).

## Vault access

Fitness reads only its own folders (plans, routines, exercises, sessions, activities, the day notes
and the shared backlog folder), by walking them; it never lists the rest of the vault.

## Network use

None. Fitness makes no network requests: charts are drawn from your notes, the chime is made on the
device, and the cool-down's spoken cues use only voices installed on the device (`localService`).
Online voices, such as Chrome's "Google …" ones, send the text to a server to be spoken, so they
are never chosen; with no on-device voice the cues stay silent and the chime still marks each step.
Garmin data arrives only through notes written by a separate importer.

## Installing

In Obsidian, open *Settings → Community plugins → Browse* and search for **Brewin Fitness**. Until it
is listed there, install it from this repository with [BRAT](https://github.com/TfTHacker/obsidian42-brat),
or copy `main.js`, `manifest.json` and `styles.css` from the latest release into
`<vault>/.obsidian/plugins/brewin-fitness/` and enable it.

## Building

```bash
npm install
npm run dev      # watch
npm run build    # type-check, then bundle
npm test
```

The models, schedule maths, set metrics, one-rep-max formulas, statistics and chart geometry are pure
modules with no Obsidian imports; the stores, views and modals are not unit-tested.

## Caveats

Every folder is a setting; the defaults live under `Fitness/`. Garmin activities and wellness
figures are read from notes written by an external script — this plugin does not talk to Garmin itself. No support
is promised.

MIT licensed.
