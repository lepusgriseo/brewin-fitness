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
  planned session, a "last time" or a record, and charts on its own as *Daily tally*.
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
  the plan began, and only days that are over), the workouts, tally totals, activities by type, and any
  personal record that beat an earlier best. The vault's weekly and monthly reviews use it.

## The notes it reads

Four tags, one per kind, in four folders: `brewin-plan`, `brewin-routine`, `brewin-exercise`,
`brewin-session`, plus `garmin-activity` for imported activities. A plan's schedule is frontmatter
keyed by weekday; a session records its sets as structured frontmatter so it stays queryable by
Dataview and readable without the plugin.

Old sessions are moved to an archive folder by a command rather than deleted.

## Views, commands, settings

Four views — dashboard, library, progression, and the session logger — on the `dumbbell`,
`plus-circle`, `library` and `line-chart` ribbon icons. Commands: open each view, *Start a session*,
*Start today's scheduled session*, *Quick tally…* and one *Tally <exercise>* per pinned exercise, new exercise / routine / plan / activity, *Log wellness*, and
*Archive old sessions*.

Settings cover the five folders, the active plan, weight and distance units, the first day of the
week, how many weeks the charts cover, the muscle-group / equipment / exercise-type vocabularies,
the day-notes folder, the shared backlog folder, and the tally's waking hours.

## Installing

Not in the community directory. Install from this repository with
[BRAT](https://github.com/TfTHacker/obsidian42-brat), or copy `main.js`, `manifest.json` and
`styles.css` into `<vault>/.obsidian/plugins/brewin-fitness/` and enable it.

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

Written for one vault, so the default folders match its layout; they are settings. The Garmin side
expects notes written by an external script — this plugin does not talk to Garmin itself. No support
is promised.

MIT licensed.
