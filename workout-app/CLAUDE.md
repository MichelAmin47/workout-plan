# CLAUDE.md (workout-app)

This file provides guidance to Claude Code (claude.ai/code) when working with code in `workout-app/`. See the root `CLAUDE.md` for the monorepo layout and how this app relates to `voeding-app` / `shared`.

## Project Overview

A Vite + React app that renders a 14-week gym training plan across two schemas (schema 1: calWeeks 23–30, schema 2: calWeeks 31–36). The component (`fitness_schema.jsx`) lives at this app's root and is self-contained — all styling is inline, no CSS file.

## Dev server

Run from inside `workout-app/`:

```bash
npm run dev      # http://localhost:5173
npm run build
npm run preview
```

Requires Node.js 20.19+ or 22.12+. The project was developed on Node 22.22.3 (nvm).

## Android build

The production app (`main` branch) points its WebView at `https://workout-plan-taupe.vercel.app` via the `server.url` in `capacitor.config.ts` (repo root). **JS/UI changes pushed to `main` are picked up automatically after a pull-to-refresh in the running app — no APK rebuild required.**

`cap sync` + APK rebuild is only needed when native Android files change (e.g. `capacitor.config.ts` itself, Java plugins, `AndroidManifest.xml`, `build.gradle`). `capacitor.config.ts` and `android/` both live at the **repo root** (one level up from this app), so run this from the repo root, not from `workout-app/`:

```bash
npm run build --prefix workout-app && npx cap sync android
```

`cap sync` copies `workout-app/dist/` (per `webDir: 'workout-app/dist'` in the root `capacitor.config.ts`) into `android/app/src/main/assets/public/` and updates `android/app/src/main/assets/capacitor.config.json` (gitignored). After syncing native changes, rebuild and install the APK in Android Studio.

**Important:** `android/app/src/main/res/values/strings.xml` holds the launcher app name (`app_name`) and package name. It is tracked in git but NOT updated by `cap sync` — if `appName` or `appId` changes in `capacitor.config.ts`, update `strings.xml` manually too.

## File layout

Paths below are relative to `workout-app/` unless noted otherwise:

```
fitness_schema.jsx        ← the component (edit this for data/UI changes)
index.html                ← single page shell; mounts /src/main.jsx, favicon from /public
src/
  main.jsx                ← React root; wraps <App /> in StrictMode, mounts to #root
  App.jsx                 ← one-liner wrapper: `return <FitnessSchema />`
  supabase.js             ← Supabase client (createClient with env vars)
  redesign.js             ← "Snel" redesign: feature flag helpers + design tokens (see "Redesign Snel" below)
  snel/dayArt.js          ← day → silhouette (tile) + illustration (banner) mapping, the one place; DAY_ART placements
  snel/DayBanner.jsx      ← SnelDayBanner, the day banner under the day strip (new look only)
  snel/Backdrop.jsx       ← SnelBackdrop, the shared backdrop of the timer card and the chart sheet (new look only)
  snel/timerExercises.js  ← pure: which exercise(s) the timer card shows (+ supersetGroups); tested by scripts/test-timer-exercises.mjs
  snel/timerChart.js      ← pure: range + geometry of the timer card's mini charts; tested by scripts/test-timer-chart.mjs
  snel/TimerChart.jsx     ← SnelTimerChart, the mini chart itself (SVG, memo; new look only)
  assets/dagiconen/       ← optimised day icons: silhouetten/ (inlined as data URLs) + illustraties/ (separate precached files); generated from docs/redesign-snel/reference/dagiconen/ with scripts/svgo-dagiconen.config.mjs
  index.css               ← minimal reset only (body margin: 0, #root min-height: 100svh)
  App.css                 ← unused (default Vite scaffold leftover, safe to ignore)
  assets/
    react.svg / vite.svg  ← unused scaffold assets
    hero.png              ← unused
public/
  favicon.svg             ← orange dumbbell icon shown in browser tab
  icons.svg               ← unused
  boxing-bell.mp3         ← bell sound played natively by TimerPlugin on Android
.env                      ← not committed; holds VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
vite.config.js            ← @vitejs/plugin-react + vite-plugin-pwa (incl. the runtime cache for the redesign fonts); `build.assetsInlineLimit` keeps the banner illustrations as separate files; no aliases
docs/redesign-snel/       ← redesign spec (redesign-snel.md, source of truth for the 5-PR series) + reference/ mockups (design-canvas HTML, read values only) + reference/dagiconen/ (day-icon source SVGs and banner-mockup.png; not imported by the app)
eslint.config.js          ← standard Vite scaffold ESLint config (react-hooks, react-refresh)
package.json              ← scripts: dev / build / preview / lint; @capacitor/core + @capacitor/haptics only (cli/android tooling lives in the root package.json)
sql/                      ← migration.sql, migration_week31-36.sql — workout schema/exercise migrations (reference only, not auto-applied)
knowledge_docs/           ← workout-app-specific docs (e.g. pre_merge_testlijst_bijgewerkt.md); project-wide docs live in the root knowledge_docs/ instead
timer_mock.jsx            ← standalone timer UI mock, not imported by the app
screenshots/              ← reference screenshots from past feature work (redesign "Snel" screenshots go on a private Artifact page linked from the PR, never in git — see the spec's "Testing rules")

../ (repo root)
  capacitor.config.ts     ← webDir: 'workout-app/dist'; server.url points at production
  android/                ← Capacitor Android project (generated, do not edit build files)
    app/src/main/
      java/com/workout/plan/
        MainActivity.java              ← registers BatteryOptimizationPlugin + TimerPlugin
        TimerPlugin.java               ← thin Capacitor wrapper; binds to TimerService
        TimerService.java              ← owns the countdown, FGS, notification + action buttons
        TimerActionReceiver.java       ← BroadcastReceiver for lock-screen ↺/✕ button taps
        BatteryOptimizationPlugin.java ← requests battery optimization exemption
      res/
        drawable/ic_timer_notification.xml ← flat monochrome notification icon (required)
        raw/boxing_bell.mp3       ← bell audio used by TimerPlugin.playBell()
      AndroidManifest.xml         ← permissions + foreground service declaration
      res/values/strings.xml      ← app_name + package_name (tracked in git; update manually if appId/appName changes)
```

## Dependency versions (as of last update)

