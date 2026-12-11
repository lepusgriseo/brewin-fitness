# Brewin Fitness

Plan your training in Obsidian, log every set on your phone, and see how you're getting on. Plans,
routines, exercises and sessions are all ordinary notes.

---

## At a glance

**Train**
- [**Plans and routines**](#plans-routines-and-sessions): what to do on which day.
- [**A set logger**](#logging-a-session) for weights, calisthenics and cardio, with a rest timer and plates.
- [**A daily workout**](#the-daily-workout) beside the plan, with its own streak.
- [**Ladders**](#ladders): move to a harder variation when you've earned it.
- [**A guided cool-down**](#the-cool-down) for the muscles you worked.
- [**A tally**](#the-tally) for small sets through the day.

**See**
- [**Charts and records**](#charts-and-records) for every exercise.
- [**Body weight and measurements**](#body-weight-and-measurements) beside your training volume.
- [**Deload suggestions**](#deload-suggestions) when the numbers say you need a lighter week.

**Works with**
- [**Garmin activities**](#garmin-activities) brought in by a separate script.
- [**Brewin Habits and Brewin Planner**](#brewin-habits-and-brewin-planner): missed sessions and training days.

## Installing

In Obsidian, go to *Settings → Community plugins → Browse*, search for **Brewin Fitness**, then install
and enable it.

To install by hand, copy `main.js`, `manifest.json` and `styles.css` from the latest release into
`<vault>/.obsidian/plugins/brewin-fitness/`.

## Getting started

1. Open the dashboard from the dumbbell icon. It offers to make what's missing: exercises, a routine, a
   plan.
2. Start a routine from a preset, or build your own.
3. Put routines on weekdays in a plan.
4. Press **Start** on the day and log your sets.

---

## Features in more detail

Each section says what the feature is for. Open **More** for the details.

### Plans, routines and sessions

A **plan** puts routines on weekdays. A **routine** lists exercises and targets. A **session** is what you
did. Edit all of them in the library view.

<details><summary>More</summary>

- **Presets:** Strength 5×5, Hypertrophy full body and Calisthenics foundation, filled with your own
  exercises. Any it can't find is left out and named.
- **Equipment kits:** show only the exercises you can do at *Home*, *Gym* or *Travel*. Kits are set in
  *Settings → Logging*, one per line: `Home: Bodyweight, Dumbbell`. Exercises with no equipment set always
  show.
- **Pictures and links:** give an exercise `media:`, one per line. A picture or GIF from the vault shows
  under *How it's done*. A web address is only a link.

</details>

### Logging a session

Log set by set, with fields that suit the exercise: weight and reps, assisted or weighted reps, or
distance, time and pace.

<details><summary>More</summary>

- Under each barbell set: the plates for each side, from the bar and plates you have.
- The rest timer stays at the bottom. On a phone, swipe to move between exercises.
- ★ *New PB* shows when a set beats your best.
- **Undo** shows for a few seconds after a set or a finished session.

</details>

### The daily workout

Pick any routine to do every day, or on chosen days, outside the plan. It has its own card and streak.

<details><summary>More</summary>

Its sessions chart and set records, but never fill a plan slot. A missed day ends the streak and nothing
more. It isn't sent to the backlog.

</details>

### Ladders

List an exercise's variations, easiest first: push-up, diamond push-up, archer push-up. When you hit the
target two sessions running, the next step is offered.

<details><summary>More</summary>

Every target set must reach the top of the rep range, or the hold time. Nothing moves until you accept, and
you can choose any step yourself. Edit ladders in the routine window or in the note:

```yaml
- exercise: "[[Diamond Push-up]]"
  target_sets: 2
  target_reps: "8-15"
  ladder: ["[[Push-up]]", "[[Diamond Push-up]]", "[[Archer Push-up]]"]
```

</details>

### The cool-down

After a session, a few minutes of stretches for the muscles it worked. Press Start and put the phone
down: it counts, chimes and speaks each change.

<details><summary>More</summary>

- 5 minutes to start with. Leave out any stretch you don't want.
- Back, Pause, Skip and End are at the bottom. If the phone sleeps, it picks up in the right place.
- A stretch is an exercise of type `Stretch`. `per_side: true` holds each side. `hold_seconds: 45` sets
  its hold.
- Holds are saved in the session's note under `cooldown:`. They don't chart or set records.

</details>

### The tally

For small sets spread over the day, such as ten push-ups an hour. One tap logs a set, and a strip shows
which hours are done.

<details><summary>More</summary>

- Any exercise can be tallied: reps, seconds or km. Each pinned one has its own command.
- A day's tally is one session note of `kind: tally`. It has its own chart, and never counts as a planned
  session or a record.
- The card can be switched off.

</details>

### Charts and records

Progress for every exercise, drawn from your logged sets. **Records** lists your bests: weight, estimated
one-rep max, reps, hold, distance and pace.

### Body weight and measurements

*Log body measurements* saves weight, body fat and tape measurements in your day note. *Progression →
Body* charts one by week above your training volume.

### Deload suggestions

When sets fall short or effort climbs, the dashboard suggests a lighter week and says why.

<details><summary>More</summary>

It looks at the last two weeks. It speaks up when at least 30% of sets with a rep target fall short, and
more than before, or when average RPE reaches 8.5 and is rising. *Not this week* hides it.

</details>

### Garmin activities

Runs and rides show beside your sessions. They come from notes written by a separate script, because this
plugin doesn't talk to Garmin.

<details><summary>More</summary>

- An activity is a note tagged `garmin-activity`. *New activity* adds one by hand.
- *Log today's wellness* writes the day's vitals into your day note. If it has to create the note, it uses
  your day-note template.

</details>

### Brewin Habits and Brewin Planner

Missed sessions lower your odds in [Brewin Habits](https://github.com/lepusgriseo/brewin-habits)' rewards.
Your plan shows on [Brewin Planner](https://github.com/lepusgriseo/brewin-tasks)'s calendar.

<details><summary>More</summary>

The plugins share figures through notes in one folder (`Accountability` by default). Set the same folder in
each.

</details>

---

## Settings

- **General:** folders, units and charts, logging (bar, plates, rest timer, kits), vocabularies (muscle
  groups, equipment, exercise types), cross-plugin backlog.
- **Features**, each with a switch: daily workout, tally, cool-down, Garmin. Switching one off hides its
  card, commands and buttons. Its notes are kept.

---

## Reference

### The notes it reads

<details><summary>More</summary>

| Tag | Is | Default folder |
| --- | --- | --- |
| `brewin-plan` | a plan; its schedule is keyed by weekday | `Fitness/Plans` |
| `brewin-routine` | a routine | `Fitness/Routines` |
| `brewin-exercise` | an exercise | `Fitness/Exercises` |
| `brewin-session` | a session, its sets as properties (`kind: daily` or `tally` for those) | `Fitness/Sessions` |
| `garmin-activity` | an imported activity | `Fitness/Activities` |

Day notes hold `weight_kg`, `body_fat_pct`, `waist_cm`, `chest_cm`, `hips_cm`, `arm_cm` and `thigh_cm`. Old
sessions are archived by a command, never deleted.

</details>

### Commands

<details><summary>More</summary>

- **Open:** dashboard · library · progression
- **Start:** a session · today's scheduled session · today's daily workout · Cool down after today's workout
- **Log:** Quick tally… · Tally (one per pinned exercise) · Log body measurements · Log today's wellness
- **New:** exercise · routine · plan · activity
- Archive old sessions

</details>

### For your own notes

<details><summary>More</summary>

`app.plugins.plugins["brewin-fitness"].api.range("YYYY-MM-DD", "YYYY-MM-DD")` returns how much of the plan was
done over those days, workouts, daily-workout days done of days due, tally totals, activities by type, new
records and cool-downs.

</details>

### Network use

None. The spoken cues use only voices installed on your device, never online ones.

### Vault access

It reads only its own folders, the day notes and the shared backlog folder.

### Building

```bash
npm install
npm run dev      # rebuild on every change
npm run build    # type-check, then bundle
npm test
```

MIT licensed.
