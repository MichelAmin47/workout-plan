# Workout app — "Snel" redesign spec

Status: all blocks approved by Michel on 9 November 2026. PR 1 merged 10 November 2026 (PR #23). PR 2 merged 11 November 2026 (PR #24). PR 3 merged 11 November 2026 (PR #25), tested on the phone. PR 4 merged 11 November 2026 (PR #26), tested on the phone. PR 5a in review. This is the single
source of truth for the redesign. The three HTML files in `reference/` are the
approved mockups (made in a design canvas, not runnable React). Copy exact
values from them when this spec is silent; when this spec and a mockup differ,
this spec wins.

**Scope: look only.** Data, queries, logic, gestures and behaviour stay exactly
as they are. If something below seems to require a behaviour change, stop and
ask. Exceptions are listed explicitly (they are all removals).

## Rollout: feature flag

- Per-device flag in `localStorage`, key `ui.redesign`. Since PR 5a the new
  look is the default:

  | Stored value | Look |
  |---|---|
  | `"uit"` | old look (the only value that switches it off) |
  | `"snel"` | new look |
  | absent (fresh browser, never toggled) | new look |
  | any other value | new look (left as it is) |
  | storage unreadable | new look; the toggle lasts the session only |

- Toggle: tap the week title in the header 5 times within 3 seconds. Show a
  short toast ("Nieuwe stijl aan" / "Nieuwe stijl uit"). No other UI for it.
  Both directions are stored explicitly (`"snel"` / `"uit"`), so switching
  off survives a reload and the new default.
- Old and new styles live side by side until the cleanup PR. Prefer a style
  token object per theme over scattered conditionals.

## Design tokens

| Token | Value | Use |
|---|---|---|
| `bg` | `#0E1116` | Page background |
| `card` | `#161B22` | Cards (border `#232A34`, radius 16) |
| `row` | `#1A1F27` | Exercise rows inside cards (radius 12) |
| `line` | `#232A34` / `#2A313C` | Borders, dividers |
| `text` | `#EEF1F5` | Primary text |
| `text2` | `#C2CAD4` | Secondary text |
| `muted` | `#8B95A3` | Labels, meta |
| `dim` | `#5E6876` | Rest-day icons, empty stars |
| `accent` | `#FF6B3D` | Navigation (header, week tabs, day strip), kettlebell block, summary sheet, score popup |
| `mobility` | `#2DD4BF` | Mobility block, always |
| `oneRm` | `#3DDCFF` | 1RM series in charts; deload weeks in the phase bar |
| `gain` | `#C6F432` | Weight increase ("+2 kg") |
| `success` | `#4ADE80` | Saved checkmark in the log panel; new PR text |
| `peak` | bg `#3D1519`, text `#FF7B86` | "+gewicht piek" tag |

**Day colour.** Supersets, losse oefeningen, core, and optional losse
oefeningen use the day colour of the selected training day: `schema_days.kleur`
lightened for the dark background. Mapping (derive from `kleur`; do not
hardcode by name if a lighten function gives the same result within a few
points):

| Spiergroep | `schema_days.kleur` | On dark |
|---|---|---|
| Rug & Biceps | `#7c3aed` | `#A78BFA` |
| Borst & Triceps | `#457b9d` | `#7FB6DA` |
| Schouders | `#b45309` | `#E9A04A` |
| Benen & Billen | `#e63946` | `#F2636E` |

**Fonts** (Google Fonts): Barlow Condensed (600, 700, 700 italic) for headings,
numbers, pills and labels; Barlow (400, 500, 600, 600 italic) for body text.
Everything slants: headings, numbers, exercise names and the skewed number
squares (`skewX(-8deg)`). Set pills are NOT italic.

**Icons:** line icons (stroke SVG) replace every emoji.

## Shared components

- **Exercise row:** min-height 44 px, `box-sizing: border-box`, padding 6 px
  12 px, 6 px between rows, 12 px card padding. Little space above/below the
  name. Name: Barlow 600 italic 16 px.
- **Number square:** 26 × 26, radius 7–8, filled in the block colour, dark
  number (Barlow Condensed 700 italic), skewed.
- **Done:** the square becomes dark (`bg`) with a 1.5 px border and a checkmark
  in the block colour. Name is NOT dimmed. Applies to every block.
- **Set pill:** outlined in the block colour, text in the block colour, Barlow
  Condensed 700 15 px, not italic. Mobility uses "1×60s" (× sign, "s").
- **Tags:** BB = filled `#EEF1F5` with dark text; DB = filled `#3B82F6` with
  white text; Dropset = filled `#C2CAD4` with dark text; "+gewicht piek" =
  `peak`; Optioneel = dashed outline in the block colour.
- **Rest-timer pill (block header, right):** filled `#EEF1F5`, dark text and
  stopwatch icon, Barlow Condensed 700 italic 15 px, radius 8. Not in the
  block colour.
- **Section title:** Barlow Condensed 700 italic 20 px, uppercase, letter
  spacing 0.4 px, nowrap, with a block-colour line icon in front.

## Training day (top to bottom)

1. **Header.** No orange bar: dark background. Top row: "2026 · WEEK 44–53 ⌄"
   (muted, opens the existing year/block sheet) left, phase label right as a
   skewed filled pill (accent; cyan when the current week is a deload). Big
   title "WEEK 3 / 10" (x / y, "/ 10" muted), Barlow Condensed 700 italic
   44 px. Under it the **phase bar**: weeks grouped per phase from
   `schema_weeks.phase`. Every week has the same width, deload weeks
   included: each group's width grows with its week count (no fixed width
   for deload groups). Only the current group shows its phase name above it,
   coloured (a block like 37–43 has a different phase every week, and all
   names don't fit at phone width). Done weeks dimmed accent, current week
   taller with a white outline, future weeks outlined only, deload weeks
   cyan. Replaces the old phase badge.
2. **Week tabs.** Same behaviour as now: all weeks with training data,
   horizontal scroll, current week centred on open. Calendar week labels
   ("Week 46"). Small and calm: Barlow 500 15 px, `muted` on `card`, no
   border, height 36; selected = accent fill, dark bold text.
3. **Day strip.** Seven dark tiles. Today: small accent dot on top, only on
   the tile whose date is today (no dot in other weeks or in the archive). Selected:
   accent border and accent day name. Under the selected tile: the summary
   tab (30 × 18, radius `0 0 9px 9px`, accent fill, dark chevron, 44 × 32 hit
   area) — same visibility rules and behaviour as now. No per-muscle-group
   colours. Since the day-icons PR (December 2026, assets in
   `reference/dagiconen/`, mockup `reference/dagiconen/banner-mockup.png`):
   - **Tile = day abbreviation + icon, no name label.** The full day name
     (`day.naam`) stays the tile's accessible name (`aria-label`). Height
     74 px (was 96).
   - **Icon:** a one-colour silhouette, 30 px, coloured via `currentColor`:
     `muted` normally, `accent` when selected or done. Mapping (one place,
     `src/snel/dayArt.js`): training days by muscle group from
     `schema_days.spiergroep_naam` — Borst & Triceps → borst, Rug & Biceps →
     rug, Schouders → schouders, Benen & Billen → benen; `power_hour` →
     power-hour; `zwemmen` → zwemmen.
   - **Without a silhouette** the tile keeps its line icon: Boksen (lightning
     bolt; no illustration yet), Anti-zit (car) and Vrije dag (beach
     umbrella) in `dim`, and any training day whose name matches none of the
     four muscle groups (dumbbell).
   - **Done:** the icon stays and turns `accent`, with a check badge at the
     tile's top right: 18 px `accent` circle, 2 px ring in `bg`, dark check.
     (Replaces "accent checkmark instead of the icon".)
4. **Day title:** none in the content; the day banner (below) names the day.
5. **Mobility.** Teal everywhere (icon, squares, pills, done). Timer pill kept.
6. **Supersets.** Label "SUPERSET 1" as plain italic text in the day colour (no
   pill, no line). Each superset in a dark inner frame (`row` bg, `#2A313C`
   border). "GEEN RUST →" connector between partners with a short day-colour
   bar.
7. **Losse oefeningen.** Day colour. Optional exercise: dashed frame, dashed
   number square and dashed pill, all in the day colour; tags "OPTIONEEL" then
   "+gewicht piek" under the name.
8. **Kettlebell.** Always accent orange. HIIT info on one compact line inside
   an accent-outlined box: "HIIT per oefening" left, "40s werk / 20s rust"
   right (numbers 18 px). The 40s | 20s split pill on the row stays.
9. **Core finisher.** Day colour, same rows. No special handling for
   exercises without weight.
10. **Footer line** ("Core dagelijks herhalen · Rust…"): removed.
11. **Progressie hint card** (green "Verhoog het gewicht elke week…"): removed.
12. **Progressie.** Collapsible card, accent icon, chevron accent when open.
    Open: dark native `<select>` (accent triangle) with the exercise; stats row
    "MAX GEWICHT 45 kg +25 kg" (accent / `gain`) and right "1RM 57 kg"
    (`oneRm`); chart with orange weight line + dots, cyan 1RM dots, subtle grid,
    dashed line on the current week, x-axis labels every 6th week; legend
    "gewicht" / "1RM". Data and logic unchanged. The word "geschat" is dropped
    from labels.

### Day banner (since the day-icons PR)

Directly under the day strip, above the first block, for the selected day.
Display only: no tap action, no gesture. It switches with the selected day.

- Box: 150 px high, margin 0 12 px (22 px above it: the space the summary
  tab hangs into), radius 18, overflow hidden. Background
  `linear-gradient(120deg, color-mix(in srgb, <day colour> 22%, card), card 70%)`;
  1 px border `color-mix(in srgb, <day colour> 40%, cardBorder)`. Day colour
  = the block colour of PR 2: `dayColorOnDark(kleur)` for training days,
  `accent` for every other day.
- Left, 16 px from top and left, max width 200 px: top line
  "<dag_label> · <phase>" (Barlow Condensed 600, 13 px, letter spacing 2,
  uppercase, day colour; phase from the schedule, as in the header), and
  under it the day name (Condensed 700 italic 34 px, line height .95,
  uppercase, `text`, text shadow `0 2px 12px rgba(0,0,0,.6)`), with a line
  break after "&" ("BORST &" / "TRICEPS") as in the mockup. No other text.
- Right: the full-colour illustration, absolutely positioned; part of it may
  fall outside the banner. Placement in a 366 × 150 banner (right / bottom /
  width / height in px, left-edge fade = mask `linear-gradient(90deg,
  transparent 0, black <fade>)`):

  | Day | right | bottom | width | height | fade |
  |---|---|---|---|---|---|
  | borst | 2 | −8 | 200 | 150 | 28 % |
  | rug | 4 | −6 | 196 | 150 | 14 % |
  | schouders | −62 | −12 | 215 | 172 | none (left shoulder fully visible, right shoulder cut off) |
  | benen | 24 | −110 | 150 | 260 | 28 % (shorts and thighs) |
  | power-hour | 14 | 0 | 150 | 150 | none |
  | zwemmen | 14 | 0 | 150 | 150 | none (not in the mockup; placed like power-hour) |

  The illustration never overlaps the title text (checked at 375 and 390 px
  with the longest names).
- **Day without illustration** (Boksen, rest days, an unmatched training
  day): not designed yet. Built: the same banner without a picture; the
  alternative (no banner on those days) is one constant away
  (`BANNER_WITHOUT_ART` in `fitness_schema.jsx`). Michel chooses.

### Inline log panel (unchanged behaviour)

Opens under the tapped exercise, as now. Tinted strip (day colour 8 % over
`row`), indented to the name. Row: kg input (empty, placeholder "kg", day-colour
border, 44 px high, Barlow Condensed 700 italic 22 px) — a fixed 28 px slot for
the existing save-success checkmark (`success`, keeps its space when hidden) —
reps stepper (− n +, dark box, 44 px). Line under it: "Laatste keer — Week 45 ·
**45kg × 8** · PR **45kg**" (12 px, values `text`); the PR value turns
`success` green when a new PR is set. No Opslaan button.

### Timer bar (look only; behaviour, phases and buttons as now)

Replaces the full-width coloured bar at the bottom. A floating dark bar:
margin 0 10 px, 14 px above the bottom edge, padding 10 × 12, radius 18,
background `bg` (`#0E1116`), 1 px border in the block colour at 55 %
(`color-mix(in srgb, <block colour> 55%, #0E1116)`), shadow
`0 -8px 24px rgba(0,0,0,.45)`.
- Left: countdown ring 64 px (track `#3A4350`, 5 px; progress in the block
  colour, round caps, starting at 12 o'clock), time centred in Barlow Condensed
  700 italic 20 px.
- Middle: state line (Barlow Condensed 600, 12 px, letter spacing 1.5 px, block
  colour): "RUST", "WERK", or "GEPAUZEERD" (muted). Under it the block name
  with its line icon, Barlow Condensed 700 italic 17 px uppercase, ellipsis if
  too long. Uses the same label the current bar shows (e.g. "Supersets",
  the KB exercise).
- Right: the existing buttons as 42 × 44 icon buttons (radius 12, `#232A34`,
  white line icons): pause/play, restart, stop. When the current bar shows the
  lock (HIIT / input block), the lock button takes the middle slot: filled in
  the block colour with a dark icon when input is blocked, normal button when
  not.
- Paused: ring progress `muted`, play icon instead of pause.
- Block colour = the colour of the block whose timer runs (mobility teal, day
  colour, kettlebell accent).

## Summary sheet (stays accent orange, no day colour)

- Header: grab handle, "SAMENVATTING" small accent, day name big condensed
  italic, date line "wo 21 okt · week 43 · piek gewicht" (phase from the
  schedule, as now), round close button.
- Two stat tiles, in the current order: exercises, then PR's (accent number).
  No "extra's" tile.
- Ratings: two cards (Training, Energie), five stars (filled accent, empty =
  `dim` outline), the note under it. No number.
- Exercises per group: grey group labels; name italic with accent PR labels;
  "16 kg × 10" big; increase "+2 kg" in `gain`, italic; "Vorige keer…" muted;
  sparkline orange (weight) + cyan (1RM).
- Mobility, KB & core: done pills keep a tinted fill + checkmark, colour per
  row: mobility teal, KB accent, core day colour. Count in the same colour once
  something is done. Names not italic.
- Legend + 1RM explanation text: unchanged.

## Score popup (long-press on a day)

Look only; questions, per-star meaning lines and behaviour come from the code.
Dimmed background, dark card (`card`, radius 20). Day name big condensed
italic. Each question in Barlow 600, five 36 px stars in 48 px tap targets
(filled accent / `dim` outline), meaning line in italic under the stars.
Opslaan: grey and disabled until both scores are set, then accent with dark
text, condensed italic uppercase.

## Not designed yet — apply the same rules, flag in the PR

Rest-day content, Power Hour / Boksen cards, archive mode (grey header, year
sheet), swap sheet. Use the tokens and components above, keep behaviour, and
list them in the PR description with screenshots so Michel can review.

## Testing rules (all PRs)

- Tests run against the live Supabase project from the personal "workout-plan"
  environment (only `nhcgepdrbrvfukxpbhmi.supabase.co` allowed). The database
  has open RLS policies, so the test harness must abort and count every
  non-GET request to Supabase; the expected count is 0.
- No long-press, typing into inputs, swipes that select or other writes in
  tests. Michel tests those on the phone.
- Screenshots go on a private claude.ai Artifact page linked from the PR, never
  into git.
- After the redesign: remove the environment or fix the open RLS policies.

## PR plan

1. Flag + tokens + fonts + header with phase bar + week tabs + day strip (incl.
   summary tab). Adds this spec and `reference/` to the repo. **Merged**
   (MichelAmin47/workout-plan#23, 10 Nov 2026).
2. Training-day blocks 5–12 (rows, day colours, done state, tags, timer pills,
   kettlebell, progressie). **Merged** (MichelAmin47/workout-plan#24, 11 Nov
   2026).
3. Inline log panel, plus contrast pass step 1 and the timer bar (see below).
   **Merged** (MichelAmin47/workout-plan#25, 11 Nov 2026).
4. Summary sheet + score popup. **Merged** (MichelAmin47/workout-plan#26,
   11 Nov 2026, tested on the phone).
5. Split in two:
   - **5a.** Flag on by default (old look still reachable with the 5-tap
     toggle), loading screen ("Schema laden…") in the dark style, archive
     legend wording. In review.
   - **5b.** After about a week without issues: remove the old styles and the
     flag (incl. the `"uit"` value, the old loading screen and the flag check
     in `index.html`'s inline script).

Added December 2026 (designed outside the repo, assets in
`reference/dagiconen/`): **day icons** — silhouettes on the day tiles (no
name label) and the day banner. In review.

Added 10 Nov 2026, to design first in the canvas, then build (order with
PR 3/4 to be decided) → both in PR 3:
- **Contrast pass:** the overall look reads as one large black area. Decided
  11 Nov 2026 (step 1, more may follow): keep all current background, card and
  row colours; add a 1 px border to exercise rows in the block colour at 38 %
  over the row background (`color-mix(in srgb, <block colour> 38%, #1A1F27)`).
  Applies to standalone rows (mobility, losse oefeningen incl. optional, core,
  kettlebell) and to the superset inner frame (the rows inside a superset stay
  borderless). Optional rows keep their dashed border. Mockup:
  `ContrastD.dc.html`.
- **Timer block:** approved 11 Nov 2026, mockup `TimerStaten.dc.html`. See
  "Timer bar" above.

## Decisions in PR 2 (not covered by the spec above)

Agreed with Michel before the build:

- **Hint cards:** with the flag on, both phase hint cards are removed: the
  green "Progressie" card (item 11) and the purple "Nieuwe prikkel" card,
  which is the same kind of hint and is not in the mockup.
- **Schema 1 (2026 weeks 23–30):** same rules. "Spiergroep oefeningen" works
  like Losse oefeningen (day colour). "Barbell hoofdoefening" is a normal dark
  row with a BB tag in accent (it was brand orange). Its long press stays on
  the whole row.
- **Progressie 1RM stat:** the highest estimated 1RM among the chart's points
  (it sits next to MAX GEWICHT); "—" when the exercise has no 1RM point.

Chosen in the build, to review:

- **Active timer pill:** filled in the block colour with dark text (the spec
  only describes the idle `#EEF1F5` pill). The bottom timer bar is not
  redesigned yet and keeps its old colours.
- **Set pills:** `x` between digits shows as `×` in every pill (as in the
  mockup); mobility also shows `sec` as `s`. Timer label "1 min" / "90 sec".
  Display only; database values are untouched.
- **Hint tags:** a segment matching `gewicht` or `+<digit>` gets the `peak`
  colours ("+gewicht", "+gewicht piek", "zonder gewicht" too, the same rule as
  the old red pill); "dropset" gets the Dropset tag; anything else ("deload",
  "60-70%", "nieuw", "full body") gets the mockup's neutral outline (`#3A4350`
  border, `text2`). Segments over 20 characters stay plain muted text.
  Equipment "cable" / "machine" (not designed) use the neutral outline too.
- **GEWIJZIGD** (swapped KB/core): solid outline tag in the block colour;
  "↩ original" in `muted`; the swipe-back "↩ Terug" hint in `peak.text`.
- **Optional KB exercise** (e.g. KB Renegade Row, block 37–43): the same
  dashed frame / square / tag as an optional losse oefening, in accent (the
  mockup shows exactly this).
- **1RM series (changed 2026-12-12):** a cyan `oneRm` line through the 1RM
  dots, with the same curve (`monotone`), stroke width (2.5) and caps as the
  weight line. Like the weight line it uses `connectNulls`, so it bridges the
  same gaps, including a week with a weight but no reps. The dots stay, and
  the legend swatch is a line. This replaces "cyan 1RM dots" in item 12 (it
  was "cyan dots only, no line"). The old look keeps its blue line without
  `connectNulls`.
- **Archive:** everything that uses accent (kettlebell, progressie, Power
  Hour) follows the archive grey, as the header does since PR 1. Day colours
  and teal stay.
- **Not designed yet, same tokens applied:** Anti-zit and Vrije dag cards
  (line icons per goal type: stairs, standing figure, moon, wind, people,
  sparkle), Power Hour / Boksen cards (accent, the PR 1 tile icons, stars
  filled accent / `dim` outline, accent "Score aanpassen" button), the swap
  sheet (dark sheet, accent "WISSEL VOOR", accent arrows).
- **Inline log panel:** until PR 3 it only gets a dark background, a dark
  divider and light value text; inputs and stepper are unchanged.

## Decisions in PR 3 (not covered by the spec above)

Agreed with Michel before the build:

- **Timer bar states map onto the timer as it is (11 Nov 2026).** Every
  timer, KB included, is one rest countdown; there is no work phase, so
  "WERK" never shows. The input lock is not HIIT-only: it switches on at
  every start and every restart, as before. While locked the bar shows only
  the lock button in the middle slot (filled in the block colour, dark icon)
  = the existing unlock (🔓); the side slots stay empty, so nothing new
  becomes tappable. Unlocked: pause/play, restart, stop. There is no way to
  lock again except restart, so mockup state 4 ("lock as a normal button")
  does not occur; a KB timer after unlocking looks like state 1.
- **Timer colour of a timer started with the flag off:** if the flag is
  turned on while it runs, the bar uses `accent` and no icon.
- Locked bar name truncation ("KETTLEBEL…") is accepted as is for now
  (11 Nov 2026).

Chosen in the build, to review:

- **Block colour of the timer** is captured when the timer starts (mobility
  teal; supersets, losse oefeningen, schema-1 spiergroep and core the day
  colour; kettlebell and schema-1 barbell accent), so switching day does not
  recolour a running timer.
- **Name in the bar:** the same label the old bar shows, i.e. the section
  name ("Supersets", "Kettlebell (Full Body)"), not the KB exercise.
- **Done state** (not designed): ring full in `success`, bell icon instead of
  the time, state line "KLAAR", "Rust voorbij, ga!" under it, border
  `success` at 55 %; buttons restart and stop (no pause, as before).
- **Icon buttons** use `#232A34` (spec), not the mockup's `#262D38`.
- **Active timer pill** (PR 2: filled in the block colour, dark text) stays;
  it matches the bar's block colour.
- **Inline log panel colour** = the colour of the row's block: day colour for
  supersets, losse oefeningen and schema-1 spiergroep; accent for kettlebell
  and the schema-1 barbell card.
- **Panel input** stays `type="number"` (no switch to a text field with a
  decimal keyboard: that would change input behaviour). Only person M is
  rendered; the Z column was already hidden and unreachable.
- **PR value** in the "Laatste keer" line is semibold (`text`), bold
  `success` when the logged weight equals the PR (same rule as before).
- **Row borders** also on the schema-1 barbell card (a standalone row, not in
  the spec list), in accent.

## Decisions in PR 4 (not covered by the spec above)

Chosen in the build, to review:

- **Entry points:** the score popup has one render site and three ways in,
  all restyled together: long-press on a training tile that marks the day
  done, long-press on a Power Hour / Boksen tile, and the "Geef een score" /
  "Score aanpassen" button on the Power Hour / Boksen card. The summary sheet
  has one way in: the summary tab. Neither popup can be opened in the archive
  (the summary can, read-only as before).
- **Date line** in lower case as in the mockup ("wo 11 nov · week 46 ·
  opbouw"): same values as before (day label, date, week, phase from the
  schedule), only the capitalisation differs.
- **Stat tiles:** both always shown on a training day, also at 0 (the old
  look hides the PR pill at 0). The PR number is accent, muted when 0. The
  count is the same as before: exercises with a PR kg or PR 1RM.
- **"Nog geen score"** in a rating card without a score: the existing text,
  now in `dim`.
- **Increase line:** `gain` only when the change is up (a kg or rep
  increase); "gelijk", "eerste meting", "deload", "nieuw repbereik" and
  decreases are muted. Same labels as before.
- **Sparkline:** 96 × 44 (mockup) instead of 80 × 28, stroke 2, dots r 3.5;
  orange = accent, 1RM = `oneRm` cyan, no transparency. Points and scale are
  computed as before.
- **Legend:** the mockup's swatch row ("gewicht" / "1RM") is added; the
  explanation text under it is word for word the old one (incl. "oranje" /
  "blauw").
- **Mobility, KB & core:** each block title gets its line icon in the row
  colour (mobility teal, KB accent, core day colour), replacing the emoji.
  OPTIONEEL is a dashed tag in the row colour (it was always orange); an
  optional exercise's pill keeps a dashed border in the row colour, done or
  not.
- **Score popup:** the meaning line under the stars keeps two lines of
  reserved height (as the old popup), so the stars never move when a long
  line wraps. The 😈 in the 5-star training line is text from the code and
  stays. Stars have an accessible label ("3 sterren") and pressed state.
- **Archive:** the summary follows the archive grey like every other
  accent since PR 2 (the old look stays orange there). Note: the legend text
  still says "oranje" while the archive line is grey.
- **Code:** `SnelScorePopup` lives in its own module
  (`src/snel/ScorePopup.jsx`) so a harness can render it with props; the
  score meaning lines moved unchanged to `src/scoreDescriptions.js`.

Not designed yet, same tokens applied (screenshots on the PR's Artifact
page): the summary of a training day with no logged exercises (tiles at 0,
rating cards, finisher pills), the Power Hour / Boksen summary (header and
rating cards only, as before), and the archive summary. A rest day has no
summary.

## Decisions in the day-icons PR (not covered by the spec above)

Built for the new look only; with `ui.redesign = "uit"` the app is
pixel-identical to main. Asked of Michel:

- **Day without illustration** (Boksen, Anti-zit, Vrije dag, an unmatched
  training day): the same banner without a picture (built), or no banner on
  those days (`BANNER_WITHOUT_ART = "none"`). Both are on the PR's
  screenshot page. Its colour follows the same rule as the banner: day
  colour for a training day, `accent` otherwise.

Chosen in the build, to review:

- **Schema 1 (2026 weeks 23–30)** uses the same four day names as every
  later block, so its training days get silhouettes and illustrations too;
  "keeps the barbell icon" only happens for a name that matches none of the
  four (none in the data today; tested with a "Full Body" fixture).
- **Line break after "&"** in the banner title: in Barlow Condensed "Benen &
  Billen" fits on one line within 200 px and ran into the shorts. Breaking
  after "&" matches the mockup's two-line titles.
- **22 px above the banner** (the spec gives margin 0 12 px): the summary
  tab hangs 18 px under the selected tile and would otherwise sit on the
  banner. The content below the banner starts 16 px lower instead of 22.
- **Mockup colours:** the mockup tints Benen purple and Rug green; the
  banner uses the app's day colours (Benen `#F2636E` red, Rug `#A78BFA`
  purple), as the brief says.
- **Assets:** the generator SVGs are optimised with svgo
  (`scripts/svgo-dagiconen.config.mjs`; illustrations at whole-unit
  precision, silhouettes at one decimal) into `src/assets/dagiconen/`; the
  originals in `reference/dagiconen/` stay untouched. Illustrations
  1 045 KB → 254 KB, silhouettes 135 KB → 19 KB, no visible change
  (side-by-side on the PR's page). `preserveAspectRatio="none"` (from the
  generator) is removed: it would stretch a picture in a box with a
  different aspect ratio (e.g. benen 150 × 260).
- **Loading:** silhouettes are inlined into the JS bundle as data URLs (no
  request, no pop-in) and drawn as a CSS mask on a `currentColor` box.
  Illustrations are separate hashed files, rendered as a lazy, async-decoded
  `<img>` of the selected day only (`alt=""`; the name is in the text).
- **Offline:** the illustrations are precached by the service worker (the
  new look is the default; offline would otherwise show banners without
  pictures). Precache: 10 entries / 962.86 KiB → 16 entries / 1 234.85 KiB.
- **Accessible name:** the tile's `aria-label` is the day name only
  ("Borst & Triceps"); the abbreviation is visible text.

## Decisions in PR 5a (not covered by the spec above)

Agreed with Michel before the build:

- **Flag values:** see the table under "Rollout: feature flag". Only `"uit"`
  means the old look; absent, `"snel"`, any other value and unreadable
  storage mean the new look. `readRedesignFlag()` is `getItem !== "uit"`;
  `writeRedesignFlag()` stores `"snel"` / `"uit"` and no longer removes the
  key. Devices that never toggled get the new look on their next load.
- **Before React:** besides the dark "Schema laden…" screen, a small inline
  script in `index.html` applies the same rule and sets the page background
  to `#0E1116` (= `SNEL.bg`) before the JS bundle runs, so a cold start has
  no white frame. An effect in `FitnessSchema` keeps that background in step
  with the toggle (no inline style when off, as before). The repo serves no
  Content-Security-Policy (no `vercel.json`, no meta tag, none in the
  Capacitor config) that would block it.
- **Loading screen:** the flag is read in the first React render (the
  `useState` initializer), so the screen is dark from its first frame. It
  uses plain `SNEL` (no accent, so the archive grey doesn't apply). With the
  old look it is unchanged.
- **Archive legend:** the summary's explanation text says "grijs is gewicht"
  in the new look's archive (token `weightWord`: `"oranje"` in `SNEL`,
  `"grijs"` in `SNEL_ARCHIVE`). Every other word is unchanged; the old look
  keeps "oranje" (its archive line stays orange).
- **"blauw" kept** for the 1RM line in both looks: the new look's cyan
  `#3DDCFF` still reads as blue.

Found in the build, not changed:

- With `localStorage` completely unreadable the app doesn't start at all, on
  main too (other storage reads aren't guarded), so the "unreadable means new
  look" rule only matters for the inline script.

## Decisions in the timer-card / chart-sheet PR (not covered by the spec above)

Two new-look features (13 Dec 2026), from Michel's brief and mockups "Timer in
het midden" and "Grafiek geopend". With `"uit"` the app stays identical to main.

Agreed with Michel before the build:

- **Timer card while locked.** After every start/restart (input locked) the
  timer is a card centred over the shared backdrop instead of the bottom bar.
  Only the unlock button while running; done while still locked = the card in
  the done state with restart and stop. Unlock → the bottom bar exactly as in
  PR 3 (also for its done state). Tapping the backdrop does nothing. The timer
  logic, the native timer and the handlers are unchanged.
- **Which exercise(s) the card shows** (`src/snel/timerExercises.js`): an
  exercise is done when it is checked off OR has a weight logged for the
  timer's week (M non-empty). Supersets: the first superset in display order
  with a member not done, all its members. Every other timer: the first
  exercise in the section not done. All done: only the section name. "Most
  recently used" was rejected: logging and checking off happen after all
  rounds of a superset, so recency would point at the previous superset.
  No new state. Logging a weight does **not** check an exercise off (they are
  separate; only the long press toggles `completed_exercises`).
- The rows are picked when the timer starts and again on every restart, for
  the timer's own week and day (captured like the block colour), so switching
  day never changes a running timer.
- **Value:** "Laatste keer" only, the log panel's own text via
  `formatPrevText(findPrevWeight(…))` ("60kg × 8", no space before kg, as the
  panel). No previous entry or no weights (core, mobility): name only.
- **Bottom bar unchanged:** no exercise rows in the bar.
- **Chart sheet:** a 44 × 44 chart button right of the "Laatste keer" line,
  only for an exercise with at least one row in `weights`. The sheet shows the
  Progressie card's own body (`SnelProgressieBody`) with the same data
  (`progressieData()`, shared with both Progressie looks). It has its own
  exercise state; the Progressie card's choice is untouched.
- **Backdrop** (`src/snel/Backdrop.jsx`, both overlays): `rgba(14,17,22,.25)`
  + `blur(3px)` (also `-webkit-`), 150 ms opacity fade-in.
- **Android back (10a) not fixed:** the chart sheet gets the same history
  entry as the summary sheet (existing pattern); the timer card none, as the
  locked bar.
- **Phone check:** in Chrome on the phone via the branch preview; the
  countdown is frozen there (no native timer on the web), which is expected.

Chosen in the build, to review:

- Card number squares: 22 px, radius 7 (the row square's 8 at 26 px, scaled),
  skewed like the row squares; bell 52 px in the done ring.
- Card max width 420 px (centred on wide screens); the block name ellipsizes.
- The chart button is also shown in the archive (the chart is read-only).
  With weights but no "Laatste keer"/PR text it sits alone on the right.
- Sheet close: ✕, backdrop, Escape, and a swipe down on the handle (closes
  past 80 px, otherwise snaps back). Touches inside the sheet don't reach the
  page's pull-to-refresh.
- The sheet sits above the timer bar (z 100/101); a running timer keeps
  running underneath.
- With a timer started while the flag was off and then switched on, the card
  has no exercise rows (same rule as the colour: captured at start).

## Decisions in the timer-chart PR (not covered by the spec above)

A mini progression chart under each row of the timer card (27 Dec 2026), from
Michel's brief and the mockup "Timer + grafiek 2: alleen dit blok". Builds on
the timer-card PR. With `"uit"` the app stays identical to main.

Agreed with Michel before the build:

- **Every exercise its own chart**, all visible at once, in RUST and KLAAR.
  Display only: no taps, no tooltip, no animation. The full history stays in
  the chart sheet (chart button in the log panel).
- **Range** (`src/snel/timerChart.js`, `timerChartPoints`): the block of the
  timer's own week. Fewer than 2 points there: the last 8 logged weeks up to
  and including the timer's week, across blocks and years. Still fewer than
  2: no chart. Decided per exercise, so a superset can mix the two; the week
  labels show the range, there is no extra label.
- **Data:** `progressieData()` (deload weeks already out). A weight of 0 is a
  point, there and here. Core and mobility never have a chart; KB has no reps,
  so weight only. After a KB swap the chart is the shown exercise's.
- **`yw` only filters and sorts.** Distances on the x axis are real calendar
  weeks (`isoWeekSerial`): 2026-W53 → 2027-W1 is 1 week.
- **Captured with the rows** at start and restart (`activeSection.card`), so
  switching day or week never changes a running timer's charts.
- **Ring 120, stroke 8, time 38** as soon as one chart shows, also in KLAAR;
  without charts the card is unchanged (ring 150).

Chosen in the build, to review:

- Own SVG (`src/snel/TimerChart.jsx`, `memo`), not recharts: fixed height from
  the first frame and custom edge labels. Same monotone curve as the existing
  chart. The countdown never re-renders it.
- Week labels carry no year ("W38 … W1").
- Weight labels use a dot ("28.5"), like the "Laatste keer" text above them.
- The block range runs to the block's end week, also when the timer was
  started in an earlier week; only the fallback stops at the timer's week.
- When the last week has no reps, the 1RM label sits at the last 1RM dot.
- Weight 0 with reps gives 1RM 0: the 1RM dot covers the weight dot, as on the
  Progressie card; both labels show.
- The side margins grow with the labels (115.7 needs more than the mockup's
  26 px). The bell in the 120 ring is 42 px (52 in the 150 ring).
- Largest superset in the data: 2 exercises. The card with two charts is
  568 px high and fits 390 × 844, 375 × 667 and 360 × 640 at full chart
  height, so no rule for smaller charts was added.