- React 19, react-dom 19
- Vite 8, @vitejs/plugin-react 6
- @supabase/supabase-js (latest) — weight persistence
- recharts (latest) — progress chart
- @capacitor/core, @capacitor/haptics@8.0.2 — `Haptics.impact()` for long-press feedback (this app's runtime deps only; `@capacitor/cli` + `@capacitor/android` live in the root `package.json` for native tooling)
- vite-plugin-pwa@1.3.0 — service worker for offline app-shell caching
- @fontsource/barlow, @fontsource/barlow-condensed (5.x) — self-hosted redesign fonts, only fetched when the "Snel" flag is on
- No routing, no state management, no CSS framework

## Environment variables

Required in `workout-app/.env` (not committed):
```
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
```

## Vercel deployment

Production URL: `https://workout-plan-taupe.vercel.app` (stable Vercel alias, never rotates).
The `main` branch auto-deploys to production. The `server.url` in the root `capacitor.config.ts` points here so the Android WebView always loads the latest production JS.

**Required Vercel dashboard settings** (Settings → for the Production environment):
- **Root Directory** → `workout-app` (set since the monorepo restructure — the app no longer lives at the repo root; no `vercel.json` exists, so this lives only in the dashboard. Confirmed working: live-update via pull-to-refresh tested successfully against this setting)
- Deployment Protection → **Disabled** (otherwise the Android WebView gets an auth challenge instead of the app)
- Vercel Toolbar → **Disabled** (injected toolbar breaks the mobile WebView layout)

## Component architecture

Everything lives in `fitness_schema.jsx`:

- **`schema`** — dynamic object built from Supabase (`schemas`, `schema_days`, `exercises`, `schema_weeks` tables). Cached in `localStorage["cached_schema_v7"]` for offline use. Phase label per week comes from `schema_weeks` (values in the database as of 2026-10-19: `"Deload"`, `"Opbouw"`, `"Nieuwe Prikkel"`, `"Gewicht verhogen"`, `"Piek gewicht"`); a week with no `schema_weeks` row falls back to the old rule `relWeek <= 3 ? "Opbouw" : "Nieuwe Prikkel"`. Built by `buildWeeks()` at module scope.
- **`buildWeeks(schemas, schemaDays, exercises, weekOverrides = [], schemaWeeks = [])`** — module-scope pure function. Transforms raw Supabase rows into week/day structures. Iterates all schemas in one pass, producing a flat array of all ISO weeks across all schemas and years, sorted by `yw`. Each week object includes `{ week, jaar, yw, label, phase, schemaId, startWeek, eindWeek, days }`. `phase` is looked up in `schemaWeeks` by `(schema_id, week_nummer)` with the hardcoded rule as per-week fallback. Each week has 7 days sorted by `dag_volgorde`. Training days have `barbell/spiergroep/kettlebell/core/mobility`; non-training days have only metadata (`type`, `dag_label`, `emoji`, `naam`). `schemaId` is used downstream to filter `restDayGoals` per schema. An exercise whose `categorie` matches none of these five buckets (four `===` checks plus `mobility`, no switch/default) is fetched but silently dropped — not rendered anywhere, not a crash.
- **`FitnessSchema`** (default export) — top-level component. Manages state: `selectedWeek`, `selectedDay` (index 0–6 into `week.days`, persisted to `localStorage["selectedDay"]`), `schema` (object `{ weeks, restDayGoals }` — the full built schema plus rest-day goal rows from Supabase, cached in `localStorage["cached_schema_v7"]`), `schemaGen` (integer counter incremented on every successful schema refresh — used as part of `WeekDayTile` keys to force remount after pull-to-refresh), `weights`, `expandedExercise`, `completedDays`, `completedExercises`, `swaps`, `swapModal`, `activeTimer`, `activeSection`, `timerLocked`, `schemaOffline` (bool — true when Supabase unreachable and serving from cache), `refreshing` (bool — pull-to-refresh in progress), `pullY` (raw px pulled). Also: `progressieOpen`, `progressieExercise`. Calls `useTimer`. The app header (top padding `14px`, tightened after the eyebrow line was briefly removed and left the header oversized) shows, top to bottom: an eyebrow reading the displayed schema's week range ("WEEK 37 – 43", from `week.startWeek`/`week.eindWeek`, set in `buildWeeks` from `schemas.start_week`/`eind_week`, white at 75% opacity — not the old eyebrow's `#888`, which was too low-contrast against orange to read mid-workout), the position within that block as the large title ("Week 2 van 7" — `week.week - week.startWeek + 1` of `week.eindWeek - week.startWeek + 1`, normal casing, no `textTransform`), and the phase badge. Title and eyebrow swapped which value each carries once (the range was briefly the title and the position the eyebrow — reversed back, since the range is fixed for the whole block while the position changes every week and is what's actually read at a glance). Both replaced a hardcoded "Basic Fit · Gevorderd" / "7-Weken Trainingsschema" pair, wrong (the count, not the eyebrow) for two of the three schemas once the app became a continuous multi-block schedule. A stale `cached_schema_v7` blob predating `startWeek`/`eindWeek` renders no eyebrow at all and falls back to a plain "Trainingsschema" title (no count) until the next background refetch fills it in — never the old hardcoded count. Offline shows a gray banner below the header. Since 2026-10-20 the eyebrow also carries the ISO year and is a button ("2027 · WEEK 37 – 43 ⌄") opening `YearSheet`; state adds `viewYear` (never persisted) and `yearSheetOpen`, and the header turns grey for the read-only archive (see "ISO week + year").
- **`SupersetBlock`** — renders one superset group (e.g. "SUPERSET 1") inside the Supersets section (every block except schema 1, `usesSupersetLayout(week)`). Shows a colored pill header, a rounded card with exercises separated by "GEEN RUST →" connectors, and an expanded weight panel when an exercise is tapped. Each exercise row includes `TypeBadge`. Props: `title`, `exercises`, `accentColor`, `lightColor`, plus shared weight/completion props.
- **`TypeBadge`** — small inline pill rendered next to an exercise name in `SupersetBlock`. Calls `inferExerciseType(name, categorie)` to return one of `"barbell"` / `"dumbbell"` / `"cable"` / `"machine"` / `null`. Returns `null` (renders nothing) for KB, core, and bodyweight exercises.
- **`Badge`** — shared small pill (9px bold, `2px 6px`, radius 10) used by `TypeBadge` and `HintBadges`. `OPTIONEEL`/`GEWIJZIGD` deliberately keep their own slightly larger outlined style.
- **`HintBadges({ text, onDark, textColor })`** — renders a hint string (`weight_hint`, or `note` for schema-1 spiergroep/KB/core/barbell) as a wrapping row of `Badge`s, split on `·` at render time (DB values are untouched, e.g. `"+gewicht · dropset"`). `hintColors()`: segments matching `gewicht` or `^+<digit>` ("+gewicht", "+gewicht piek", "+5kg", "Focusgewicht") → solid red `#dc2626`/white; everything else ("dropset", "deload", "60-70%", "per kant") → soft slate `#e2e8f0`/`#334155`. Segments over 20 chars stay plain text in `textColor` (free-text KB/core notes). `onDark` (schema-1 orange barbell card) → translucent white pill.
- **`buildPersonalRecords(weights)` / `PrText`** — the PR shown after the "Laatste keer" line in every expanded panel (`ExRow`, `SupersetBlock`, schema-1 barbell card): all-time max M weight per exact exercise string over every week in the already-loaded `weights` map (no extra request; offline = no weights = no PR, same as "Laatste keer"). Reps ignored, names not normalized, raw stored value shown (`${value}kg`). Deload rows never count (see "Deload weeks"). Built once per render as `personalRecords` (plain const after the `schemaLoading` guard, like `prescribedReps`). KB rows look up `displayName`, so a swapped row shows the swapped-in exercise's PR. Green + bold when the viewed week's logged M equals the PR. With no previous week but a PR, the line shows "PR Xkg" alone.
- **`DaySummarySheet`** — read-only summary of the selected day, opened only via the small tab `WeekDayTile` renders under the selected tile (`onOpenSummary`); built from already-loaded state, no fetches or writes. Deload rows get a "deload" chip and no PRs, and never serve as "vorige keer"/PR/sparkline input (see "Deload weeks"). Its helpers (`summarizeExercise`, `dayHasSummary`, `measuredWeeksM`, `formatNl`, `formatSummaryDate`) sit at module scope next to `findPrevWeight`. The sheet ends with a "Mobility, KB & Core" section (`finisherBlocks`, built in the `summaryOpen` IIFE): one block per non-empty day-screen section, in day-screen order with its name, emoji and accent (Mobility 🤸, Kettlebell (Full Body) 🔔, Core Finisher 🔥), each exercise as a chip by displayed name (after a swap). Done = `completedExercises.has(eKey(displayName, week, dag_nummer))` — the exact ExCircle key, so a tick on another day of the week never counts — rendered as a ✓ chip in the block's light/accent colours; not done is muted grey, never red. Chips for `ex.optional` exercises get the day screen's dashed orange border and the block header the OPTIONEEL pill. Replaced an earlier "Niet afgevinkt" line that listed only unticked exercises (a fully done day showed nothing). `dayHasSummary` also includes `day.mobility` alongside `kettlebell`/`core` — a structural no-op (mobility never logs a weight, the only exercise signal that check reads; it never reads `completedExercises`, so ticks alone don't make the tab appear).
- **`inferExerciseType(name, categorie)`** — module-scope helper. Checks `categorie === "barbell"` first, then falls through to regex patterns on the name: `/^(Barbell |T-Bar )/` or `name.includes("(barbell)")` → barbell; `name.includes("Dumbbell")` or `name === "Hammer Curl"` → dumbbell; `/Cable|Pulldown/` → cable; `/Machine|Leg Press|Hack Squat|Pec Deck/` → machine.
- **`StretchenCard`** — renders for `day.naam === "Anti-zit"` rust days. Shows a list of goals from `rest_day_goals` filtered by `dag_van_week === "stretchen"`. Icons keyed by `type` field (`trap`, `sta_op`, `avond`, `vacuum`).
- **`VrijeDagCard`** — renders for all other rust days. Shows goals from `rest_day_goals` filtered by `dag_van_week === "vrije_dag"`. Icons keyed by `type` (`gezin`, `optioneel`). Supports week-specific overrides: rows with `week_nummer === week.week` take priority over `week_nummer === 0` catch-all.
- **`PowerHourCard`** — renders for `day.type === "power_hour"` days. Hardcoded layout (no Supabase fetch): "Power Hour" header, "Externe sportzaal — buiten dit trainingsschema." body, "🕐 HIIT" badge.
- **`ZwemmenCard`** — renders for `day.type === "zwemmen"` days (swimming). Same shell as `BoksenCard` ("Zwemmen" header, "Banen zwemmen" body; new look: `waves` line icon, old look: `day.emoji`, default 🏊) plus a swim log: two inputs, minutes and metres, saved like the weight panel (no button). Like Boksen it only ever appears via a `week_overrides` row. See "Swim log (cardio_log)" below.
- **`BoksenCard`** — renders for `day.type === "boksen"` days. Same hardcoded-layout shape as `PowerHourCard`: "Boksen" header, "Boksen in Beverwijk" body, "🥊 Boksen & Zaktraining" badge. Boksen has no default slot in any schema — it only ever appears via a `week_overrides` row (see that table's schema below), never from `schema_days` directly.
  - Known inconsistency, deliberately left alone: both cards' header text uses `#ea580c`, not the `#f97316` used everywhere else for these two day types (tile accent, name-label color). Carried over unchanged from the original single cardio-fitness card; not worth unifying on its own.
- **`Section`** — always-expanded card wrapper used for each exercise category. Header shows section title + a timer button (⏱ label). Timer button uses section accent when active. Props: `title`, `icon`, `accent`, `timerSeconds`, `timerActive`, `onTimerClick`.
- **`ExRow`** — single exercise row (number badge, name, optional note, sets pill). When `onToggle` is provided (spiergroep, kettlebell), the row is clickable and renders a weight input panel below it when `expanded` is true. The panel contains M and Z number inputs (no visible "M:"/"Z:" label since 2026-10-06; the input's "kg" placeholder labels it, and Z stays hidden) that save to Supabase on change, a reps stepper (± buttons, non-input display) next to each, plus a previous-week reference line reading e.g. "Laatste keer — Week 33 · 40kg × 8 · PR 45kg". The number badge is rendered by `ExCircle`. Accepts `swapped` (bool) and `originalName` (string) props — when `swapped` is true, shows a purple "GEWIJZIGD" badge next to the name and renders `↩ originalName` below in gray. Accepts `hiitInterval` (`{ work, rest }` or null) — when set, renders a split badge (`Xs | Ys`) instead of the regular sets pill. See "Reps logging" below — the reps stepper markup is duplicated (not shared) across `ExRow`, the standalone Barbell block, and `SupersetBlock`.
- **`ExCircle`** — the circular number badge inside `ExRow`. Supports a 1000ms long press (`onLongPress`) to toggle exercise completion. Shows a green ✓ when completed. Long press works on both mouse and touch; suppresses the subsequent click to prevent the weight panel from toggling.
- **`WeekDayTile`** — 7-day week selector tile. Old look: shows day abbreviation (`dag_label`), emoji, multi-line name split per word, an orange dot above today's tile (plus a light-grey border when not selected), and a gray dot for rest days. "Today" (`isToday`, both looks) is only the tile whose date is today: today's ISO year + ISO week (`currentIsoWeek()`) and `dag_volgorde` = today's ISO weekday (`isTodayTile` in `FitnessSchema`). No dot in other weeks or in the archive; until 2026-12-12 every week showed it on today's weekday. 1000ms long press on training days toggles day completion; on special-activity days (power_hour/boksen/zwemmen) it opens the score prompt. Rest days ignore long press. Props: `day`, `isSelected`, `isToday`, `isCompleted`, `onSelect`, `onLongPress`. New look: abbreviation + silhouette, no name (see "Redesign Snel" → day-icons PR), the same today rule (accent dot on top).
- **`DayButton`** — legacy 4-day selector button (still present in code but no longer rendered; superseded by `WeekDayTile`).
- **`SwipeableRow`** — wrapper component around each KB exercise row. Detects a horizontal swipe of ≥60px with <30px vertical drift (mouse and touch) and fires `onSwipeRight`. Translates the row during swipe and snaps back. Suppresses the click event after a completed swipe via a `swiped` ref.
- **`BottomSheet`** — modal slide-up panel rendered when `swapModal` is set. Fixed overlay (zIndex 100) + fixed sheet (zIndex 101). Lists all KB exercises except the currently displayed one. Selecting an exercise calls `saveSwap()`, updates the `swaps` map, and closes the sheet.
- **`KB_EXERCISES`** — constant array of 30 KB exercise names defined outside the component, used to populate the bottom sheet list.
- **`dayColors` / `phaseColors`** — lookup maps from day ID / phase name to color tokens. These drive all theming; there is no CSS file. `phaseColors` has `Deload` / `Opbouw` / `Nieuwe Prikkel`; `phaseColorFallback` (neutral gray) is used for any other phase value so the header badge never crashes on an unknown label.
- **`initialView(allWeeks, today = currentIsoWeek())`** — where the app opens: `{ index, viewYear }` for today's ISO week of today's ISO year (see "ISO week + year"). A gap week opens the nearest earlier week of that year (else its first week); a year with no schema at all opens the latest year that has one, on its last week, as read-only archive. Replaced `currentWeekIndex`, which was: calculates the current ISO week number (shifts to Thursday of the current week, then counts weeks from Jan 1), then returns `allWeeks.findIndex(w => w.label === \`Week ${isoWeek}\`)`. Returned -1 outside the program range (fallback `selectedWeek = 0`). Its formula was wrong in years where Jan 1 is a Friday (see "ISO week + year").
- **`wKey(exercise, yw)`** — builds the in-memory map key `"exercise__yw"` used to look up weights from the `weights` state object. `yw` = `jaar * 100 + week` (e.g. `202653`, `202701`; `ywOf(jaar, week)` / `splitYw(yw)`), see "ISO week + year".
- **`dKey(yw, dayId)`** — builds the key `"yw__dayId"` used in the `completedDays` Set.
- **`eKey(exercise, yw, dayId)`** — builds the key `"exercise__yw__dayId"` used in the `completedExercises` Set.
- **`sKey(original, yw, dayId)`** — builds the key `"original__yw__dayId"` used in the `swaps` map.
- **`YearSheet`** — year picker opened from the header eyebrow ("2027 · WEEK 1 – 7 ⌄"): every `schemas.jaar`, newest first, current ISO year marked. Same open/close mechanics as `ScorePromptModal` (scroll lock, Escape, back gesture via `pushState`/`popstate`).

## Data shape

`week.days` is a 7-element array sorted by `dag_volgorde` (Mon–Sun). Each entry has:
- `dayId` — `schema_days.id` (UUID)
- `dag_nummer` — muscle-group ID 1–4 (nullable; null for non-training days)
- `type` — `"training"` | `"rust"` | `"power_hour"` | `"boksen"` | `"zwemmen"`
- `dag_label` — abbreviated day name (`"Ma"`, `"Di"`, …)
- `dag_volgorde` — sort order 1–7
- `emoji` — day emoji from DB
- `naam` — day name (e.g. `"Rug & Biceps"`, `"Anti-zit"`, `"Vrije dag"`)

Training days additionally have:
- `spiergroep` — muscle-group isolation exercises (array of exercise objects)
- `barbell` — single compound barbell lift (plain object, not array)
- `kettlebell` — full-body KB movements (array of exercise objects)
- `core` — core finisher exercises (array of exercise objects)
- `mobility` — warm-up exercises done right after the bike, before the first real exercise (array of exercise objects, `categorie: 'mobility'`). Always 3 per training day, `sets: '1x60sec'`, `reps`/`weight_hint` null, `optioneel: false`. Rendered first, above everything else — see "Section render order" below.

Exercise object fields:
```js
{ name: string, sets: string, note: string, optional?: true, hiitInterval?: { work: number, rest: number } }
```
`optional: true` renders the row with a dashed orange border and "OPTIONEEL" badge. Only appears on `spiergroep` exercises (last item per day). Kettlebell and core exercises never have `optional`. `hiitInterval` is set on kettlebell exercises when `hiit_work` / `hiit_rest` are non-null in the DB row; see the KB HIIT intervals section.

Each week object also carries:
- `schemaId` — UUID of the parent schema; used to filter `restDayGoals` so schema 1 and schema 2 rest-day content don't bleed into each other.
- `jaar` — ISO year (`schemas.jaar`); `week` — ISO week of that year; `yw` — `jaar * 100 + week`, the key every in-memory map uses (see "ISO week + year").
- `phase` — `"Deload"` | `"Opbouw"` | `"Nieuwe Prikkel"` (or a future block's own label). Read from the `schema_weeks` table by `(schema_id, week_nummer)`; when a week has no row, `buildWeeks` falls back to `relWeek <= 3 ? "Opbouw" : "Nieuwe Prikkel"`.

**Supabase `schema_weeks` columns**: `schema_id` UUID (FK → `schemas.id`, ON DELETE CASCADE), `week_nummer` INT (relative week 1..N, same meaning as `exercises.week_nummer` — **not** a calendar week), `phase` TEXT NOT NULL. PK `(schema_id, week_nummer)`. No CHECK on `phase` (a new block can introduce a new label with a plain INSERT). One row per relative week per schema; populated as a step in the schema-entry process. Fetched in `fetchSchemaData()` alongside the rest and passed to `buildWeeks()`; deliberately kept out of the `!schemas` throw guard so a missing/empty table falls back rather than bricking the app.

**Content area for non-training days**: When `day.type === "rust"`, either `StretchenCard` (if `day.naam === "Anti-zit"`) or `VrijeDagCard` (all other rust days) is shown; both pull their content from the `rest_day_goals` Supabase table filtered by `dag_van_week` and `g.schema_id === week.schemaId`. Week-specific rows (`week_nummer === week.week`) take priority over catch-all rows (`week_nummer === 0`). When `day.type === "power_hour"`, a hardcoded `PowerHourCard` is shown; when `day.type === "boksen"`, a hardcoded `BoksenCard` is shown; when `day.type === "zwemmen"`, `ZwemmenCard` (with the swim log) is shown — all three bypass the exercise sections entirely, including on a day that would otherwise have exercises (a training day overridden to Boksen for one week renders no exercise list, since `buildWeeks` discards the source day's exercises for any non-training effective type). The Progressie chart is shown in all cases (it reads all exercise weights globally). Training sections (Barbell/Spiergroep/KB/Core) are guarded by `{day.type === "training" && ...}`.

**Supabase `schema_days` columns**: `dag_label` TEXT, `dag_volgorde` INTEGER, `dag_nummer` INTEGER (nullable), `type` CHECK in ('training','rust','power_hour','boksen'), `emoji` TEXT, `spiergroep_naam` (→ `naam` in JS). Renamed from `cardio_fitness` (display name "Cardio Fitness") to `power_hour` (display name "Power Hour") — "Cardio Fitness" was the name of the gym, not the training type. `boksen` has no `schema_days` row of its own; it's scheduled per week via `week_overrides` only.

## Color tokens

`dayColors` is keyed by day id (1–4):
- `1` (Benen & Billen) — red `#e63946`
- `2` (Borst & Triceps) — blue `#2563eb`
- `3` (Rug & Biceps) — purple `#7c3aed`
- `4` (Schouders) — yellow `#ca8a04`

Optional exercise accent color is always orange `#f37121` (same as the app header/brand color), regardless of the current day.

## Redesign "Snel" (feature flag)

A dark visual redesign, rolled out in 5 PRs behind a per-device flag. Spec and approved mockups: `docs/redesign-snel/` (the spec wins over a mockup). Look only — no data, query, state or gesture changes.

- **Flag (new look is the default since PR 5a):** `localStorage["ui.redesign"]`: only `"uit"` means the old look; `"snel"`, absent, any other value and a storage error mean the new look. `readRedesignFlag()` (`getItem !== "uit"`) / `writeRedesignFlag()` (stores `"snel"` or `"uit"`, never removes the key) in `src/redesign.js`. To switch back to the old look: tap the week title (`<h1>`, in both looks) 5 times within 3 s (`handleTitleTap`, sliding window of tap timestamps in a ref) → toast "Nieuwe stijl uit", stored as `"uit"`; the same 5 taps switch it on again ("Nieuwe stijl aan"). No other UI. The same rule runs before React in an inline script in `index.html`, which sets the page background to `#0E1116` (`SNEL.bg`) so a cold start has no white frame; an effect in `FitnessSchema` keeps `document.documentElement.style.background` in step with the toggle. The "Schema laden…" screen is dark with the new look (the flag is read in the first render). PR 5b removes the old look, the flag and the `"uit"` value.
- **Tokens:** `src/redesign.js` — `SNEL` (every spec token plus the mockup-only phase-bar/tile values and `fontHead`/`fontBody`) and `SNEL_ARCHIVE` (same, grey `#94A3B8` accent for the read-only archive; not designed yet). `themeFor(snel, readOnly)` returns one of them or `null`; `FitnessSchema` computes `theme` once per render. `dayColorOnDark(kleur)` maps `schema_days.kleur` to its approved on-dark colour (explicit map — no single lighten function matched all four pairs within a few points; HSL lighten is the fallback for an unknown kleur).
- **Branching pattern:** every redesigned render site is `theme ? <new> : <old, unchanged>` (or a style object chosen by `theme`). Handlers are shared, never duplicated — e.g. `WeekDayTile` builds `tileHandlers`/`summaryTabHandlers` once and spreads them into both looks. With the flag on the root div only changes `background`; `color`/`fontFamily` stay, so not-yet-redesigned cards render as before on the dark page.
- **Fonts:** Barlow Condensed (600, 700, 700 italic) + Barlow (400, 500, 600, 600 italic), self-hosted via `@fontsource/*` latin files imported in `src/main.jsx`. Only `@font-face` rules ship in the CSS bundle; a woff2 is fetched only when text uses the family, i.e. only with the flag on. Not precached (would download for every device); a Workbox `runtimeCaching` CacheFirst rule (`redesign-fonts`) in `vite.config.js` caches them on first use for offline. Because they can arrive after the week tabs were centred (wider tabs), the centring effect re-runs on `document.fonts.ready` when the flag is on. That re-centre is instant (`behavior: "auto"`) and guarded by the effect's cleanup (`current` flag), so a callback from an earlier render never scrolls: since the dark loading screen (PR 5a) uses Barlow, the first render's callback (still `selectedWeek` 0) resolved after the real render and scrolled the tabs back to Week 23 on every cold start (fixed 2026-11-12). Two overlapping smooth `scrollIntoView` calls one frame apart can end at the wrong tab in Chromium, which is why the correction is not smooth.
- **Done in PR 1:** `SnelHeader` (eyebrow → year sheet, skewed phase pill — cyan when `week.phase === "Deload"`, "WEEK x / y" title, archive "Naar <jaar>"/"Nog geen schema" line), `PhaseBar`, week tabs, day strip (`WeekDayTile` with `theme`, `DayTileIcon` line icons), offline banner.
- **`PhaseBar`:** the displayed block's weeks (`schema.weeks` filtered on `schemaId`, `yw` order) grouped per consecutive identical `phase`. Before the selected week = done (dimmed), selected = 10 px with a white outline, after = outline only; `Deload` groups are cyan. Every week bar has the same width, deload included: a group is `flex: N 1 <3·(N−1)>px` (N = its week count; the basis is exactly its own 3 px inter-week gaps, so a plain `N 1 0` would make bars in bigger groups a few px narrower). Only the current group shows its name — block 37–43 has a different phase every week and seven names don't fit at phone width (decision 2026-11-10); a name in the right half of the bar aligns to its group's right edge so it never runs off the bar.
- **Done in PR 2 (training-day blocks):** with the flag on, `FitnessSchema` computes `blockColor` once per render: `mobility` = teal, `day` = `dayColorOnDark(day.kleur)` of the selected day (supersets, losse oefeningen, schema-1 spiergroep, core), `accent` = `theme.accent` (kettlebell, schema-1 barbell card). Switching days changes `day.kleur`, so the colours follow the selected tile. `Section`, `ExRow`, `ExCircle`, `SupersetBlock`, `PrText`, `SwipeableRow`, `BottomSheet`, `CustomTooltip`, `StretchenCard`, `VrijeDagCard`, `PowerHourCard`, `BoksenCard`, `ScoreSummary` and `StarRow` take an optional `theme` (plus `color` = block colour where it applies) and return the new look early or branch per element; with `theme` null their old output is unchanged. Gesture handlers are shared, e.g. `ExCircle` builds `pressHandlers` once and spreads it into both looks. New pieces, used only with the flag on: `SnelIcon` (line icons), `SnelTag`, `SnelSetPill`, `SnelSplitPill`, `SnelExName` (name + tags: OPTIONEEL, GEWIJZIGD, equipment, hint tags), `SnelProgressie` (gets the chart data already computed; adds only the display-only max-1RM stat and a dashed `ReferenceLine` on the viewed week; since 2026-12-12 it draws the 1RM as a cyan line + dots, styled like the weight line and with `connectNulls` like it — the "no `connectNulls`" rule under "Progressie chart" is the old look only), and in `src/redesign.js` `formatSnelSets`, `formatSnelTimer`, `snelHintTag` (the hint→tag mapping, same regex as `hintColors`). Flag-on only removals: the phase hint cards (green and purple) and the "Core dagelijks herhalen" footer. The inline log panel keeps its markup; with the flag on it only gets `row` background, a `line` divider and `text` colour for values, until PR 3. Decisions not in the spec are listed in the spec under "Decisions in PR 2".
- **Done in PR 3 (log panel, row borders, timer bar):** `PrText` lives in `src/snel/PrText.jsx` (moved unchanged; imported by both looks). `SnelLogPanel` (`src/snel/LogPanel.jsx`, own module so a harness can render it in isolation) replaces the inline log panel with the flag on at all three sites (`ExRow`, `SupersetBlock`, schema-1 barbell card); it is purely presentational — each site passes its existing values and the same `onWeightChange`/`onRepsChange` bodies, so saving, the success tick, reps prefill and PR detection are untouched; the kg input stays `type="number"`, only person M is rendered. Contrast pass step 1: `rowBorder(color)` (block colour 38 % over `row`) on standalone `ExRow`s, the superset inner frame and the barbell card; optional rows keep their dashed border; rows inside a superset stay borderless. `SnelTimerBar` replaces the bottom bar with the flag on; the old bar's four handlers became shared consts (`onUnlock`, `onPausePlay`, `onRestart`, `onStop`). States map onto the real timer (no work phase, "WERK" never shows): locked (after every start/restart) = only the lock in the middle slot (the old 🔓), unlocked = pause/play, restart, stop, paused = "GEPAUZEERD" + muted ring, done = success ring + bell + "KLAAR". The block colour + icon are captured at start in `activeSection.snel` (`snelTimerLook(key)`); null when started with the flag off → accent, no icon. `rowBorder`/`barBorder` live in `src/redesign.js`. Decisions are listed in the spec under "Decisions in PR 3".
- **Done in PR 4 (summary sheet, score popup):** `DaySummarySheet` and `ScorePromptModal` take `theme`; their open/close effect (scroll lock, Escape, history entry for the back gesture), state and `canSubmit` are shared and unchanged — only the markup branches. The summary's new look is `SnelDaySummary` (gets the rows, finisher blocks and counts `DaySummarySheet` already computed, plus `dayColor` for core); `finisherBlocks` carry a `kind` (`mobility`/`kettlebell`/`core`) for the per-row colour. `SummaryScoreCard`, `Sparkline` (96×44, accent / `oneRm`; points and scale unchanged) and `StarRow` (`size`, default 18) take `theme`. The score popup's new look is the presentational `SnelScorePopup` (`src/snel/ScorePopup.jsx`, own module for harness rendering); the meaning lines live in `src/scoreDescriptions.js`. One render site per overlay covers every entry point (tile long-press, Power Hour / Boksen card button, summary tab). Decisions are listed in the spec under "Decisions in PR 4".
- **Done in the day-icons PR (December 2026):** new look only (with `"uit"` pixel-identical to main). `WeekDayTile`'s `theme` branch: no name label, 74 px high, `aria-label={day.naam}`, a 30 px silhouette from `dayArtFor(day)` (`src/snel/dayArt.js`) drawn as a CSS `mask-image` on a `currentColor` span (`muted`, `accent` when selected or done); a day without art keeps its `DayTileIcon` line icon (Boksen, Anti-zit, Vrije dag, an unmatched training day). Done = icon in accent + an 18 px accent check badge at the top right (the old "done" icon case is gone). `SnelDayBanner` (`src/snel/DayBanner.jsx`) renders between the day strip and the content: day colour = `dayColorOnDark(kleur)` for training days, `accent` otherwise; "<dag_label> · <phase>" + `day.naam` (line break after "&"); the selected day's illustration as a lazy `<img>` placed by `DAY_ART[*].place`. `BANNER_WITHOUT_ART` (`fitness_schema.jsx`, `"plain"` | `"none"`) decides the banner on a day without art (pending Michel's choice). Adding art (e.g. boksen): optimise the files with the svgo command in `scripts/svgo-dagiconen.config.mjs`, add a `DAY_ART` entry and one line in `ART_BY_TYPE`/`ART_BY_NAME`. Silhouettes are `?inline` (data URLs in the JS bundle); illustrations are `?url` files, never inlined (`assetsInlineLimit` in `vite.config.js`) and precached (precache 10 → 16 entries). Gestures, selection, the summary tab and completion logic are unchanged. Decisions are listed in the spec under "Decisions in the day-icons PR".
- **Done in PR 5a:** the flag default (above), the dark loading screen, and the token `weightWord` (`"oranje"` in `SNEL`, `"grijs"` in `SNEL_ARCHIVE`) used in the new-look summary legend text ("Grafiekje: grijs is gewicht" in the archive). Decisions are listed in the spec under "Decisions in PR 5a".
- **Done in the timer-card / chart-sheet PR (December 2026):** new look only (with `"uit"` pixel-identical to main). While `timerLocked`, `SnelTimerCard` (centred, z 50) replaces `SnelTimerBar` over `SnelBackdrop` (`src/snel/Backdrop.jsx`, z 49, replaces the transparent lock div in the new look); unlock hands over to the unchanged bar. The card lists the exercise(s) from `timerExercises()` (`src/snel/timerExercises.js`, pure, `npm run test:timerexercises`): done = checked off OR M weight logged that week; supersets = first superset with a member not done (all members), other sections = first exercise not done. Rows are captured in `activeSection.card` (`{ yw, dayIdx, rows }`) at start and recomputed on restart for that week/day. `supersetGroups(day)` is the one superset split (render uses it too). "Laatste keer" text = `formatPrevText()` (also used by the three `SnelLogPanel` sites). `SnelLogPanel` takes `onOpenChart`/`chartLabel` (44×44 chart button; passed only for names in `namesWithWeights`); it opens `SnelChartSheet` (`chartSheetEx` state, history entry like `DaySummarySheet`, swipe-down on the handle) with `SnelProgressieBody` and `progressieData()` — the Progressie card (both looks) uses the same function. Decisions are listed in the spec under "Decisions in the timer-card / chart-sheet PR".
- **Done in the timer-chart PR (December 2026):** new look only. Each `SnelTimerCard` row can have a mini progression chart (`SnelTimerChart`). `timerRowsFor` adds `chart` to every row at start/restart: `timerChartPoints()` over `progressieData()`'s points for the timer's own block, or the last 8 logged weeks up to the timer's week when the block has fewer than 2, or null (never for core/mobility). `progressieData` points carry `yw` for this. Compare and sort on `yw`, but never subtract it: x distances use `weeksBetween()` (`isoWeekSerial`). A weight of 0 is a point, so test `!= null`, not truthiness. With a chart the ring is 120 instead of 150. Tests: `npm run test:timerchart`. Decisions are listed in the spec under "Decisions in the timer-chart PR".
- **Testing the redesign** (spec "Testing rules"): the Playwright harness aborts and counts every non-GET to Supabase (expected 0) and every other external host; no typing, long-press or selecting swipes. Timers are tested against a fake native bridge injected only by the test (`window.Capacitor.PluginHeaders` + `nativePromise`/`nativeCallback` for `NativeTimer`/`BatteryOptimization`, manual ticks) — on the plain web `NativeTimer` is "not implemented" and never ticks. Filled log-panel states are rendered by importing `SnelLogPanel` in a temporary, uncommitted Vite page. The score popup opens without a long-press via the Power Hour / Boksen card button (tapping stars is local state; Opslaan is never pressed); the training-day variant is rendered by importing `SnelScorePopup` the same way. Cases the live data lacks (e.g. a training day with only a score) are made by rewriting a Supabase GET response in `page.route` (`route.fulfill`), never by writing.
- **Not designed yet (same tokens applied, flagged in PRs):** archive mode, the boksen tile icon (lightning bolt; power_hour and zwemmen have silhouettes since the day-icons PR), the day banner on a day without illustration, offline banner, rest-day / Power Hour / Boksen / Zwemmen cards (incl. the swim log inputs), the swap sheet, the timer bar's done state. The "Schema laden…" loading screen is dark with the new look since PR 5a.

## Section render order

**Mobility** (added for the warm-up-before-training block, 🤸, `#0d9488`) renders first on every training day, *before* the schema-1/schema-2 branch below — `{day.mobility.length > 0 && <Section title="Mobility" ...>}`, right after `{day.type === "training" && (<>`. This placement is what makes it sit above BOTH schema 1's Barbell Hoofdoefening and schema 2's Supersets without touching either branch. Rows are bare `ExRow`s (no `SwipeableRow` — no swap for mobility; no `onToggle`/weight props — no weight panel/reps stepper/"Laatste keer" line), same minimal shape as a core row minus the swap wrapper. Timer key `"mobility"`, 60sec, same `handleTimerClick` mutual-exclusion mechanics as every other section. Deliberately invisible to the Progressie dropdown, `CORE_EXERCISES`, and `KB_EXERCISES` (all three only ever read their own specific category) and to `DaySummarySheet`'s "N oefeningen"/PR pills (only ever barbell/spiergroep) — included only in `dayHasSummary` and the sheet's "Mobility, KB & Core" section (see `DaySummarySheet` above).

**Schema 1 (2026 weeks 23–30; `!usesSupersetLayout(week)`):** Barbell → Spiergroep → Kettlebell → Core → Progressie. The Barbell section uses a solid orange card (not `ExRow`) but is also clickable and shows an inline weight panel when expanded.

**Every later block (`usesSupersetLayout(week)` — was `week.week >= 31`, which would have put 2027 weeks 1–30 back on schema 1's layout; data-driven detection doesn't work because schema 1 has two "Superset 1" notes of its own):** The Barbell and Spiergroep sections are replaced by a single **Supersets** section rendered via `SupersetBlock`. The Barbell exercise (note = `"Superset 1"`) and matching spiergroep exercises are grouped into SUPERSET 1; the remaining paired spiergroep exercises into SUPERSET 2; any remaining spiergroep exercises (empty `note`) into a "LOSSE OEFENINGEN" block. Order: Supersets → Kettlebell → Core → Progressie.

The progress note below the sections is driven by `week.phase`: "Opbouw" weeks show a progressive overload tip; "Nieuwe Prikkel" weeks show either an intro tip ("begin with a workable weight, build next week") or a peak tip ("go for max weight"), determined by checking whether `schema.weeks[selectedWeek + 1]?.phase === "Nieuwe Prikkel"` — if true it's the intro week, otherwise it's the peak week. These are two independent `{cond && ...}` blocks with no `else`, so a `"Deload"` week (or any other phase value) shows **no** note — deliberate: the deload facts are already on screen per exercise (`weight_hint` "deload · 60-70%", reduced set counts).

## Progressie chart

A collapsible **Progressie** section sits at the bottom of the content area. State: `progressieOpen` (bool), `progressieExercise` (string or null, defaults to first exercise).

When open it shows:
- A styled `<select>` dropdown with exercises ordered: current day's exercises first, then all barbell → spiergroep → kettlebell → core exercises from the full schema (deduplicated, excluding already-listed day exercises).
- A stats row with a single M — Max / gain card derived from the `weights` state already loaded on mount. (A matching Z — Max card existed until the 1RM line shipped — removed alongside the Z weight line below: Z had 14 rows total, all in week 24, none with reps, dormant since; `weights.Z`/`.repsZ` themselves are untouched, only this chart's rendering of them.) The Max figure is always orange `#f37121`; the gain figure's sign and color follow `mGain`'s sign — positive is green `#16a34a` with a `+` prefix, negative and zero are neutral slate `#64748b` with no `+` (a fixed unconditional `+` used to produce `+-4 kg` for a negative gain; fixed so only one sign is ever shown). Negative is deliberately *not* red — a weight drop in this app is often a deliberate reset to hit a rep target (see the 1RM line below), not a failure, so it gets the same neutral treatment as no change rather than an alarm color.
- A Recharts `LineChart` (220px height) with the weight line, `M`, in orange `#f37121`, `connectNulls`, week labels on X axis. Only one weight line — Z is not plotted.
- **Estimated 1RM line** (`M1RM`, Epley: `weight * (1 + reps/30)`, rounded to 1 decimal, via `estimatedOneRepMax()`) plotted on the *same* y-axis as weight — deliberately no second axis, since the vertical gap between the two lines is the point (same weight with more reps should visibly separate from the weight line; a weight drop with a reps gain should visibly show the 1RM line holding or rising while the weight line falls). Styled as its own series, not a faded copy of the weight line: solid blue `#0ea5e9` (the color freed up when the Z line was removed, reused rather than introducing a new one), thinner (`strokeWidth={2}` vs weight's `3`) and smaller dots to still read as secondary. An earlier same-orange/dashed/`strokeOpacity` treatment read as stray marks rather than a second series, especially with only a couple of weeks of reps logged so far — replaced with this solid, distinctly-colored line after that didn't hold up on-device. No `connectNulls` — a week with no usable reps breaks the line rather than bridging it, since a bridged point would assert a strength estimate that was never measured. Only rendered at all when the selected exercise has at least one usable 1RM point (`hasM1RM`) — a kettlebell exercise (reps never logged) shows the weight line alone, with no dead legend entry for a line that would draw nothing. `usableReps(raw)` is the guard: present, non-empty, and a positive number — reused from the reps-prefill work's own two-part `!== "" && != null` check (`weights.reps` arrives from `fetchUserData()` as `""` for a historical `NULL`, never `null` itself — the empty-string trap point 1 of `workout-app-development.md` was written about).
- A `CustomTooltip` component renders a white card with colored dots and bold kg values; the weight line's row also appends `× N` reps (reusing the "Laatste keer" line's own notation) when that week has usable reps — the 1RM row never repeats it, since it already reflects reps in its own value. A line with no value at a given week is simply absent from the tooltip that week (a native Recharts behavior, not custom-coded) — confirmed live, not assumed.

A week whose entry for the selected exercise is a deload row is dropped from `chartData` entirely — no x-tick, no null point — so neither line breaks at a deload week and the stat tiles never see it (see "Deload weeks").

The chart reads from the existing `weights` state — no additional Supabase fetch needed. `reps` was already selected (`select("*")`) and mapped before this feature; no query change, no cache-key bump (`weights` is never part of `cached_schema_v7` — it's fetched fresh every mount, never persisted to `localStorage` at all).

## Completion tracking

A 2000ms long press toggles completion state, persisted to Supabase. Long press is implemented inline per component using a `useRef` timer (not a custom hook, to avoid hook-in-loop issues). `triggerImpact()` fires on mobile when the long press triggers.

**Day completion** — long press on a `WeekDayTile` toggles the day's completion for the currently selected week, for training days. Stored in `completedDays` (Set, keyed by `dKey`). The green ✓ replaces the emoji in the tile. `power_hour`/`boksen`/`zwemmen` tiles also respond to long press (since point 10 — see "Star scores" below), but their completion is never a `completedDays` toggle: for those types the ✓ is driven purely by whether a `day_scores` row exists for that date, since they have no other completion signal (`dag_nummer` is `null` for all three — a swim row in `cardio_log` does not tick the tile either, and `completed_days.day` is the muscle-group id — structurally unable to hold them). `WeekDayTile`'s `isCompleted` prop branches on `day.type` for exactly this reason: a type-agnostic "either source counts" check was considered and rejected, because on a training day the same long press writes both a `completedDays` row and a `day_scores` row, and un-completing only deletes the former — a type-agnostic check would leave the tile permanently checked with no way to undo it.

**Exercise completion** — long press on an `ExCircle` toggles that exercise's completion for the current week and day. Stored in `completedExercises` (Set, keyed by `eKey`). The circle turns solid green with ✓. The click event after a long press is suppressed via `e.stopPropagation()` to prevent the weight panel from opening.

Both sets are fetched on mount from Supabase. The `completedDays` key uses `dayId` (the muscle-group ID 1–4), not the day index.

**Long press implementation details:** The timer starts on `mousedown` / `touchstart`. It is cancelled on `mouseup` / `touchend`. `onMouseLeave` is intentionally NOT used as a cancel trigger — mouse drift during a hold would reset the timer. For touch, `touchmove` only cancels if the finger has moved more than 10px from the start position (stored in a `startPos` ref), preventing natural hand tremor from resetting the timer. The threshold is 1000ms. The root app div has `userSelect: none` / `WebkitUserSelect: none` to prevent the iOS/Android copy-paste callout from appearing during a hold.

The Supabase table schemas:
```
completed_days:
  jaar  int        (ISO year, NOT NULL; see "ISO week + year")
  week  int
  day   int        (day id, 1–4)
  unique constraint on (jaar, week, day)   (no id column)

completed_exercises:
  exercise  text
  jaar      int    (ISO year, NOT NULL)
  week      int
  day       int    (day id, 1–4)
  unique constraint on (exercise, jaar, week, day)   (no id column)

day_scores:
  datum            date PRIMARY KEY
  score_training   int  (1–5, NOT NULL, CHECK)
  score_motivatie  int  (1–5, NOT NULL, CHECK)
```

## Star scores (point 10)

A subjective 1–5 score for "hoe ging de training?" and "hoe was je energie voor de training?" (originally "hoe was de motivatie om te trainen?" — question reworded, `score_motivatie` column name unchanged), captured via the same long press that already marks a day complete — the KB block's low tick counts (schema `431ae096`, weeks 31–36) showed that anything adding a new gesture doesn't survive daily use, so this hooks onto the existing one instead.

**Each star row shows a fixed description for whichever value is currently selected** (`TRAINING_SCORE_DESCRIPTIONS`/`ENERGY_SCORE_DESCRIPTIONS` in `src/scoreDescriptions.js`, shared by both looks and the summary, keyed 1–5; the two questions are `TRAINING_SCORE_QUESTION`/`ENERGY_SCORE_QUESTION` next to `StarPicker`) — added so the scale means the same thing every time it's used, not just whatever a given mood reads into a bare star count. `StarPicker` renders `descriptions[value]` under the row (blank when `value` is 0, i.e. nothing chosen yet), replacing on every tap and pre-filled correctly on reopen since both cases already flow through the same `value` state `ScorePromptModal` already had. A `minHeight` on that line reserves space for the longest entries' two-line wrap so the star row itself never shifts. `ScoreSummary`'s read-only tag next to `StarRow` was renamed from "Motivatie" to "Energie" to match; `score?.motivatie` is still the field read, only the on-screen tag changed.

**Keyed on the actual calendar date, not `week`/`dag_nummer`.** `dateForDay(week, dagVolgorde)` (module scope, next to `dKey`/`eKey`) — given a week object (`jaar` + `week`) and an ISO weekday (1=Mon..7=Sun, same numbering as `schema_days.dag_volgorde`), it returns that day's real calendar date via the helper's `isoWeekDate`. The year comes from the week, never from today's date (it used the current calendar year, so on 1–3 Jan 2027 week 53 would have landed in Jan 2028). This is override-agnostic: a `week_overrides` row changes what's scheduled on a date, never which date a weekday position maps to, so a score row never goes stale when an override is added later. 2026-W53 runs 2026-12-28 .. 2027-01-03.

**Trigger and gating differ by day type:**
- Training: the tile long press toggles `completedDays` exactly as before; the score prompt (`ScorePromptModal`) opens *only* when that toggle results in completed = true, never when it un-completes. Correcting a bad score therefore takes two long presses — un-complete, then complete again, which re-opens the prompt pre-filled with the previous answer.
- Power Hour / Boksen / Zwemmen: no completion state to gate on, so the tile long press always opens the prompt. The info card (`PowerHourCard`/`BoksenCard`/`ZwemmenCard`) also renders a `ScoreSummary` (two `StarRow` displays, empty until scored, plus a button) — tapping the button always opens the prompt too. These are the only two entry points for these types (plus the summary tab, which opens the read-only summary), and the score row's presence *is* their completion (see "Day completion" above).

**One row per date, re-entering overwrites** — `saveScore` mirrors `saveSwap`: optimistic state update, then `supabase.from("day_scores").upsert({...}, { onConflict: "datum" })`, un-awaited, `console.error` on failure. No transaction/RPC ties the `completedDays` write and the score write together — every write in this file is independent and fire-and-forget, and coupling them would be new infrastructure this app has never needed elsewhere.

**Dismissing the prompt without answering writes nothing** — `score_training`/`score_motivatie` are `NOT NULL`, so a partial answer can't be persisted even by accident; the submit button stays disabled until both stars are chosen. `ScorePromptModal` is a new centred-overlay component (not a `BottomSheet` adaptation — that slides up from the bottom, the wrong pattern for a form). It adds three things `BottomSheet` has none of: scroll-lock (`document.body.style.overflow`), Escape-to-close, and Android back-gesture handling via a `history.pushState`/`popstate` pair (no `@capacitor/app` dependency needed — pushing a dummy entry makes the WebView's own `canGoBack()` true, so a back press fires `popstate` instead of falling through to the app's default exit/minimize, which is what happens today if the back button is pressed while `BottomSheet` is open — a separate, pre-existing gap, not fixed here). No focus trap — this app is touch-primary and no component anywhere manages focus.

`dayScores` (state, `{ [datum]: { training, motivatie } }`) is fetched in `fetchUserData()` alongside `weights`/`completedDays`/`completedExercises`/`swaps` — user-entered interaction data, never part of the schema cache (`cached_schema_v7`), no cache-key bump needed.

## KB HIIT intervals

When KB exercises have `hiit_work` / `hiit_rest` values in the `exercises` table, the kettlebell section switches to HIIT interval mode for that week. The KB section renders:

1. A **HIIT banner** above the exercise list — orange border card showing ⚡ "HIIT Intervallen" with the werk/rust seconds side-by-side.
2. Each KB `ExRow` receives `hiitInterval={{ work, rest }}` and renders a **split badge** (orange `Xs` left pill + gray `Ys` right pill) instead of the normal sets pill.

The `hiitInterval` is read from `day.kettlebell[0]?.hiitInterval` — set in `buildWeeks` by `toEx()` when `e.hiit_work != null`. **There is no hardcoded JS constant**; all HIIT work/rest values come from the `exercises` table in Supabase. When `hiit_work` is `null` on an exercise row, `hiitInterval` is `null` and the normal sets pill is shown instead.

**Schema 1 HIIT schedule** (relative weeks 4–8 = calWeeks 26–30):
30s/20s → 35s/20s → 40s/20s → 45s/20s → 45s/20s

**Schema 2 HIIT schedule** (all 6 weeks = calWeeks 31–36):
30s/20s → 35s/20s → 40s/15s → 45s/15s → 50s/15s → 50s/10s

## KB exercise swapping

Each kettlebell exercise row is wrapped in `<SwipeableRow>`. It handles swipes in both directions (≥60px horizontal, <30px vertical drift):

**Swipe right** — opens `<BottomSheet>` with all KB exercises except the currently displayed one. Selecting an exercise:
1. Calls `saveSwap(original, newExercise, weekNum, dayId)` — upserts to the `exercise_swaps` table.
2. Updates `swaps` state map so the row immediately renders the new exercise name.
3. Closes the bottom sheet (`swapModal = null`).

**Swipe left** — only available on rows that are already swapped (GEWIJZIGD). Shows a red "↩ Terug" hint behind the row as you drag. On release at ≥60px, calls `revertSwap(original, weekNum, dayId)` which removes the key from `swaps` state and deletes the row from `exercise_swaps` in Supabase.

`SwipeableRow` accepts `onSwipeRight` and `onSwipeLeft` props. `onSwipeLeft` is only passed when `swappedName` is set; unswapped rows ignore leftward drags. The row wraps its children in a `position: relative` container so the "↩ Terug" hint can be absolutely positioned on the right edge.

Swapped rows show a purple **GEWIJZIGD** badge and the original name below with an `↩` prefix. The display name is resolved as `swaps[sKey(ex.name, weekNum, dayId)] ?? ex.name`.

The Supabase table schema:
```
exercise_swaps:
  original_exercise  text
  new_exercise       text
  jaar               int    (ISO year, NOT NULL)
  week               int
  day                int    (day id, 1–4)
  unique constraint on (original_exercise, jaar, week, day)   (no id column)
  saveSwap upserts with onConflict "original_exercise,jaar,week,day"
```

All swaps are fetched on mount alongside the other Supabase data.

## Supabase weight tracking

On load, all rows are fetched from the `weights` table (paginated, see "ISO week + year") and stored in a `weights` map keyed by `"exerciseName__yw"`. Clicking any exercise row expands a small panel with two number inputs for **M** and **Z** (one per person; no visible label, Z hidden). On input change, a debounced write fires: non-empty upserts the row, empty **deletes** it (see "Reps logging" below — clearing was a silent client-side-only no-op until 2026-09-16). When the user opens a different exercise, the current exercise's pending change — if any — is flushed to Supabase before switching (`flushSave`). The same flush runs when switching week or day tabs. `flushSave` only acts on a field whose debounce timer is still pending (i.e. actually edited since the last save); merely viewing an already-saved or never-logged exercise and closing it does nothing.

**Z field visibility** — The Z input field and the Z portion of the "Vorige week" reference line are hidden with `display: none` (not deleted). The data is still saved/loaded from Supabase. Hidden via: `display: person === "Z" ? "none" : "flex"` on input containers, and `<span style={{ display: "none" }}>` wrapping the `/ Z: ...` text in both the barbell section and `ExRow`.

The `weights` Supabase table schema:
```
exercise  text
jaar      smallint   (ISO year, NOT NULL; see "ISO week + year")
week      int        (ISO calendar week of jaar, e.g. 23–53)
person    text       ('M' or 'Z')
weight    numeric
reps      integer    (nullable — logged rep count, see "Reps logging" below)
deload    boolean    NOT NULL DEFAULT false — set on save, see "Deload weeks" below
unique constraint on (exercise, jaar, week, person) — saveMeasurement upserts with onConflict "exercise,jaar,week,person"
```

### Deload weeks

A deload week (`schema_weeks.phase === "Deload"`, e.g. block 44–53 weeks 44 and 53) is logged like any other week, but its rows are **never** used as a reference afterwards. Otherwise the light deload weight would become next week's "Laatste keer" target exactly when building back up. Added 2026-10-19 (backlog item 3; migration `supabase/migrations/20261019_weights_deload.sql`). Week 37, the only earlier deload week, has no weight rows, so nothing was backfilled.

- **Stored, set automatically.** `saveMeasurement` sends `deload: isDeloadWeek(yw, schema.weeks)` with every upsert; there is no manual toggle. `isDeloadWeek` is the one place that decides, and it uses an exact phase match. It never matches on `weight_hint` text ("deload · 80%" is display-only). The delete path (empty weight → DELETE) is unchanged.
- **One reader-side check.** `isReferenceWeight(entry)` (`entry?.deload !== true`, so a missing field counts as usable) is used by every reference reader: `findPrevWeight` (walks past deload weeks to the last real one, both in the week after and during the deload week itself), `buildPersonalRecords`, `measuredWeeksM` (summary PR kg / PR 1RM / sparkline), and the Progressie `chartData` filter.
- **Day summary on a deload day:** `summarizeExercise` gives the delta chip "deload", no PR badges and no e1RM delta. The row's own kg × reps, its 1RM ≈ value and "Vorige keer" (the last real row) still show. On a deload day the sparkline therefore ends at the last real week, not today.
- **Deliberately not filtered:** `dayHasSummary` and the summary's "logged this week" filter (a deload day must still open its summary, with the chip), plus the current-week reads (inputs, `effectiveReps`, `flushSave`, `handleRepsChange`, `PrText`'s current-weight highlight).
- **Local state carries the flag.** `fetchUserData` maps `row.deload` onto the entry (`||=`, since M/Z share the week), and `handleWeightChange` sets the same `isDeloadWeek` value it sends. Without that, `findPrevWeight` would show a just-logged deload weight as "Laatste keer" until a restart — the same in-session-only class of bug as the 2026-09-16 reps mirror.
- Only the workout app reads `weights`; no Edge Function (`supabase/functions/`, incl. `_shared/`) does.

### Reps logging

Alongside weight, one rep count per exercise per week per person is logged on `weights.reps` (nullable, no CHECK — matches `weight`'s own lack of validation). It rides the exact same write path as weight: `saveMeasurement(exercise, weekNum, person, weightValue, repsValue)` (renamed from `saveWeight`) upserts both columns in one call when `weightValue` is non-empty, and **deletes the row outright** when it's empty (fixed 2026-09-16 — clearing used to silently no-op, only ever clearing local state, never the database; a reload would bring the old weight back). Reps alone never triggers a write or delete — a bodyweight/core exercise, which has no weight field to gate on at all, simply has `reps = NULL` forever, the normal case, not an edge case.

`handleWeightChange` and `flushSave` both mirror into local `weights` state exactly what they send to `saveMeasurement` — for a delete, that means resetting `reps<person>` to `""` too (not falling back to the prescribed number, since the whole row is gone). This was itself a bug (2026-09-16): the reps value sent to the database wasn't always mirrored into local state, so `findPrevWeight` — which reads that state, not the database — could show a stale "no reps" suffix in the same session even though the database was correct; a reload always looked fine, which is why it needed a no-reload verification to catch. `flushSave` additionally only acts on a person whose debounce timer is still pending (not yet fired) — without that gate, closing a panel that was merely viewed, never edited, would re-send an unchanged value or (once empty meant delete) fire a needless delete against a row that never existed.

**Prefill.** `exercises.reps` (a `text` column, previously always `NULL`) was backfilled once via a regex over `exercises.sets` (`^\d+x(\d+)(/\w+)?$`, matching `"3x8"` and `"3x12/been"` alike — the per-limb number is used as-is, since it already means "reps per side"). This covers ~74% of rows; HIIT (`"30s/20s"`), time-hold (`"2x20sec/zij"`), and distance (`"3x20m"`) rows are left `NULL` — genuinely not a rep count. Starting with week 41, `exercises.reps` can also hold a range ("10-12") in parallel with `sets` becoming e.g. "3x10-12" (display-only, unaffected) — convention: the upper bound is the per-session target, the lower bound a floor before increasing weight; the stepper never clamps to either, it's guidance only. `parsePrescribedReps(raw)` (module scope, next to `wKey`) is the single place that parses the raw column: a plain number string parses as before, a range parses to its upper bound, anything absent or unparseable is `null` — never `NaN` (an inline `Number("10-12")` would have produced a literal "NaN" in the stepper with both ± buttons permanently stuck reproducing it, no text input to correct it — this is why it's a real function with a guard, not the bare `Number(e.reps)` it replaced). `buildWeeks`'s `toEx()` carries the result through as `ex.reps` (`Number` or `null`). `prescribedReps`, a plain `{ [wKey]: reps }` lookup built once per render in `FitnessSchema` (after the `schemaLoading` guard — not memoized, same as `CORE_EXERCISES` above it), is consulted by `effectiveReps(exercise, weekNum, person)`: it returns the actually-logged value if one exists, otherwise the prescribed number, otherwise `""`. Everything downstream of `toEx()` (`prescribedReps`, `effectiveReps`, and all three stepper render sites) only ever sees the already-resolved plain integer, regardless of whether it came from a single number or a range — none of them needed to change for range support.

**The prefill is what gets saved, not just displayed.** If the reps stepper is never touched, `effectiveReps`'s fallback value is what `handleWeightChange` bundles into the save the moment a weight is entered — by design, so hitting the prescribed number takes no extra action. Consequence, accepted deliberately: a `weights.reps` value can't be told apart from "the user explicitly confirmed this" versus "this was the prescribed default and nobody touched the stepper." Once ± is tapped once, `weights[wKey].reps<person>` becomes a real value and the fallback stops applying for that row, same "touched vs untouched" signal weight itself already uses.

**The stepper is display-only, never an input** — a `<span>`, not a focusable/tappable element, flanked by ± buttons (floor 1, soft cap 50, empty state renders `–`) — so a mistap can never summon a keyboard. `handleRepsChange(exercise, weekNum, person, value)` updates local state immediately and — only if a weight already exists for that row — schedules the same 500ms-debounced save as `handleWeightChange`, sharing its timer key so whichever of the two fires last wins (always the freshest values of both).

Not in the schema cache (`cached_schema_v7`) and no cache-key bump for either half: logged reps is fetched in `fetchUserData()` alongside `weights` itself (same precedent as `completed_days`/`day_scores`); prescribed reps flows through the schema payload, but a stale cache simply lacking the new `ex.reps` field degrades to "no prefill" — already the correct fallback for HIIT/time/distance rows — not wrong data, so not worth forcing a full cache invalidation over.

Known gap, not fixed: since saving is gated on weight, core and other bodyweight exercises (which have no weight field to begin with — see `ExRow`'s core call site, which passes no weight/expand props at all) have no way to log reps either. For those, rep count is the only progression signal there is; this is unaddressed for now.

The `rest_day_goals` table schema:
```
rest_day_goals:
  id            uuid (PK)
  schema_id     uuid (FK → schemas.id)
  week_nummer   int        (0 = catch-all for every week; specific calWeek = override for that week only — a calendar week of the schema's jaar, verified 2026-10-20: values 0/30/31 only)
  dag_van_week  text       ('stretchen' | 'vrije_dag')
  type          text       (icon key: 'trap'|'sta_op'|'avond'|'vacuum' for stretchen; 'gezin'|'optioneel' for vrije_dag)
  beschrijving  text
  duur_minuten  int        (nullable)
```

The `week_overrides` table schema:
```
id                  uuid (PK)
schema_id           uuid (FK → schemas.id)
week_nummer         int        (absolute calendar week of the schema's jaar, e.g. 30 — verified 2026-10-20: all 70 rows fall inside their schema's start_week..eind_week)
dag_nummer          int        (dag_volgorde of the day to override: 1=Ma … 7=Zo)
dag_van_week        text       ('rust' | 'training' | 'power_hour' | 'boksen' | 'zwemmen') — no CHECK constraint on this column
emoji               text       (nullable — tile emoji; defaults: 🏖️ for rust, 🕐 for power_hour, 🥊 for boksen, 🏊 for zwemmen)
naam                text       (nullable — tile label; defaults: 'Vrije dag' for rust, 'Power Hour' for power_hour, 'Boksen' for boksen, 'Zwemmen' for zwemmen)
no unique constraint in the database (checked 2026-10-20: only the PK and a plain (schema_id, week_nummer) index) — "one row per (schema, week, weekday)" holds by convention
```

Neither `week_overrides` nor `rest_day_goals` has a `jaar` column: both are scoped by `schema_id`, and a schema lies within one ISO year (`schemas.jaar`).

An override can replace any day — a rest day, Power Hour, or a strength training day — with no restriction in code on which base type it targets; a historical row confirms this in practice (a week-31–36 Power Hour override actually replaces a training day, not a rest day). This is also how Boksen ever appears at all, since it has no `schema_days` row of its own.

Overrides are fetched in `fetchSchemaData()` alongside schemas/schema_days/exercises and passed to `buildWeeks()`. Inside `buildWeeks`, an `overrideMap` keyed by `"calWeek__dagVolgorde"` is built per schema. When a day matches an override: `type` becomes `dag_van_week`; `emoji`/`naam` use the override values (or type-based fallbacks — see `specialActivityDefaults()` for `power_hour`/`boksen`/`zwemmen`, "Vrije dag"/🏖️ for anything else non-training); `dag_nummer` and `kleur` are set to `null`. `kleur` being null doesn't mean the tile renders gray, though: `WeekDayTile` falls back to a hardcoded `#f97316` for any special-activity day (via `isSpecialActivityType`) before falling back further to gray — so all three render with the orange accent, not neutral gray. The override is baked into `localStorage["cached_schema_v7"]` so it works offline. Pull-to-refresh re-fetches and reapplies overrides.

`power_hour`, `boksen` and `zwemmen` are the "special activity" types: one module-scope set, `SPECIAL_ACTIVITY_TYPES`, read through `isSpecialActivityType(type)` (added with zwemmen, 2026-12-08; it replaced the same boolean expression declared independently in `buildWeeks` and `WeekDayTile` and repeated at the tile/card/summary sites). It decides: `buildWeeks`'s naam/emoji fallback (`specialActivityDefaults()`), the tile's orange accent and long-press behaviour, the ✓ (`day_scores`), the score prompt, the card gate and `dayHasSummary`. A fourth type touches the set, `specialActivityDefaults()`, a card branch in the gate, and (new look) a `DayTileIcon` case. **Add a new type's first `week_overrides` row only after the code that knows it is live:** an override cached by older code is stored in `cached_schema_v7` as "Vrije dag"/🏖️ with an empty content area until the next successful fetch (that is also why adding zwemmen needed no cache-key bump: no cached blob could contain it).

## Swim log (`cardio_log`, type `'zwemmen'`)

Added 2026-12-08 (migration `cardio_log_zwemmen_app`, run from the claude.ai chat). The swim card logs one row per date in `cardio_log`, which otherwise holds treadmill rows the app never reads.

```
cardio_log:
  id               bigint PK
  datum            date NOT NULL           (the date of the selected day: dateForDay, same as day_scores)
  tijdstip         time                    (not written by the app)
  type             text NOT NULL DEFAULT 'loopband'   (the app writes only 'zwemmen')
  duur_min         numeric(5,1) NOT NULL, CHECK (duur_min > 0)
  snelheid_kmh, incline_pct  numeric       (not written by the app)
  afstand_km       numeric(6,3)            (metres / 1000; widened from (4,2) so 525 m stays exact)
  stappen_geschat  integer GENERATED       (non-null only for loopband)
  notitie          text, created_at timestamptz
  unique index cardio_log_zwemmen_datum_uniq ON (datum) WHERE type = 'zwemmen'
  RLS: one policy "App zwemmen" FOR ALL TO public USING/WITH CHECK (type = 'zwemmen')
```

- **The app can only see and write swim rows** (the policy). `fetchUserData` reads `id, datum, duur_min, afstand_km` with `type=eq.zwemmen` into `swimLogs` (`{ [datum]: row }`, user data, not in the schema cache). No Edge Function reads `cardio_log`: duration and distance never reach the coach.
- **Saving, same shape as the weight panel:** typing sets `swimDrafts[datum]` (the strings shown) and (re)starts a 500 ms timer in `saveTimers` (`swim__<datum>`); `closeAndSave` (day tab, week tab, year switch, KB swipe) runs `flushSwim`, which writes only for a still-pending timer and then drops all drafts. No pending timer = no write, so opening and leaving the card never writes. `writeSwim` also skips a write whose parsed values equal the stored row.
- **What a draft means** (`swimAction`): minutes > 0 → save; both empty (or 0) → **DELETE** the row; metres without minutes → nothing (duur_min is NOT NULL), hint "Vul ook de minuten in om op te slaan", dropped on leave; non-numeric text → nothing, hint. Minutes accept a comma or a dot (`"22,5"` → 22.5; the Android decimal keyboard shows a comma, so the inputs are `type="text"` with `inputMode`), rounded to 0.1; metres are whole numbers.
- **One row per date is the select-then-update pattern, not an upsert:** PostgREST can't send the `WHERE type = 'zwemmen'` that `ON CONFLICT` needs for a partial unique index (an `onConflict: "datum"` upsert would fail with 42P10). With a known row: `update … eq(id) eq(type,'zwemmen')`; without: `insert`, and on 23505 (another device was first) re-read that date and update. Writes per date run in sequence (`swimQueue`), so a second edit waits for the insert's id. Every write uses `.select()` and puts the **returned** row into `swimLogs` (`swimLogsRef` mirrors it synchronously for queued writes), so the card is right without a restart; an update/delete that returns 0 rows is logged (`[swim update] no row updated`), e.g. when the policy is missing.
- **Summary:** `dayHasSummary` opens the tab on a swim day with a score **or** a swim row; the sheet shows header, scores and one line `formatSwimLine` ("25 min · 500 m", "22,5 min" without a distance).
- **Archive:** inputs disabled, every swim write returns early on `readOnly`.

Important: Supabase `PostgrestBuilder` is a lazy promise — the HTTP request only fires when `.then()` is called or the result is awaited. Always chain `.then()` on upsert/insert calls, otherwise the request is silently dropped.

## ISO week + year (`jaar`)

Added 2026-10-20 (migrations `supabase/migrations/20261020_iso_jaar_a.sql` and `_b.sql`). Every week number in this app is an **ISO-8601 week of an ISO year**: "week 3" means week 3 of the current ISO year, and around New Year the two differ from the calendar year (1–3 Jan 2027 is **2026-W53**).

- **The helper:** `src/isoWeek.js` (`isoWeekFromYmd`, `amsterdamYmd`, `currentIsoWeek`, `isoWeekDate`, `isoWeekSerial`). It has a twin in `supabase/functions/_shared/isoWeek.ts` (same functions plus `isoWeekOf(d)` for the Edge Functions' wall-clock Dates). There are two copies because the bundle-verify script rejects imports from outside `_shared/` and the Vercel project's root is this folder. `npm run test:isoweek` (`scripts/test-iso-week.mjs`) runs **both** copies against date-fns for every day 2020–2035 at 00:00/00:01/12:00/23:59 Amsterdam. Run it under `TZ=UTC`, `TZ=Europe/Amsterdam` and `TZ=America/Los_Angeles`; every run must report 0 mismatches. A change to one copy is a change to both.
  - **Whole days in Europe/Amsterdam:** the date goes in as (y, m, d), never as a moment with a time of day.
  - The old formula (`Math.ceil(days / 7)` on `new Date()`) existed three times (`currentWeekIndex` here, `currentCalWeek` in `_shared/today.ts`, a dead copy in voeding-app). It returned one week too many whenever the time of day was after 00:00:00 in years where Jan 1 is a Friday: 4 Jan 2027 → 2, and 1–2 Jan 2028 → 53. The test reproduces this as a negative control.
- **Schema:** `jaar` (ISO year, NOT NULL, no DEFAULT in the end state) on `weights`, `completed_exercises`, `completed_days`, `exercise_swaps` and `schemas`. The four unique constraints include `jaar` (see the per-table schemas above), and every upsert's `onConflict` names those columns exactly; PostgREST rejects a target that doesn't match a unique constraint. `schemas` has `CHECK (start_week >= 1 AND start_week <= eind_week AND eind_week <= 53)`: a schema always lies within one ISO year. All rows from before the change are `jaar = 2026`. `exercises.week_nummer` / `schema_weeks.week_nummer` stay relative weeks; `week_overrides` / `rest_day_goals` get their year through `schema_id`. **A new schema must be inserted with its `jaar`.**
- **In memory:** every week key is `yw = jaar * 100 + week`. Sorting `yw` numerically is sorting by (jaar, week). `buildWeeks` gives every week `jaar` and `yw` and returns all weeks of all years sorted by `yw`; `selectedWeek` is an index into that full list.
- **Year-scoped (only the viewed year):** the week selector (only `w.jaar === viewYear`), schemas, and completion, swaps, overrides and rest-day goals — all naturally scoped by `yw` or `schemaId`.
- **History crosses years**, always in (jaar, week) order, never by week alone: `findPrevWeight` ("Laatste keer" in 2027-W1 shows the last real week of 2026, labelled "Week 52 (2026)" when the year differs), `buildPersonalRecords`, `measuredWeeksM`, `summarizeExercise` (PR "earlier" = lower `yw`, sparkline), and the Progressie chart (all years; x labels `W52 '26` / `W1 '27` once the logged weeks span more than one year). `isReferenceWeight` (deload filter) is unchanged.
- **Archive:** `viewYear` (state, **never persisted**) starts at today's ISO year via `initialView`. Any other year is the read-only archive (`readOnly`):
  - The header turns grey (`#64748b`), the eyebrow reads "ARCHIEF 2026 · WEEK 44 – 53", and a "Naar 2027 →" pill returns in one tap. When the current year has no schema at all, the app opens the latest year as archive and shows "Nog geen schema voor 2027" instead of the pill.
  - In archive: no weight/reps input (inputs disabled, steppers hidden), no ticking (exercise or day long-press), no swaps, no score modal. Every write function also returns early on `readOnly`.
  - The day summary sheet and the chart work as normal.
- **Pagination:** `fetchAllRows(table, orderColumns)` (1000 per page) for `exercises` (`volgorde, id`), `weights` (`jaar, week, id`) and `completed_exercises` (`jaar, week, day, exercise` — no id column, so the whole unique key is the tail). `completed_days`, `exercise_swaps` and `day_scores` are still single requests (far from 1000).
- **Layout rule:** `usesSupersetLayout(w)` = everything except 2026 weeks < 31.
- **Order of operations for the migration** (the live app keeps writing throughout):
  1. Apply A: additive. `jaar` with a temporary `DEFAULT 2026`; the new unique constraints next to the old ones. The old app keeps working.
  2. Deploy this app (merge → Vercel).
  3. Deploy the Edge Functions (`_shared/today.ts` changed, so all three; see the edge-function-deploy skill).
  4. Confirm in the Supabase API logs that the phone sends `on_conflict=exercise,jaar,week,person`.
  5. Apply B: drop the old constraints and the DEFAULTs, **before Mon 4 Jan 2027**. After B, old code fails loudly (42P10 / NOT NULL) instead of mislabelling a row.

  New code against the pre-A schema fails on its first read (`order=jaar`), which is why A comes first.

## Offline support & pull-to-refresh

**Schema caching** — on successful Supabase fetch, the full schema is stored in `localStorage["cached_schema_v7"]` as JSON. On load, the app serves cached data immediately (cache-first), then fetches fresh data in the background and updates the cache. If Supabase is unreachable and a cache exists, a gray "offline" banner appears below the header (`schemaOffline` state). Cache key is `cached_schema_v7` (versioned to avoid stale structure issues).

**Service worker** — `vite-plugin-pwa` generates a Workbox service worker that precaches all build assets (JS/CSS/HTML). This lets the Capacitor WebView load the app shell offline after the first online visit, before localStorage can even be read. Configured in `vite.config.js` with `registerType: 'autoUpdate'`.

**Pull-to-refresh** — touch events on the root div: `handlePullStart` / `handlePullMove` / `handlePullEnd`. A raw pull distance (`rawPullDist`) is tracked starting from `touchstart`. The visible pull distance (`pullY`) uses damped mapping. A progress ring SVG indicator appears after 150px raw pull and fills as you pull toward the 260px trigger threshold. On release at ≥260px (or immediately when `refreshing` is true), it triggers `refreshAll()` — re-fetches schema + user data from Supabase and updates the cache. The root div has `overscrollBehaviorY: "contain"` to prevent the browser's native overscroll. The indicator shows an orange arc (`strokeDasharray`) that rotates when refreshing (`@keyframes ptr-spin` injected via `<style>` tag).

## Rest timer

Each section header has a timer button showing the rest duration (e.g. "⏱ 2min"). Clicking it starts a countdown in a fixed bottom bar; clicking it again closes the timer. Only one timer is active at a time.

Timer durations per section:
- Barbell: 120s (2min)
- Spiergroep: 90sec
- Kettlebell: 60s (1min)
- Core: 45sec

With the redesign flag on, `SnelTimerBar` renders instead (same handlers and lock; see "Redesign Snel" → Done in PR 3). The old bottom bar shows a circular SVG progress ring (75px container, r=31), countdown text inside the ring (19px, 31px when done), section label with "rust" suffix centered below, and II/▶, ↺, ✕ controls (20px icons, 38×38px fixed size, `appearance: none` to prevent Android emoji rendering). On completion: background turns green (`#16a34a`), ring shows 🔔, "Rust voorbij, ga! 💪" appears below the label. Bell, vibration, and screen wake on completion are all handled natively by `TimerPlugin` — not from JS.

**Lock overlay** — when a timer starts or resets (↺), a `timerLocked` state covers the controls with an absolute-positioned overlay matching the bar's background color. The overlay shows the live progress ring and countdown so the user can still see the time, plus a 🔓 button on the right to dismiss it. A separate transparent full-screen overlay (`position: fixed, inset: 0, zIndex: 49`) also blocks all taps on the rest of the page while locked. The timer bar sits at `zIndex: 50`. Tapping 🔓 dismisses both overlays.

The `useTimer(initialSeconds, { onComplete, onStop })` hook lives outside the component. It drives state from native Android events rather than `setInterval`. On mount it registers three `NativeTimer` listeners: `timerTick` (updates `timeLeft`), `timerComplete` (sets `running = false`, `timeLeft = 0`, fires `onComplete`), and `timerStopped` (sets `running = false`, `timeLeft = 0`, fires `onStop`). Methods: `start(seconds, title)` — sets state and calls `NativeTimer.start`; `pause()` — calls `NativeTimer.pause`; `reset(seconds)` — calls `NativeTimer.stop`; `restart(seconds, title)` — calls `NativeTimer.restart`. Both `start` and `restart` accept an optional `title` string forwarded to the native plugin for use in the running notification. `onComplete` fires when the countdown reaches zero. `onStop` fires when the timer is stopped from the lock-screen notification (✕ button) or from JS. The root div gets `paddingBottom: 100` when a timer is active so content isn't hidden behind the bar.

`onTimerComplete` (component-level) is a no-op `() => {}`. Bell playback, vibration, screen wake, and the completion notification are all handled natively by `TimerService` — not from JS. `onTimerStop` (component-level) clears `activeTimer`, `activeSection`, `timerLocked`.

Wake Lock: the Web API `navigator.wakeLock` is not used. Screen keep-awake while the timer runs is handled by the Android foreground service keeping the process alive; screen wake on completion is handled natively by `TimerService.wakeScreen()`.

Helper functions: `playBoxingBell()` (Web Audio API — defined but not called on timer completion; native handles it), `triggerVibration()` (calls `Haptics.vibrate({ duration: 1600 })` — defined but not called on completion; native handles it), `triggerImpact()` (long press — calls `Haptics.impact({ style: ImpactStyle.Medium })`), `formatTime(seconds)` → `"M:SS"`, `formatTimerLabel(seconds)` → `"Xmin"` or `"Xsec"`. Haptics helpers use `.catch(() => {})` so they fail silently in web browsers where Capacitor Haptics is unavailable.

## Progressive overload pattern (schema 1, weeks 1–3)

**Applies to schema 1 only (calWeeks 23–25).** Schema 2 uses supersets throughout; see the `usesSupersetLayout(week)` render branch.

Within schema 1's first three relative weeks, the same exercises repeat with increasing volume (e.g. 3x → 4x → 5x sets) and the barbell notes say `"Focusgewicht"` → `"+5kg"` → `"+5kg piek"`. The `note` field on `spiergroep` exercises is `""` in week 1 and `"+gewicht"` in weeks 2–3.

## Android / Capacitor

The app is wrapped in Capacitor 8 and can be built as an Android APK. The web assets are loaded into an Android WebView via the Capacitor bridge. `capacitor.config.ts` and `android/` both live at the repo root (see root `CLAUDE.md`), not inside `workout-app/`.

### Timer architecture (native)

The timer is fully native — no capawesome plugin, no `@capacitor/local-notifications`. Three Java classes own the implementation:

**`TimerService extends Service`** — owns everything:
- `startForeground(RUNNING_NOTIF_ID, ...)` with a persistent notification on channel `timer-running-v1`
- The notification uses `Notification.MediaStyle().setShowActionsInCompactView(0, 1)` so the **↺ Opnieuw** and **✕ Stop** action buttons are visible in the collapsed notification on the lock screen without needing to expand it. Uses framework `Notification.Builder` (not `NotificationCompat`) to access `Notification.MediaStyle`. `VISIBILITY_PUBLIC` ensures the full content is shown on the lock screen.
- The completion notification also uses `Notification.MediaStyle().setShowActionsInCompactView(0)` so **↺ Opnieuw** is visible collapsed.
- `Handler.postDelayed` countdown on the main looper (immune to WebView JS throttling)
- `setOnlyAlertOnce(true)` — no re-alert sound/vibration on each second update
- `setOngoing(true)` — user cannot swipe-dismiss the running notification
- `TimerCallback` interface: `onTick(int)`, `onComplete()`, `onStop()` — called by the service to push events to `TimerPlugin`
- Static action constants: `ACTION_RESTART = "com.workout.plan.TIMER_RESTART"`, `ACTION_STOP = "com.workout.plan.TIMER_STOP"`
- On `ACTION_RESTART` via `onStartCommand`: calls `restart(totalSeconds, sectionTitle)` — resets to the original duration
- On `ACTION_STOP` via `onStartCommand`: calls `stopTimer()` then `callback.onStop()`
- `stopTimer()` calls `stopForeground(true)` — removes the running notification
- On completion: calls `stopForeground(true)`, then `postCompletionNotification()`, `wakeScreen()`, `playBell()`, `vibrate()`, `callback.onComplete()`

**`TimerActionReceiver extends BroadcastReceiver`** — forwards lock-screen button taps to the service:
```java
Intent serviceIntent = new Intent(context, TimerService.class);
serviceIntent.setAction(intent.getAction());
context.startService(serviceIntent);
```

**`TimerPlugin extends Plugin implements TimerService.TimerCallback`** — thin Capacitor wrapper:
- Binds to `TimerService` via `ServiceConnection` + `Context.BIND_AUTO_CREATE`
- `load()` starts the service (`startService`) and binds to it
- `handleOnDestroy()` unbinds
- `onTick` / `onComplete` / `onStop` forward events via `notifyListeners()`
- `start()` requests `POST_NOTIFICATIONS` permission on API 33+ before delegating to the service
- All other `@PluginMethod` implementations just delegate to `timerService`

### Notification channels

Two channels are created by `TimerService.onCreate()` (channels are immutable after first creation — use a new ID if sound/importance must change):

| Channel ID | Name | Importance | Sound | Used for |
|---|---|---|---|---|
| `timer-running-v1` | Timer (loopt) | DEFAULT | none | Persistent FGS notification with ↺/✕ buttons |
| `timer-complete-v3` | Timer klaar | DEFAULT | none | Completion notification (tap opens app) |

### On completion (`timeLeftSeconds <= 0`) in `TimerService`:
1. `stopForeground(true)` — removes the running notification
2. `postCompletionNotification()` — posts on `timer-complete-v3`; tapping opens the app
3. `wakeScreen()` — acquires `SCREEN_BRIGHT_WAKE_LOCK | ACQUIRE_CAUSES_WAKEUP` for 5 seconds
4. `playBell()` — plays `res/raw/boxing_bell.mp3` via `MediaPlayer` with `AudioAttributes.USAGE_MEDIA`. Requests `AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE` so Spotify pauses. Uses `AudioManager.AUDIO_SESSION_ID_GENERATE` (constant `0`) — **not** `AudioManager.generateAudioSessionId()` which is a non-static method. `USAGE_MEDIA` (not `USAGE_ALARM`) is intentional: `USAGE_ALARM` routes to all outputs simultaneously (speakers + Bluetooth), while `USAGE_MEDIA` respects the active output.
5. `vibrate()` — `VibrationEffect.createOneShot(1600, DEFAULT_AMPLITUDE)` on API 26+
6. `callback.onComplete()` → `TimerPlugin.notifyListeners("timerComplete", ...)` → JS `timerComplete` event

### Native events fired by `TimerPlugin`
- `timerTick` → `{ timeLeft: number }` — every second
- `timerComplete` → `{}` — countdown hit zero
- `timerStopped` → `{}` — stop button tapped (lock screen ✕ or JS `NativeTimer.stop()`)

### BatteryOptimizationPlugin (`BatteryOptimizationPlugin.java`)

Registered as `"BatteryOptimization"`. On first timer start, `checkAndRequest()` is called from JS: if `isIgnoringBatteryOptimizations()` returns false, it opens the system dialog via `ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`. This covers standard Android battery optimization. OEM-level deep-sleep (e.g. Samsung) requires the user to manually set Battery → Unrestricted in device settings.

### AndroidManifest permissions

```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.USE_FULL_SCREEN_INTENT" />
<uses-permission android:name="android.permission.VIBRATE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC" />
<uses-permission android:name="android.permission.WAKE_LOCK" />
<uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
```

`POST_NOTIFICATIONS` is a runtime permission on API 33+; `TimerPlugin.start()` requests it via Capacitor's `requestPermissionForAlias` before starting the timer. `WAKE_LOCK` is required for `TimerService.wakeScreen()`. The `TimerService` and `TimerActionReceiver` are declared in the manifest; the old capawesome `AndroidForegroundService` declaration has been removed.

The `MainActivity` has no `android:showWhenLocked` or `android:turnScreenOn` attributes — these would bypass the lock screen and show the app directly. The wake lock approach is correct: it lights up the screen so the notification is visible on the lock screen.

## Language

UI text and exercise notes are in Dutch.
