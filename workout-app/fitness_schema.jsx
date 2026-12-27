import { useState, useEffect, useRef } from "react";
import { supabase } from "./src/supabase.js";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine } from "recharts";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { registerPlugin } from "@capacitor/core";
import { currentIsoWeek, isoWeekDate } from "./src/isoWeek.js";
import { readRedesignFlag, writeRedesignFlag, themeFor, SNEL, dayColorOnDark, formatSnelSets, formatSnelTimer, snelHintTag, rowBorder, barBorder } from "./src/redesign.js";
import PrText from "./src/snel/PrText.jsx";
import SnelLogPanel from "./src/snel/LogPanel.jsx";
import SnelScorePopup from "./src/snel/ScorePopup.jsx";
import SnelDayBanner from "./src/snel/DayBanner.jsx";
import SnelBackdrop from "./src/snel/Backdrop.jsx";
import { supersetGroups, timerExercises } from "./src/snel/timerExercises.js";
import { timerChartPoints } from "./src/snel/timerChart.js";
import { SnelTimerChart } from "./src/snel/TimerChart.jsx";
import { dayArtFor } from "./src/snel/dayArt.js";
import { TRAINING_SCORE_DESCRIPTIONS, ENERGY_SCORE_DESCRIPTIONS } from "./src/scoreDescriptions.js";

// Day banner on a day without art (boksen, rest days, a training day whose
// name matches no muscle group): "plain" = the same banner without a
// picture, "none" = no banner. Not designed yet; Michel chooses (see the
// spec's decisions for the day-icons PR).
const BANNER_WITHOUT_ART = "plain";
const BatteryOptimization = registerPlugin("BatteryOptimization");
const NativeTimer = registerPlugin("NativeTimer");


const dayColors = {
  1: { bg: "#fff1f2", accent: "#e63946", light: "#fecdd3" },
  2: { bg: "#eff6ff", accent: "#2563eb", light: "#bfdbfe" },
  3: { bg: "#f5f3ff", accent: "#7c3aed", light: "#ede9fe" },
  4: { bg: "#fefce8", accent: "#ca8a04", light: "#fef08a" },
};

const phaseColors = {
  "Deload": { bg: "#fef3c7", text: "#92400e", dot: "#f59e0b" },
  "Opbouw": { bg: "#dbeafe", text: "#1e40af", dot: "#3b82f6" },
  "Nieuwe Prikkel": { bg: "#ede9fe", text: "#6d28d9", dot: "#8b5cf6" },
};

// Any phase value that isn't in phaseColors (a future block's new label,
// stale cache) still needs a badge rather than a crash at render.
const phaseColorFallback = { bg: "#f1f5f9", text: "#475569", dot: "#94a3b8" };


function hexA(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

// Every in-memory week key is a "yw" (ISO year * 100 + ISO week, e.g.
// 202653, 202701): sorting yw numerically is sorting by (jaar, week), so
// history ordering and "earlier week" comparisons work across New Year.
// week rows carry it as `w.yw`; Supabase rows are mapped with ywOf().
function ywOf(jaar, week) {
  return jaar * 100 + week;
}

function splitYw(yw) {
  return { jaar: Math.floor(yw / 100), week: yw % 100 };
}

function wKey(exercise, yw) {
  return `${exercise}__${yw}`;
}

// exercises.reps is free text: a single number ("8"), or — starting with
// the week 41 block — a range ("10-12") where the upper bound is the
// target to hit on every set before increasing weight, the lower bound a
// floor (guidance only; the stepper never clamps to either). Only the
// upper bound is ever prefilled. Absent/unparseable -> null, same as
// today's "no prefill" behavior — never NaN (the old inline
// `Number(e.reps)` produced a literal "NaN" in the stepper for a range,
// with both +/- buttons permanently stuck reproducing NaN and no text
// input to correct it — this replaces that call site).
function parsePrescribedReps(raw) {
  if (raw == null) return null;
  const range = /^(\d+)\s*-\s*(\d+)$/.exec(String(raw).trim());
  if (range) return Number(range[2]);
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

// "Usable" means present and a positive number — 0, "", null, and
// unparseable strings are all "no data" for 1RM purposes, matching the
// same two-part empty-string-or-null guard every other reps consumer in
// this file already uses (see the "Laatste keer" line).
function usableReps(raw) {
  if (raw === "" || raw == null) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Epley: weight * (1 + reps/30), rounded to 1 decimal. Used by the
// Progressie chart to plot an estimated 1RM alongside logged weight, so a
// weight/reps trade-off (e.g. lower weight, more reps) doesn't read as a
// plain decline.
function estimatedOneRepMax(weight, reps) {
  return Math.round(weight * (1 + reps / 30) * 10) / 10;
}

function dKey(yw, dayId) {
  return `${yw}__${dayId}`;
}

// The calendar date (YYYY-MM-DD) of a day in a week object: ISO weekday
// dagVolgorde (1=Mon..7=Sun, same numbering as schema_days.dag_volgorde)
// of ISO week w.week of ISO year w.jaar. 2026-W53 runs 2026-12-28 ..
// 2027-01-03; the year comes from the week, never from today's date.
function dateForDay(w, dagVolgorde) {
  return isoWeekDate(w.jaar, w.week, dagVolgorde);
}

function eKey(exercise, yw, dayId) {
  return `${exercise}__${yw}__${dayId}`;
}

function sKey(original, yw, dayId) {
  return `${original}__${yw}__${dayId}`;
}

// The schema-1 block (2026 weeks 23-30) is the only one laid out as
// Barbell hoofdoefening + Spiergroep; every later block uses supersets.
// Was `week.yw >= 31`, which would have put 2027 weeks 1-30 back on the
// old layout. Data-driven detection doesn't work (schema 1 has two
// "Superset 1" notes of its own).
function usesSupersetLayout(w) {
  return !(w.jaar === 2026 && w.week < 31);
}

// The one "is this week a deload" check, used by the write path to set
// weights.deload. Exact match on schema_weeks.phase, never on weight_hint.
function isDeloadWeek(yw, weeks) {
  return weeks.find(w => w.yw === yw)?.phase === "Deload";
}

// The one "may this weights entry serve as a reference" check: a deload
// row is never "Laatste keer", a PR, a chart point or a summary baseline.
// A missing field counts as usable.
function isReferenceWeight(entry) {
  return entry?.deload !== true;
}

// The most recent earlier week (highest yw below currentYw, across years —
// in 2027-W1 that is the last real week of 2026) with a logged M or Z
// reference weight. The label names the year only when it differs from
// the current week's year.
function findPrevWeight(exerciseName, currentYw, weights) {
  let best = null;
  for (const [k, entry] of Object.entries(weights)) {
    const i = k.lastIndexOf("__");
    if (k.slice(0, i) !== exerciseName) continue;
    const yw = Number(k.slice(i + 2));
    if (yw >= currentYw || (best && yw <= best.yw)) continue;
    if (!isReferenceWeight(entry)) continue;
    if (entry && (entry.M !== "" && entry.M != null || entry.Z !== "" && entry.Z != null)) best = { yw, entry };
  }
  if (!best) return null;
  const { yw, entry } = best;
  const { jaar, week } = splitYw(yw);
  const yearSuffix = jaar !== splitYw(currentYw).jaar ? ` (${jaar})` : "";
  return { M: entry.M, Z: entry.Z, repsM: entry.repsM, repsZ: entry.repsZ, weekNum: yw, label: `Laatste keer — Week ${week}${yearSuffix}` };
}

// The "Laatste keer" value text, e.g. "60kg × 8" (M only; Z is hidden
// everywhere). null when there is no M weight. Used by the new-look log
// panel and the timer card; the old look keeps its inline copies.
function formatPrevText(prev) {
  if (!prev || prev.M === "" || prev.M == null) return null;
  return `${prev.M}kg${prev.repsM !== "" && prev.repsM != null ? ` × ${prev.repsM}` : ''}`;
}

// All-time highest logged M weight per exact exercise string, over every
// week in `weights` (including the current and later weeks). Reps are
// ignored. `value` is the raw stored value so it formats exactly like the
// "Laatste keer" line. Only M: Z is hidden everywhere in the UI. Deload
// rows never count.
function buildPersonalRecords(weights) {
  const prs = {};
  for (const [k, entry] of Object.entries(weights)) {
    if (!isReferenceWeight(entry)) continue;
    const n = Number(entry?.M);
    if (entry?.M === "" || entry?.M == null || !Number.isFinite(n) || n <= 0) continue;
    const exercise = k.slice(0, k.lastIndexOf("__"));
    if (!prs[exercise] || n > prs[exercise].num) prs[exercise] = { num: n, value: entry.M };
  }
  return prs;
}

// Dutch decimal comma. Without `decimals`: 45 -> "45", 13.5 -> "13,5";
// with: formatNl(57, 1) -> "57,0".
function formatNl(n, decimals) {
  const s = decimals != null ? n.toFixed(decimals) : String(Math.round(n * 100) / 100);
  return s.replace(".", ",");
}

// Every week with a numeric M weight for this exact exercise string,
// ascending by yw, i.e. by (jaar, week) — across years. Same key parsing as
// buildPersonalRecords. Only M. Deload rows are left out.
function measuredWeeksM(exercise, weights) {
  const out = [];
  for (const [k, entry] of Object.entries(weights)) {
    const i = k.lastIndexOf("__");
    if (k.slice(0, i) !== exercise) continue;
    if (!isReferenceWeight(entry)) continue;
    if (entry?.M === "" || entry?.M == null) continue;
    const kg = Number(entry.M);
    if (!Number.isFinite(kg)) continue;
    out.push({ yw: Number(k.slice(i + 2)), kg, reps: usableReps(entry.repsM) });
  }
  return out.sort((a, b) => a.yw - b.yw);
}

// Whether `name` took part in an exercise swap in week `yw` (as original or
// replacement). Swapped weeks have no reliable prescription for the name.
function swappedInWeek(name, yw, swaps) {
  return Object.entries(swaps).some(([k, v]) => {
    const [original, w] = k.split("__");
    return Number(w) === yw && (original === name || v === name);
  });
}

// Day summary row for one exercise in one week (person M). "Vorige keer"
// is findPrevWeight, the same lookup as the "Laatste keer" line. PRs are
// strictly greater than every earlier (lower yw, any year) week; ties and "no earlier
// week" are not a PR. PR 1RM needs usable reps today and only compares
// against earlier weeks that have usable reps.
//
// A different prescribed upper bound (prescribedReps, already
// parsePrescribedReps' upper bound) between today and the "vorige keer" week
// means a planned rep-range switch: a kg change then reads "nieuw
// repbereik" instead of a misleading kg delta. Unknown prescription in
// either week, or a swap, falls back to the normal delta.
//
// A deload row today gets the "deload" chip, no PRs and no e1RM delta.
// "Vorige keer", PRs and the sparkline never include deload rows (see
// findPrevWeight / measuredWeeksM).
function summarizeExercise(name, yw, weights, prescribedReps = {}, swaps = {}) {
  const entry = weights[wKey(name, yw)];
  const deload = !isReferenceWeight(entry);
  const kg = Number(entry?.M);
  const reps = usableReps(entry?.repsM);
  const e1rm = reps != null ? estimatedOneRepMax(kg, reps) : null;

  const prevResult = findPrevWeight(name, yw, weights);
  const prevKg = prevResult && prevResult.M !== "" && prevResult.M != null ? Number(prevResult.M) : null;
  const prevReps = prevResult ? usableReps(prevResult.repsM) : null;

  const presToday = prescribedReps[wKey(name, yw)];
  const presPrev = prevResult ? prescribedReps[wKey(name, prevResult.weekNum)] : undefined;
  const newRepRange = presToday != null && presPrev != null && presToday !== presPrev
    && !swappedInWeek(name, yw, swaps) && !swappedInWeek(name, prevResult.weekNum, swaps);

  let delta;
  if (deload) delta = { label: "deload", up: false };
  else if (prevKg == null) delta = { label: "eerste meting", up: false };
  else if (kg !== prevKg) {
    const d = Math.round((kg - prevKg) * 100) / 100;
    delta = newRepRange
      ? { label: "nieuw repbereik", up: false }
      : { label: `${d > 0 ? "+" : "−"}${formatNl(Math.abs(d))} kg`, up: d > 0 };
  } else if (reps != null && prevReps != null && reps !== prevReps) {
    const d = reps - prevReps;
    delta = { label: `${d > 0 ? "+" : "−"}${Math.abs(d)} ${Math.abs(d) === 1 ? "rep" : "reps"}`, up: d > 0 };
  } else delta = { label: newRepRange ? "nieuw repbereik" : "gelijk", up: false };

  // e1RM delta from the two displayed (one-decimal) values, in tenths, so
  // the shown numbers always add up.
  const prevE1rm = prevKg != null && prevReps != null ? estimatedOneRepMax(prevKg, prevReps) : null;
  let e1rmDelta = null;
  if (!deload && e1rm != null && prevE1rm != null) {
    const t = Math.round(e1rm * 10) - Math.round(prevE1rm * 10);
    e1rmDelta = t === 0 ? "gelijk" : `${t > 0 ? "+" : "−"}${formatNl(Math.abs(t) / 10, 1)}`;
  }

  const measured = measuredWeeksM(name, weights);
  const earlier = measured.filter(m => m.yw < yw);
  const prKg = !deload && earlier.length > 0 && kg > Math.max(...earlier.map(m => m.kg));
  const earlier1rm = earlier.filter(m => m.reps != null).map(m => estimatedOneRepMax(m.kg, m.reps));
  const pr1rm = !deload && e1rm != null && earlier1rm.length > 0 && e1rm > Math.max(...earlier1rm);
  const spark = measured.filter(m => m.yw <= yw).slice(-6)
    .map(m => ({ kg: m.kg, e1rm: m.reps != null ? estimatedOneRepMax(m.kg, m.reps) : null }));

  return { name, kg, reps, e1rm, e1rmDelta, prevKg, prevReps, delta, prKg, pr1rm, spark };
}

// "Special activity" day types: no exercises, no completed_days row; the
// day_scores row (keyed on date) is their completion. One definition, used
// by buildWeeks, the day strip, the card gate and the summary.
const SPECIAL_ACTIVITY_TYPES = new Set(["power_hour", "boksen", "zwemmen"]);
function isSpecialActivityType(type) {
  return SPECIAL_ACTIVITY_TYPES.has(type);
}

// Whether the selected day has anything to summarize: a score row, a
// completed_days row, or an M weights row for one of the day's exercises
// (by displayed name) in that week. Z never counts. A swim day also counts
// with only a cardio_log row (no score yet).
function dayHasSummary(day, w, { dayScores, completedDays, weights, swaps, swimLogs }) {
  if (isSpecialActivityType(day.type)) {
    const datum = dateForDay(w, day.dag_volgorde);
    return Boolean(dayScores[datum]) || (day.type === "zwemmen" && Boolean(swimLogs?.[datum]));
  }
  if (day.type !== "training") return false;
  if (dayScores[dateForDay(w, day.dag_volgorde)]) return true;
  if (day.dag_nummer != null && completedDays.has(dKey(w.yw, day.dag_nummer))) return true;
  return [day.barbell, ...day.spiergroep, ...day.kettlebell, ...day.core, ...day.mobility].some((ex) => {
    if (!ex?.name) return false;
    const name = swaps[sKey(ex.name, w.yw, day.dag_nummer)] ?? ex.name;
    const m = weights[wKey(name, w.yw)]?.M;
    return m !== "" && m != null;
  });
}

const NL_MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

// "2026-10-13", "Di" -> "Di 13 okt"
function formatSummaryDate(datum, dagLabel) {
  const [, m, d] = datum.split("-").map(Number);
  return `${dagLabel} ${d} ${NL_MONTHS[m - 1]}`;
}


function inferExerciseType(name, categorie) {
  if (categorie === "barbell" || /^(Barbell |T-Bar )/.test(name) || name.includes("(barbell)")) return "barbell";
  if (/^(DB |Incline DB )/.test(name) || name.includes("Dumbbell") || name === "Hammer Curl") return "dumbbell";
  if (/Cable|Pulldown/.test(name)) return "cable";
  if (/Machine|Leg Press|Hack Squat|Pec Deck/.test(name)) return "machine";
  return null;
}

function playBoxingBell() {
  const audio = new Audio("/boxing-bell.mp3");
  audio.volume = 1.0;
  audio.play().catch(() => {});
}

function triggerVibration() {
  Haptics.vibrate({ duration: 1600 }).catch(() => {});
}

function triggerImpact() {
  Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
}

function useTimer(initialSeconds, { onComplete, onStop } = {}) {
  const [timeLeft, setTimeLeft] = useState(initialSeconds);
  const [running, setRunning] = useState(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const onStopRef = useRef(onStop);
  onStopRef.current = onStop;

  useEffect(() => {
    let tickHandle, completeHandle, stoppedHandle;
    NativeTimer.addListener("timerTick", ({ timeLeft: t }) => {
      setTimeLeft(t);
    }).then((h) => { tickHandle = h; });
    NativeTimer.addListener("timerComplete", () => {
      setRunning(false);
      setTimeLeft(0);
      onCompleteRef.current?.();
    }).then((h) => { completeHandle = h; });
    NativeTimer.addListener("timerStopped", () => {
      setRunning(false);
      setTimeLeft(0);
      onStopRef.current?.();
    }).then((h) => { stoppedHandle = h; });
    return () => {
      tickHandle?.remove();
      completeHandle?.remove();
      stoppedHandle?.remove();
    };
  }, []);

  const start = (seconds, title = "") => {
    setTimeLeft(seconds);
    setRunning(true);
    NativeTimer.start({ seconds, title }).catch(console.error);
  };
  const pause = () => {
    setRunning(false);
    NativeTimer.pause().catch(console.error);
  };
  const reset = (seconds) => {
    setRunning(false);
    setTimeLeft(seconds);
    NativeTimer.stop().catch(console.error);
  };
  const restart = (seconds, title = "") => {
    setTimeLeft(seconds);
    setRunning(true);
    NativeTimer.restart({ seconds, title }).catch(console.error);
  };

  return { timeLeft, running, start, pause, reset, restart };
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function formatTimerLabel(seconds) {
  if (seconds % 60 === 0) return `${seconds / 60}min`;
  return `${seconds}sec`;
}

function CustomTooltip({ active, payload, label, theme }) {
  if (!active || !payload?.length) return null;
  if (theme) {
    return (
      <div style={{ background: theme.card, border: `1px solid ${theme.line2}`, borderRadius: 10, padding: "8px 12px", fontFamily: theme.fontBody, color: theme.text }}>
        <div style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 15, marginBottom: 4 }}>{label}</div>
        {payload.map((p, i) => {
          const reps = p.dataKey === "M" ? p.payload.repsM : null;
          return (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
              <div style={{ width: 8, height: 8, borderRadius: "50%", background: p.color }} />
              <span style={{ color: theme.muted }}>{p.name}:</span>
              <span style={{ fontWeight: 600 }}>{p.value} kg{reps != null ? ` × ${reps}` : ""}</span>
            </div>
          );
        })}
      </div>
    );
  }
  return (
    <div style={{ background: "#fff", border: "1px solid #f0f0f0", borderRadius: 10, padding: "10px 14px", boxShadow: "0 4px 12px #0002" }}>
      <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6, color: "#1a1a1a" }}>{label}</div>
      {payload.map((p, i) => {
        // Reps only ever annotate the weight line ("M") — the 1RM line's
        // own value already reflects reps, so repeating them there would
        // double-count the same fact in the same tooltip.
        const reps = p.dataKey === "M" ? p.payload.repsM : null;
        return (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
            <div style={{ width: 8, height: 8, borderRadius: "50%", background: p.color }} />
            <span style={{ color: "#666" }}>{p.name}:</span>
            <span style={{ fontWeight: 700, color: "#1a1a1a" }}>{p.value} kg{reps != null ? ` × ${reps}` : ""}</span>
          </div>
        );
      })}
    </div>
  );
}


// Progressie card in the new look (spec item 12). Pure presentation: the
// chart data and the stats come in already computed by the caller.
// Progressie chart data for one exercise (by exact name string), used by
// the Progressie card (both looks) and the new-look chart sheet opened from
// the log panel — one computation, no second chart.
// A week whose entry is a deload row is dropped entirely (no x-tick, no
// null point), so neither line breaks at a deload week. History crosses
// years: every schema week of every year, in (jaar, week) order
// (schema.weeks is sorted by yw). Labels carry the year ("W52 '26",
// "W1 '27") only when the weeks with data span more than one year.
function progressieData(selEx, weeks, weights, currentWeek) {
  const chartWeeks = weeks.filter(w => isReferenceWeight(weights[wKey(selEx, w.yw)]));
  const loggedYears = new Set(chartWeeks.filter(w => weights[wKey(selEx, w.yw)]).map(w => w.jaar));
  const chartLabel = (w) => loggedYears.size > 1 ? `W${w.week} '${String(w.jaar).slice(-2)}` : `W${w.week}`;
  const chartData = chartWeeks.map(w => {
    const entry = weights[wKey(selEx, w.yw)];
    const mVal = entry?.M;
    const mWeight = mVal !== "" && mVal != null ? Number(mVal) : null;
    const mReps = usableReps(entry?.repsM);
    return {
      week: chartLabel(w),
      yw: w.yw,
      M: mWeight,
      repsM: mReps,
      M1RM: mWeight != null && mReps != null ? estimatedOneRepMax(mWeight, mReps) : null,
    };
  });
  const mVals = chartData.map(d => d.M).filter(v => v != null);
  const mMax = mVals.length ? Math.max(...mVals) : null;
  const mGain = mVals.length >= 2 ? mVals[mVals.length - 1] - mVals[0] : null;
  // Whether this exercise has ANY usable 1RM point at all — decides
  // whether the M1RM line (and its legend entry) renders. Without this, a
  // kettlebell exercise (weight logged, reps never) would still reserve a
  // legend slot for a line that draws nothing.
  const hasM1RM = chartData.some(d => d.M1RM != null);
  // New look only, display-only: the highest estimated 1RM among the
  // chart's own points (decision PR 2), and the viewed week's label for
  // the dashed reference line when that week is on the chart.
  const m1rmMax = hasM1RM ? Math.max(...chartData.map(d => d.M1RM).filter(v => v != null)) : null;
  const label = chartLabel(currentWeek);
  const currentLabel = chartData.some(d => d.week === label) ? label : null;
  return { chartData, mMax, mGain, hasM1RM, m1rmMax, currentLabel };
}

function SnelProgressie({ theme, open, onToggle, selEx, exercises, onSelect, chartData, mMax, mGain, m1rmMax, hasM1RM, currentLabel }) {
  return (
    <section style={{ background: theme.card, border: `1px solid ${open ? theme.line2 : theme.cardBorder}`, borderRadius: 16, display: "flex", flexDirection: "column", fontFamily: theme.fontBody, color: theme.text }}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open ? "true" : "false"}
        style={{ minHeight: 56, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 14px", border: "none", background: "transparent", color: theme.text, cursor: "pointer" }}
      >
        <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <SnelIcon kind="trend" color={theme.accent} />
          <span style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 20, textTransform: "uppercase", letterSpacing: 0.4, whiteSpace: "nowrap" }}>Progressie</span>
        </span>
        <span style={{ display: "flex", transform: open ? "rotate(180deg)" : "rotate(0)", transition: "transform 0.2s" }}>
          <SnelIcon kind="chevron" color={open ? theme.accent : theme.muted} size={18} strokeWidth={2.4} />
        </span>
      </button>
      {open && (
        <div style={{ padding: "0 12px 14px", display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ position: "relative" }}>
            <select
              aria-label="Oefening"
              value={selEx}
              onChange={e => onSelect(e.target.value)}
              style={{ width: "100%", height: 46, boxSizing: "border-box", appearance: "none", WebkitAppearance: "none", padding: "0 40px 0 14px", borderRadius: 12, border: `1px solid ${theme.line2}`, background: theme.bg, color: theme.text, fontFamily: theme.fontBody, fontSize: 16, fontWeight: 600, outline: "none", cursor: "pointer" }}
            >
              {exercises.map(ex => <option key={ex} value={ex}>{ex}</option>)}
            </select>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill={theme.accent} style={{ position: "absolute", right: 14, top: 15, pointerEvents: "none" }}><path d="M5 8h14l-7 9z" /></svg>
          </div>
          <SnelProgressieBody theme={theme} chartData={chartData} mMax={mMax} mGain={mGain} m1rmMax={m1rmMax} hasM1RM={hasM1RM} currentLabel={currentLabel} />
        </div>
      )}
    </section>
  );
}

// Stats row (MAX GEWICHT + change, 1RM), chart and legend of the new-look
// Progressie. Rendered by SnelProgressie (the card) and SnelChartSheet (the
// sheet opened from the log panel), both with progressieData() output.
function SnelProgressieBody({ theme, chartData, mMax, mGain, m1rmMax, hasM1RM, currentLabel }) {
  const statLabel = { fontFamily: theme.fontHead, fontWeight: 600, fontSize: 13, letterSpacing: 1.5, textTransform: "uppercase", color: theme.muted };
  return (
    <>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, padding: "0 4px" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={statLabel}>Max gewicht</span>
          <span style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
            <span style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 34, lineHeight: 1, color: theme.accent }}>{mMax != null ? `${mMax} kg` : "—"}</span>
            {mGain != null && (
              <span style={{ fontFamily: theme.fontHead, fontWeight: 700, fontSize: 16, color: mGain > 0 ? theme.gain : theme.muted }}>{mGain > 0 ? `+${mGain} kg` : `${mGain} kg`}</span>
            )}
          </span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
          <span style={statLabel}>1RM</span>
          <span style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 22, lineHeight: 1, color: theme.oneRm }}>{m1rmMax != null ? `${formatNl(m1rmMax)} kg` : "—"}</span>
        </div>
      </div>
      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={chartData} margin={{ top: 8, right: 16, left: -18, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={theme.line} />
          <XAxis dataKey="week" interval={5} tick={{ fontSize: 11, fill: theme.muted }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 11, fill: theme.muted }} axisLine={false} tickLine={false} />
          {currentLabel && <ReferenceLine x={currentLabel} stroke={theme.phaseFuture} strokeDasharray="3 3" />}
          <Tooltip content={<CustomTooltip theme={theme} />} cursor={{ stroke: theme.line2 }} />
          <Line type="monotone" dataKey="M" name="gewicht" stroke={theme.accent} strokeWidth={2.5} dot={{ fill: theme.accent, stroke: theme.card, strokeWidth: 1.5, r: 4 }} activeDot={{ r: 6 }} connectNulls />
          {hasM1RM && (
            <Line type="monotone" dataKey="M1RM" name="1RM" stroke={theme.oneRm} strokeWidth={2.5} dot={{ fill: theme.oneRm, stroke: "none", r: 3.5 }} activeDot={{ r: 5, fill: theme.oneRm }} connectNulls />
          )}
        </LineChart>
      </ResponsiveContainer>
      <div style={{ display: "flex", justifyContent: "center", gap: 18, fontSize: 13, color: theme.text2 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 14, height: 3, borderRadius: 2, background: theme.accent }} />gewicht</span>
        {hasM1RM && <span style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 14, height: 3, borderRadius: 2, background: theme.oneRm }} />1RM</span>}
      </div>
    </>
  );
}

const KB_EXERCISES = [
  "KB Alternating March", "KB Around the World", "KB Bent Over Row",
  "KB Bottoms-Up Press", "KB Clean & Press", "KB Farmer's Carry",
  "KB Figure 8", "KB Floor Press", "KB Goblet Squat", "KB Good Morning",
  "KB Halo", "KB High Pull", "KB Jump Squat", "KB Lateral Lunge",
  "KB Overhead Carry", "KB Renegade Row", "KB Single Arm Push Press",
  "KB Single Arm Swing", "KB Single Leg Deadlift", "KB Snatch",
  "KB Step-Up", "KB Suitcase Carry", "KB Suitcase Deadlift",
  "KB Sumo Deadlift", "KB Swing", "KB Swing (één arm)",
  "KB Thruster", "KB Turkish Get-Up", "KB Windmill", "KB Wood Chop",
];

// Bumped from v6: v6's cached weeks have no `jaar`/`yw` (ISO year, year-
// week key), so a stale v6 cache would key every lookup on undefined until
// the fresh fetch lands. See the mount effect below for the matching v6
// cleanup (mirrors the v2-v5 ones).
const SCHEMA_CACHE_KEY = "cached_schema_v7";

// Fallback naam/emoji for a "special activity" day (Power Hour, Boksen,
// Zwemmen) when an override doesn't supply its own — mirrors the
// isTraining/isRust fallback branches below.
function specialActivityDefaults(type) {
  if (type === "boksen") return { naam: "Boksen", emoji: "🥊" };
  if (type === "zwemmen") return { naam: "Zwemmen", emoji: "🏊" };
  return { naam: "Power Hour", emoji: "🕐" };
}

// ---- Swim log (cardio_log, type 'zwemmen') ----
// The swim card logs minutes and metres. cardio_log stores duur_min
// numeric(5,1) NOT NULL, CHECK > 0, and afstand_km numeric(6,3); the app's
// RLS policy only lets it see and write rows with type = 'zwemmen'. One swim
// row per date, guarded by the partial unique index
// cardio_log_zwemmen_datum_uniq (datum) WHERE type = 'zwemmen'.
const SWIM_COLUMNS = "id, datum, duur_min, afstand_km";
const SWIM_MAX_MIN = 9999.9;   // numeric(5,1)
const SWIM_MAX_M = 999999;     // numeric(6,3) km

// Minutes as typed: comma or dot as decimal separator (the Android decimal
// keyboard shows a comma). Returns null for empty or <= 0, NaN for text
// that isn't a number, else the value rounded to 0.1 (the column's scale).
function parseSwimMinutes(raw) {
  const t = String(raw ?? "").trim().replace(",", ".");
  if (t === "") return null;
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(t)) return NaN;
  const n = Math.round(Number(t) * 10) / 10;
  if (n <= 0) return null;
  return n > SWIM_MAX_MIN ? NaN : n;
}

// Metres as typed: whole metres only. null for empty or 0, NaN otherwise.
function parseSwimMetres(raw) {
  const t = String(raw ?? "").trim();
  if (t === "") return null;
  if (!/^\d+$/.test(t)) return NaN;
  const n = Number(t);
  if (n === 0) return null;
  return n > SWIM_MAX_M ? NaN : n;
}

// What a draft {min, m} means for the database:
//   { kind: "save", duur_min, afstand_km } | { kind: "clear" }
//   | { kind: "needsMinutes" } (metres without minutes: duur_min is NOT NULL)
//   | { kind: "invalid" }
function swimAction(draft) {
  const min = parseSwimMinutes(draft.min);
  const m = parseSwimMetres(draft.m);
  if (Number.isNaN(min) || Number.isNaN(m)) return { kind: "invalid" };
  if (min == null) return m == null ? { kind: "clear" } : { kind: "needsMinutes" };
  return { kind: "save", duur_min: min, afstand_km: m == null ? null : m / 1000 };
}

function swimRowMetres(row) {
  return row?.afstand_km == null ? null : Math.round(Number(row.afstand_km) * 1000);
}

function formatSwimMinutes(n) {
  return String(Number(n)).replace(".", ",");
}

// Input strings for a stored row (empty strings when there is none).
function swimInputs(row) {
  if (!row) return { min: "", m: "" };
  const metres = swimRowMetres(row);
  return { min: formatSwimMinutes(row.duur_min), m: metres == null ? "" : String(metres) };
}

// "25 min · 500 m" for the summary sheet; "25 min" without a distance.
function formatSwimLine(row) {
  if (!row) return null;
  const metres = swimRowMetres(row);
  return `${formatSwimMinutes(row.duur_min)} min${metres == null ? "" : ` · ${metres} m`}`;
}

const PAGE_SIZE = 1000;

// PostgREST caps a single response at 1000 rows by default. The exercises
// table crossed that threshold today (two inserts: a 9-row mobility batch
// plus a full new 10-week/500-row block) — a single
// .select("*").order("volgorde") call started silently truncating at a
// global volgorde cutoff, dropping whichever categories a day's authoring
// convention puts at a higher volgorde (kettlebell/core, on every day)
// regardless of which day was being viewed. Paginate explicitly so this
// can't silently recur as more blocks get added.
//
// .order("volgorde") alone is NOT a stable sort for paging: volgorde is
// per-day, not globally unique (every day has its own 1, 2, 3...), and
// Postgres gives no guaranteed tie-break order between separate requests —
// without a unique tiebreaker, rows with equal volgorde could silently
// overlap across pages (duplicated) or fall in the gap between pages
// (skipped), depending on how Postgres happens to order ties each time.
// `.order("id")` as a second sort key makes the ordering total and
// deterministic across all page requests.
//
// weights and completed_exercises (fetchUserData, below) are paged the
// same way — they reach 1000 rows around summer 2027. Their order ends in a
// unique tail too: weights (jaar, week, id); completed_exercises has no id,
// so its whole unique key (jaar, week, day, exercise).
async function fetchAllRows(table, orderColumns) {
  const rows = [];
  let from = 0;
  while (true) {
    let query = supabase.from(table).select("*");
    for (const column of orderColumns) query = query.order(column);
    const { data, error } = await query.range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return rows;
}

function buildWeeks(schemas, schemaDays, exercises, weekOverrides = [], schemaWeeks = []) {
  const allWeeks = [];
  for (const s of schemas) {
    // "calWeek__dagVolgorde" -> full override row for this schema
    const overrideMap = {};
    for (const o of weekOverrides) {
      if (o.schema_id === s.id) overrideMap[`${o.week_nummer}__${o.dag_nummer}`] = o;
    }
    const numWeeks = s.eind_week - s.start_week + 1;
    const schDays = schemaDays
      .filter(sd => sd.schema_id === s.id)
      .sort((a, b) => a.dag_volgorde - b.dag_volgorde);
    for (let relWeek = 1; relWeek <= numWeeks; relWeek++) {
      const calWeek = s.start_week + relWeek - 1;
      // Phase label comes from the schema_weeks table (one row per relative
      // week per schema). Fallback to the old hardcoded rule for any week
      // with no row — a future block before schema entry adds its rows, or a
      // data gap — so an unpopulated schema renders exactly as it does today.
      const phaseRow = schemaWeeks.find(sw => sw.schema_id === s.id && sw.week_nummer === relWeek);
      const phase = phaseRow?.phase ?? (relWeek <= 3 ? "Opbouw" : "Nieuwe Prikkel");
      const days = schDays.map(sd => {
        const ov = overrideMap[`${calWeek}__${sd.dag_volgorde}`];
        const effectiveType = ov?.dag_van_week || sd.type || "training";
        const isTraining = effectiveType === "training";
        const isSpecialActivity = isSpecialActivityType(effectiveType);
        // For training overrides with a naam, source exercises/colours from the matching schema_day
        const sourceSd = (ov && isTraining && ov.naam)
          ? (schDays.find(d => d.spiergroep_naam === ov.naam && d.type === "training") || sd)
          : sd;
        const base = {
          dayId: sd.id,
          dag_nummer: isTraining ? sourceSd.dag_nummer : null,
          type: effectiveType,
          dag_label: sd.dag_label,
          dag_volgorde: sd.dag_volgorde,
          emoji: ov ? (ov.emoji || (isSpecialActivity ? specialActivityDefaults(effectiveType).emoji : isTraining ? (sourceSd.type === "training" ? sourceSd.emoji : "🏋️") : "🏖️")) : sd.emoji,
          naam: ov ? (ov.naam || (isSpecialActivity ? specialActivityDefaults(effectiveType).naam : isTraining ? (sourceSd.type === "training" ? sourceSd.spiergroep_naam : "Training") : "Vrije dag")) : sd.spiergroep_naam,
          kleur: isTraining ? sourceSd.kleur : null,
        };
        if (!isTraining) return base;
        const dayExs = exercises.filter(e => e.schema_day_id === sourceSd.id && e.week_nummer === relWeek);
        const toEx = (e) => ({
          name: e.naam,
          sets: e.sets || "",
          note: e.note || "",
          // Separate from `note`: note is superset grouping ("Superset 1"/
          // "Superset 2") or empty for schema 2, while weight_hint carries
          // the "+gewicht" / "+gewicht piek" text — these used to be the
          // same overloaded `note` column, split into two columns so
          // grouping and hint display don't collide.
          weight_hint: e.weight_hint || "",
          // Prescribed rep count, backfilled from `sets` (e.g. "3x8") for
          // clean rep-based exercises only — null for HIIT/time/distance
          // rows, where a reps prefill wouldn't mean anything. Used only
          // to prefill the reps control; the logged reps value itself
          // lives on `weights.reps`, fetched separately. See
          // parsePrescribedReps for the "N-M" range case (week 41+).
          reps: parsePrescribedReps(e.reps),
          ...(e.optioneel ? { optional: true } : {}),
          ...(e.hiit_work != null ? { hiitInterval: { work: e.hiit_work, rest: e.hiit_rest } } : {}),
        });
        const barEx = dayExs.find(e => e.categorie === "barbell");
        return {
          ...base,
          barbell: barEx ? toEx(barEx) : { name: "", sets: "", note: "", weight_hint: "", reps: null },
          spiergroep: dayExs.filter(e => e.categorie === "spiergroep").map(toEx),
          kettlebell: dayExs.filter(e => e.categorie === "kettlebell").map(toEx),
          core: dayExs.filter(e => e.categorie === "core").map(toEx),
          mobility: dayExs.filter(e => e.categorie === "mobility").map(toEx),
        };
      });
      allWeeks.push({ week: calWeek, jaar: s.jaar, yw: ywOf(s.jaar, calWeek), label: `Week ${calWeek}`, phase, schemaId: s.id, startWeek: s.start_week, eindWeek: s.eind_week, days });
    }
  }
  // (jaar, week) order across schemas and years; a schema lies within one
  // ISO year, so yw order is the calendar order.
  return allWeeks.sort((a, b) => a.yw - b.yw);
}

// Where the app opens: today's ISO week of today's ISO year (Amsterdam
// days, from the helper — on 1-3 Jan 2027 that is still 2026-W53). A gap
// week with no schema opens the nearest earlier week of the same year,
// else that year's first week. A year with no schema at all opens the
// latest year that has one, on its last week — viewYear then differs from
// the current ISO year, so it is shown read-only as archive.
function initialView(allWeeks, today = currentIsoWeek()) {
  const indexed = allWeeks.map((w, index) => ({ w, index }));
  const thisYear = indexed.filter(({ w }) => w.jaar === today.isoYear);
  if (thisYear.length === 0) {
    if (indexed.length === 0) return { index: 0, viewYear: today.isoYear };
    const latest = Math.max(...allWeeks.map(w => w.jaar));
    return { index: indexed.filter(({ w }) => w.jaar === latest).at(-1).index, viewYear: latest };
  }
  const exact = thisYear.find(({ w }) => w.week === today.isoWeek);
  const earlier = thisYear.filter(({ w }) => w.week < today.isoWeek);
  const pick = exact ?? earlier.at(-1) ?? thisYear[0];
  return { index: pick.index, viewYear: today.isoYear };
}

export default function FitnessSchema() {
  const [selectedWeek, setSelectedWeek] = useState(0);
  const [selectedDay, setSelectedDay] = useState(() => {
    const saved = localStorage.getItem("selectedDay");
    if (saved !== null) { const n = Number(saved); if (n >= 0 && n <= 6) return n; }
    return currentIsoWeek().weekday - 1; // Mon=0, Sun=6 (Amsterdam)
  });
  // The ISO year whose weeks the selector shows. Set at mount by
  // initialView (the current ISO year, or the latest year with schemas when
  // the current one has none) and by the year sheet. Never persisted: the
  // app always reopens in the current ISO year. Any other year is the
  // read-only archive.
  const [viewYear, setViewYear] = useState(() => currentIsoWeek().isoYear);
  const [yearSheetOpen, setYearSheetOpen] = useState(false);
  const [schemaGen, setSchemaGen] = useState(0);
  const [weights, setWeights] = useState({});
  const [savedIndicators, setSavedIndicators] = useState({});
  const saveTimers = useRef({});
  const [activeTimer, setActiveTimer] = useState(null);
  const [activeSection, setActiveSection] = useState(null);
  const [timerLocked, setTimerLocked] = useState(false);
  const bbTimerRef = useRef(null);
  const bbLongPressed = useRef(false);
  const bbStartPos = useRef({ x: 0, y: 0 });
  const weekButtonRefs = useRef([]);
  // "Snel" redesign flag (src/redesign.js). Toggled by tapping the week
  // title 5 times within 3 seconds; the only UI for it is the toast.
  const [snel, setSnel] = useState(readRedesignFlag);
  const [toast, setToast] = useState(null);
  const titleTaps = useRef([]);
  const toastTimer = useRef(null);
  const handleTitleTap = () => {
    const now = Date.now();
    titleTaps.current = [...titleTaps.current.filter(t => now - t < 3000), now];
    if (titleTaps.current.length < 5) return;
    titleTaps.current = [];
    const next = !snel;
    writeRedesignFlag(next);
    setSnel(next);
    clearTimeout(toastTimer.current);
    setToast(next ? "Nieuwe stijl aan" : "Nieuwe stijl uit");
    toastTimer.current = setTimeout(() => setToast(null), 1800);
  };

  const onTimerStop = () => {
    setActiveTimer(null);
    setActiveSection(null);
    setTimerLocked(false);
  };

  const { timeLeft, running, start, pause, reset, restart } = useTimer(120, { onComplete: () => {}, onStop: onTimerStop });
  const [expandedExercise, setExpandedExercise] = useState(null);
  const [completedDays, setCompletedDays] = useState(new Set());
  const [completedExercises, setCompletedExercises] = useState(new Set());
  const [swaps, setSwaps] = useState({});
  const [swapModal, setSwapModal] = useState(null);
  const [dayScores, setDayScores] = useState({});
  const [scorePrompt, setScorePrompt] = useState(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  // Swim log (cardio_log, type 'zwemmen'): stored rows keyed on datum, plus
  // the strings being edited on the swim card (absent = show the stored
  // row). Refs mirror both so a debounced/queued write reads current values.
  const [swimLogs, setSwimLogsState] = useState({});
  const [swimDrafts, setSwimDrafts] = useState({});
  const swimLogsRef = useRef({});
  const swimQueue = useRef({});
  const setSwimLogs = (updater) => {
    const next = typeof updater === "function" ? updater(swimLogsRef.current) : updater;
    swimLogsRef.current = next;
    setSwimLogsState(next);
  };
  const [progressieOpen, setProgressieOpen] = useState(false);
  const [progressieExercise, setProgressieExercise] = useState(null);
  // New look: the exercise (name string) whose progression sheet is open,
  // opened from the log panel's chart button. Separate from the Progressie
  // card's own choice (progressieExercise).
  const [chartSheetEx, setChartSheetEx] = useState(null);
  const [schema, setSchema] = useState(null);
  const [schemaLoading, setSchemaLoading] = useState(true);
  const [schemaOffline, setSchemaOffline] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [pullY, setPullY] = useState(0);
  const pullStartY = useRef(null);
  const rawPullDist = useRef(0);

  const fetchSchemaData = async () => {
    const [{ data: schemas }, { data: schemaDays }, exercises, { data: weekOverrides }, { data: restDayGoals }, { data: schemaWeeks }] = await Promise.all([
      supabase.from("schemas").select("*").order("jaar").order("start_week"),
      supabase.from("schema_days").select("*"),
      fetchAllRows("exercises", ["volgorde", "id"]),
      supabase.from("week_overrides").select("*"),
      supabase.from("rest_day_goals").select("*"),
      supabase.from("schema_weeks").select("*"),
    ]);
    if (!schemas || !schemaDays || !exercises) throw new Error("empty");
    // schemaWeeks deliberately absent from the guard above: a missing or
    // empty schema_weeks must not brick the app — buildWeeks falls back to
    // the old rule per week when a row is absent.
    return {
      weeks: buildWeeks(schemas, schemaDays, exercises, weekOverrides || [], schemaWeeks || []),
      restDayGoals: restDayGoals || [],
    };
  };

  const fetchUserData = async () => {
    // Paged fetches resolve to the same { data } shape as a single request,
    // so one failing table still leaves the others' state untouched.
    const paged = (table, order) => fetchAllRows(table, order).then(data => ({ data }), error => ({ data: null, error }));
    const [wRes, cdRes, ceRes, swRes, dsRes, clRes] = await Promise.all([
      paged("weights", ["jaar", "week", "id"]),
      supabase.from("completed_days").select("*"),
      paged("completed_exercises", ["jaar", "week", "day", "exercise"]),
      supabase.from("exercise_swaps").select("*"),
      supabase.from("day_scores").select("*"),
      supabase.from("cardio_log").select(SWIM_COLUMNS).eq("type", "zwemmen"),
    ]);
    if (wRes.data) {
      const map = {};
      for (const row of wRes.data) {
        const k = wKey(row.exercise, ywOf(row.jaar, row.week));
        if (!map[k]) map[k] = { M: "", Z: "" };
        map[k][row.person] = row.weight ?? "";
        map[k][`reps${row.person}`] = row.reps ?? "";
        // A week property, so M and Z rows agree. No field = not deload.
        map[k].deload ||= row.deload === true;
      }
      setWeights(map);
    }
    if (cdRes.data) setCompletedDays(new Set(cdRes.data.map(r => dKey(ywOf(r.jaar, r.week), r.day))));
    if (ceRes.data) setCompletedExercises(new Set(ceRes.data.map(r => eKey(r.exercise, ywOf(r.jaar, r.week), r.day))));
    if (swRes.data) {
      const map = {};
      for (const row of swRes.data) map[sKey(row.original_exercise, ywOf(row.jaar, row.week), row.day)] = row.new_exercise;
      setSwaps(map);
    }
    if (dsRes.data) {
      const map = {};
      for (const row of dsRes.data) map[row.datum] = { training: row.score_training, motivatie: row.score_motivatie };
      setDayScores(map);
    }
    if (clRes.data) {
      const map = {};
      for (const row of clRes.data) map[row.datum] = row;
      swimLogsRef.current = map;
      setSwimLogsState(map);
    } else if (clRes.error) {
      console.error("[cardio_log fetch error]", clRes.error);
    }
  };

  const refreshAll = async () => {
    try {
      const { weeks: allWeeks, restDayGoals } = await fetchSchemaData();
      localStorage.setItem(SCHEMA_CACHE_KEY, JSON.stringify({ weeks: allWeeks, restDayGoals }));
      setSchema({ weeks: allWeeks, restDayGoals });
      setSchemaGen(g => g + 1);
      setSchemaOffline(false);
    } catch {
      setSchemaOffline(true);
    }
    try { await fetchUserData(); } catch {}
  };

  useEffect(() => {
    // v2 -> v3: v2's cached JSON predates the exercises.weight_hint column,
    // so a stale v2 cache would keep serving schema data with no hints even
    // after the fresh fetch below lands. Removing it (rather than just
    // moving on to a new key) also stops it lingering in localStorage
    // forever for users who never hit a cache-miss code path again.
    try { localStorage.removeItem("cached_schema_v2"); } catch {}
    // v3 -> v4: v3's cached JSON still carries "Cardio Fitness" naam/emoji/
    // type from before the Power Hour rename + Boksen addition — same
    // stale-cache reasoning as the v2 cleanup above.
    try { localStorage.removeItem("cached_schema_v3"); } catch {}
    // v4 -> v5: v4's cached JSON carries `phase` from the old hardcoded
    // relWeek rule (deload week baked in as "Opbouw"); phase now comes from
    // the schema_weeks table — same stale-cache reasoning.
    try { localStorage.removeItem("cached_schema_v4"); } catch {}
    // v5 -> v6: v5's cached JSON has no `mobility` field on training-day
    // objects — same stale-cache reasoning as every bump above.
    try { localStorage.removeItem("cached_schema_v5"); } catch { /* localStorage unavailable */ }
    // v6 -> v7: v6's cached weeks have no `jaar`/`yw` — same stale-cache
    // reasoning as every bump above.
    try { localStorage.removeItem("cached_schema_v6"); } catch { /* localStorage unavailable */ }

    let hasCache = false;
    // True when the cache opened the "no schema this ISO year" archive
    // fallback: the fresh fetch may carry the new year's schema, so the
    // view is chosen again then.
    let cacheFellBack = false;
    try {
      const raw = localStorage.getItem(SCHEMA_CACHE_KEY);
      if (raw) {
        const { weeks, restDayGoals } = JSON.parse(raw);
        if (weeks?.length) {
          setSchema({ weeks, restDayGoals: restDayGoals || [] });
          const view = initialView(weeks);
          setSelectedWeek(view.index);
          setViewYear(view.viewYear);
          cacheFellBack = view.viewYear !== currentIsoWeek().isoYear;
          setSchemaLoading(false);
          hasCache = true;
        }
      }
    } catch {}

    fetchSchemaData()
      .then(({ weeks: allWeeks, restDayGoals }) => {
        localStorage.setItem(SCHEMA_CACHE_KEY, JSON.stringify({ weeks: allWeeks, restDayGoals }));
        setSchema({ weeks: allWeeks, restDayGoals });
        if (!hasCache || cacheFellBack) {
          const view = initialView(allWeeks);
          setSelectedWeek(view.index);
          setViewYear(view.viewYear);
        }
        setSchemaOffline(false);
        setSchemaLoading(false);
      })
      .catch(() => {
        if (!hasCache) setSchemaLoading(false);
        else setSchemaOffline(true);
      });

    fetchUserData().catch(() => {});
  }, []);

  useEffect(() => {
    // `current` turns false when this effect is superseded, so a callback
    // from an earlier render never scrolls. On a cold start the first
    // render is the loading screen (selectedWeek still 0); since the dark
    // loading screen (PR 5a) uses Barlow, its fonts.ready callback resolved
    // only after the real render and scrolled the tabs back to the first
    // week (Week 23).
    let current = true;
    const centre = (behavior) => {
      if (current) weekButtonRefs.current[selectedWeek]?.scrollIntoView({ behavior, inline: "center", block: "nearest" });
    };
    centre("smooth");
    // Redesign: the Barlow fonts can finish loading after this first
    // centring and widen every tab, which slides the current week off
    // centre — centre again once they're in. Instant, so it never competes
    // with a smooth scroll still in flight (two overlapping smooth scrolls
    // can end at the wrong tab in Chromium).
    if (snel) document.fonts?.ready.then(() => centre("auto"));
    return () => { current = false; };
  }, [selectedWeek, snel]);

  const handlePullStart = (e) => {
    if (window.scrollY === 0 && !refreshing && e.touches?.length) {
      pullStartY.current = e.touches[0].clientY;
      rawPullDist.current = 0;
    }
  };

  const handlePullMove = (e) => {
    if (pullStartY.current === null) return;
    const dy = e.touches[0].clientY - pullStartY.current;
    if (dy <= 0) { pullStartY.current = null; setPullY(0); return; }
    rawPullDist.current = dy;
    setPullY(dy);
  };

  const handlePullEnd = async () => {
    if (pullStartY.current === null) return;
    const dist = rawPullDist.current;
    pullStartY.current = null;
    rawPullDist.current = 0;
    setPullY(0);
    if (dist < 260) return;
    setRefreshing(true);
    // If a new SW is waiting (new Vercel deployment), activate it then reload to get fresh JS.
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
          reg.update(); // non-blocking; if new SW installs + skipWaiting fires, controllerchange → reload
        }
      } catch (_) {}
    }
    await refreshAll();
    setRefreshing(false);
  };

  useEffect(() => { localStorage.setItem("selectedDay", selectedDay); }, [selectedDay]);

  // Page background behind the app (overscroll, the frame before React
  // renders): index.html sets it to SNEL.bg before the bundle runs when the
  // new look is on; this keeps it in step with the 5-tap toggle. Off = no
  // inline style, as before PR 5a.
  useEffect(() => {
    document.documentElement.style.background = snel ? SNEL.bg : "";
  }, [snel]);

  // The flag is read in useState's initializer, so it is already known in
  // this first render; the archive isn't (no schema yet), but the loading
  // screen has no accent, so plain SNEL is right for both.
  if (schemaLoading) return snel ? (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: SNEL.bg, fontFamily: SNEL.fontBody, fontWeight: 500, color: SNEL.muted, fontSize: 15 }}>
      Schema laden…
    </div>
  ) : (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#f8f7f4", fontFamily: "sans-serif", color: "#888", fontSize: 16 }}>
      Schema laden…
    </div>
  );

  const today = currentIsoWeek();
  // Viewing any year other than today's ISO year (on 1-3 Jan 2027 that is
  // still 2026) is the archive: grey header, every write path a no-op.
  const readOnly = viewYear !== today.isoYear;
  const brandColor = readOnly ? "#64748b" : "#f37121";
  const theme = themeFor(snel, readOnly);
  // The day tile whose date is today: today's ISO year and ISO week, and
  // its ISO weekday (dag_volgorde, 1 = Mon, the value dateForDay uses;
  // overrides keep it). Every other week shows no today dot.
  const isTodayTile = (w, d) => w.jaar === today.isoYear && w.week === today.isoWeek && d.dag_volgorde === today.weekday;
  const week = schema.weeks[selectedWeek];
  const schemaYears = [...new Set(schema.weeks.map(w => w.jaar))].sort((a, b) => b - a);
  const currentYearHasSchema = schemaYears.includes(today.isoYear);
  // Switches the selector to another year: today's week (or initialView's
  // fallback) for the current year, the year's last week for an archive year.
  const switchYear = (jaar) => {
    closeAndSave();
    setSummaryOpen(false);
    setYearSheetOpen(false);
    const idx = jaar === today.isoYear
      ? initialView(schema.weeks, today).index
      : schema.weeks.findLastIndex(w => w.jaar === jaar);
    if (idx >= 0) setSelectedWeek(idx);
    setViewYear(jaar);
  };
  const day = week.days[selectedDay] ?? week.days.find(d => d.type === "training") ?? week.days[0];
  const colors = day.dag_nummer
    ? {
        ...dayColors[day.dag_nummer],
        accent: day.kleur || dayColors[day.dag_nummer].accent,
        light:  dayColors[day.dag_nummer].light,
      }
    : { bg: "#f1f5f9", accent: "#94a3b8", light: "#e2e8f0" };
  const phase = phaseColors[week.phase] || phaseColorFallback;
  // Day banner (new look only): the selected day's art, or null.
  const dayArt = theme ? dayArtFor(day) : null;
  const showDayBanner = Boolean(theme) && (dayArt != null || BANNER_WITHOUT_ART === "plain");
  // Redesign block colours (spec "Day colour", items 5-9): mobility always
  // teal, kettlebell (and schema 1's barbell card) always accent, every
  // other block the selected day's schema_days.kleur lightened for dark.
  // null with the flag off; the old look keeps its own colours.
  const blockColor = theme
    ? { mobility: theme.mobility, day: dayColorOnDark(day.kleur), accent: theme.accent }
    : null;

  // Swap alternatives for core exercises — derived from every core exercise
  // programmed across the schemas (same flatMap the Progressie chart uses),
  // not a hand-curated list like KB_EXERCISES. Core has no single-equipment
  // constraint: anything ever programmed is doable at the gym, so there is
  // nothing to curate out. Zero-maintenance: a new block's core exercises
  // join the swap options automatically.
  const CORE_EXERCISES = [...new Set(
    (schema.weeks || []).flatMap(w => w.days.filter(d => d.type === "training").flatMap(d => d.core.map(e => e.name)))
  )].sort();

  // Prescribed reps per (exercise, week), parsed from `exercises.sets` at
  // backfill time and carried through toEx() as `reps` — null wherever
  // `sets` isn't a clean rep count (HIIT/time/distance). Keyed the same
  // way as `weights` so a lookup is a single wKey() away. Plain const, not
  // memoized — recomputed every render same as CORE_EXERCISES above; this
  // is after the schemaLoading early return, so a hook here would run
  // conditionally.
  const personalRecords = buildPersonalRecords(weights);
  // New look: exercise names with at least one row in `weights` (M or Z,
  // any week/year) — only those get the log panel's chart button.
  const namesWithWeights = new Set();
  for (const [k, e] of Object.entries(weights)) {
    if ((e?.M !== "" && e?.M != null) || (e?.Z !== "" && e?.Z != null)) namesWithWeights.add(k.slice(0, k.lastIndexOf("__")));
  }
  const openChartFor = (name) => (theme && namesWithWeights.has(name) ? () => setChartSheetEx(name) : undefined);
  const prescribedReps = {};
  for (const w of schema.weeks) {
    for (const d of w.days) {
      if (d.type !== "training") continue;
      for (const ex of [d.barbell, ...d.spiergroep, ...d.kettlebell, ...d.core]) {
        if (ex?.name && ex.reps != null) prescribedReps[wKey(ex.name, w.yw)] = ex.reps;
      }
    }
  }

  // The reps value a save (or the panel's own display) should use: what
  // was actually logged this week, falling back to the schema's
  // prescribed number when nothing has been touched yet. This is what
  // makes "hit exactly what's prescribed" require no extra action — the
  // prefill rides along into the save the moment a weight is entered,
  // even if the reps control itself was never tapped. Once ± is tapped
  // once, `weights[k].reps<person>` becomes a real value and this stops
  // falling back, the same "touched vs untouched" signal weight already
  // uses.
  const effectiveReps = (exercise, yw, person) => {
    const val = weights[wKey(exercise, yw)]?.[`reps${person}`];
    if (val !== "" && val != null) return val;
    const prescribed = prescribedReps[wKey(exercise, yw)];
    return prescribed != null ? prescribed : "";
  };

  // An empty weight means "clear this measurement" — deletes the row
  // outright, rather than the old silent no-op (which only ever cleared
  // local state, never the database; see CLAUDE.md "Reps logging" for the
  // history). No saved-indicator flash for a delete: that checkmark means
  // "your number was saved," and there's no number to confirm here.
  //
  // Every write in this file sends `jaar` explicitly (the column has no
  // DEFAULT), and every upsert's onConflict names the jaar-including unique
  // constraint exactly — PostgREST needs that match. Every write is also a
  // no-op in the read-only archive (readOnly).
  const saveMeasurement = (exercise, yw, person, weightValue, repsValue) => {
    if (readOnly) return;
    const { jaar, week: weekNr } = splitYw(yw);
    if (weightValue === "" || weightValue === null || weightValue === undefined) {
      supabase.from("weights")
        .delete()
        .eq("exercise", exercise)
        .eq("jaar", jaar)
        .eq("week", weekNr)
        .eq("person", person)
        .then(({ error }) => { if (error) console.error("[saveMeasurement delete error]", error); });
      return;
    }
    const reps = (repsValue === "" || repsValue === null || repsValue === undefined) ? null : Number(repsValue);
    supabase.from("weights").upsert(
      { exercise, jaar, week: weekNr, person, weight: Number(weightValue), reps, deload: isDeloadWeek(yw, schema.weeks) },
      { onConflict: "exercise,jaar,week,person" }
    ).then(({ error }) => {
      if (error) { console.error("[saveMeasurement error]", error); return; }
      const indicatorKey = `${exercise}__${yw}__${person}`;
      setSavedIndicators((prev) => ({ ...prev, [indicatorKey]: true }));
      setTimeout(() => setSavedIndicators((prev) => {
        const next = { ...prev }; delete next[indicatorKey]; return next;
      }), 1500);
    });
  };

  // Only acts on a person whose debounce timer is still pending (not yet
  // fired) — i.e. an edit actually happened since the last save and hasn't
  // reached the database yet. Without this gate, every close of a panel
  // that was merely viewed (never edited) would re-send its already-saved
  // value, and — once empty weight meant delete — would fire a needless
  // delete for every exercise that simply happens to be unlogged. The
  // timer's presence is the one signal that distinguishes "just edited"
  // from "already matches the database, nothing to do."
  const flushSave = (exerciseName, yw) => {
    const k = wKey(exerciseName, yw);
    const w = weights[k] || {};
    const pending = {};
    ["M", "Z"].forEach((person) => {
      const timerKey = `${exerciseName}__${yw}__${person}`;
      if (saveTimers.current[timerKey]) {
        pending[person] = true;
        clearTimeout(saveTimers.current[timerKey]);
        delete saveTimers.current[timerKey];
      }
    });
    if (!pending.M && !pending.Z) return;
    const stateUpdate = {};
    ["M", "Z"].forEach((person) => {
      if (!pending[person]) return;
      const value = person === "M" ? w.M : w.Z;
      const isClearing = value === "" || value === null || value === undefined;
      // Clearing deletes the whole row, so its reps go with it — falling
      // back to effectiveReps here (as the save path does) would leave a
      // stale reps number mirrored for a row that no longer exists.
      const reps = isClearing ? "" : effectiveReps(exerciseName, yw, person);
      stateUpdate[`reps${person}`] = reps;
      saveMeasurement(exerciseName, yw, person, value, reps);
    });
    setWeights((prev) => ({
      ...prev,
      [k]: { ...(prev[k] || { M: "", Z: "" }), ...stateUpdate },
    }));
  };

  const handleExerciseClick = (name) => {
    const yw = week.yw;
    if (expandedExercise && expandedExercise !== name) {
      flushSave(expandedExercise, yw);
    }
    setExpandedExercise((prev) => (prev === name ? null : name));
  };

  const handleWeightChange = (exercise, yw, person, value) => {
    if (readOnly) return;
    const k = wKey(exercise, yw);
    const isClearing = value === "" || value === null || value === undefined;
    // Computed once, used for both the local mirror and the save below, so
    // the two can never disagree — this is what was missing: the save used
    // to include the effective (possibly prefilled) reps value while the
    // local state update didn't, leaving weights[k].reps<person> stale
    // until the next full refetch. Clearing is its own case: the row is
    // about to be deleted entirely, so reps resets to empty rather than
    // falling back to the prescribed number — there is no row left for
    // that number to describe.
    const reps = isClearing ? "" : effectiveReps(exercise, yw, person);
    // Mirrors the deload flag saveMeasurement sends, so findPrevWeight
    // (which reads this state) skips a deload row without a restart.
    setWeights((prev) => ({
      ...prev,
      [k]: { ...(prev[k] || { M: "", Z: "" }), [person]: value, [`reps${person}`]: reps, deload: isDeloadWeek(yw, schema.weeks) },
    }));
    const timerKey = `${exercise}__${yw}__${person}`;
    clearTimeout(saveTimers.current[timerKey]);
    saveTimers.current[timerKey] = setTimeout(() => {
      delete saveTimers.current[timerKey];
      saveMeasurement(exercise, yw, person, value, reps);
    }, 500);
  };

  // Reps-only edit (± buttons). Gated on weight already being present —
  // same rule as weight itself: no weight yet means nothing to save, the
  // tap just updates the local display. Once a weight exists, this reuses
  // the same debounce timer key as handleWeightChange, so whichever call
  // (weight or reps) fires last wins — correct, since it always captures
  // the freshest value of both at the moment it's scheduled.
  const handleRepsChange = (exercise, yw, person, value) => {
    if (readOnly) return;
    const k = wKey(exercise, yw);
    const field = `reps${person}`;
    setWeights((prev) => ({
      ...prev,
      [k]: { ...(prev[k] || { M: "", Z: "" }), [field]: value },
    }));
    const weightValue = weights[k]?.[person];
    if (weightValue === "" || weightValue == null) return;
    const timerKey = `${exercise}__${yw}__${person}`;
    clearTimeout(saveTimers.current[timerKey]);
    saveTimers.current[timerKey] = setTimeout(() => {
      delete saveTimers.current[timerKey];
      saveMeasurement(exercise, yw, person, weightValue, value);
    }, 500);
  };

  const closeAndSave = () => {
    if (expandedExercise) {
      flushSave(expandedExercise, week.yw);
      setExpandedExercise(null);
    }
    flushSwim();
  };

  // ---- Swim log writes (same pattern as the weight panel) ----
  // Typing updates the draft and (re)starts a 500 ms timer; leaving the
  // day/week/year (closeAndSave) flushes a pending timer. No pending timer =
  // no write, so opening and leaving the card without typing never writes.
  // Writes per date run one after another (swimQueue), so a second edit
  // waits for the insert's id instead of inserting twice.
  const swimTimerKey = (datum) => `swim__${datum}`;

  const flashSwimSaved = (datum) => {
    const indicatorKey = swimTimerKey(datum);
    setSavedIndicators((prev) => ({ ...prev, [indicatorKey]: true }));
    setTimeout(() => setSavedIndicators((prev) => {
      const next = { ...prev }; delete next[indicatorKey]; return next;
    }), 1500);
  };

  // The draft has reached the database: show the stored row again, unless
  // the user has typed something newer in the meantime.
  const settleSwimDraft = (datum, draft) => {
    setSwimDrafts((prev) => {
      if (prev[datum] !== draft) return prev;
      const next = { ...prev }; delete next[datum]; return next;
    });
  };

  const storeSwimRow = (datum, row) => {
    setSwimLogs((prev) => ({ ...prev, [datum]: row }));
  };

  const writeSwim = async (datum, draft) => {
    const action = swimAction(draft);
    const row = swimLogsRef.current[datum];
    if (action.kind === "needsMinutes" || action.kind === "invalid") return;
    if (action.kind === "clear") {
      if (!row) { settleSwimDraft(datum, draft); return; }
      const { data, error } = await supabase.from("cardio_log")
        .delete().eq("id", row.id).eq("type", "zwemmen").select("id");
      if (error) { console.error("[swim delete error]", error); return; }
      if (!data?.length) console.error("[swim delete] no row deleted", { datum, id: row.id });
      setSwimLogs((prev) => { const next = { ...prev }; delete next[datum]; return next; });
      settleSwimDraft(datum, draft);
      return;
    }
    const values = { duur_min: action.duur_min, afstand_km: action.afstand_km };
    if (row && Number(row.duur_min) === values.duur_min && swimRowMetres(row) === (values.afstand_km == null ? null : Math.round(values.afstand_km * 1000))) {
      settleSwimDraft(datum, draft);
      return;
    }
    const update = async (id) => {
      const { data, error } = await supabase.from("cardio_log")
        .update(values).eq("id", id).eq("type", "zwemmen").select(SWIM_COLUMNS);
      if (error) { console.error("[swim update error]", error); return false; }
      if (!data?.length) { console.error("[swim update] no row updated", { datum, id }); return false; }
      storeSwimRow(datum, data[0]);
      return true;
    };
    let ok;
    if (row) {
      ok = await update(row.id);
    } else {
      const { data, error } = await supabase.from("cardio_log")
        .insert({ datum, type: "zwemmen", ...values }).select(SWIM_COLUMNS).single();
      if (error?.code === "23505") {
        // Another device (or an earlier request) already wrote this date:
        // read that row and update it instead.
        const { data: existing, error: readError } = await supabase.from("cardio_log")
          .select(SWIM_COLUMNS).eq("type", "zwemmen").eq("datum", datum).maybeSingle();
        if (readError || !existing) { console.error("[swim insert conflict]", readError || error); return; }
        ok = await update(existing.id);
      } else if (error) {
        console.error("[swim insert error]", error);
        return;
      } else {
        storeSwimRow(datum, data);
        ok = true;
      }
    }
    if (ok) { settleSwimDraft(datum, draft); flashSwimSaved(datum); }
  };

  const commitSwim = (datum, draft) => {
    if (readOnly) return;
    const previous = swimQueue.current[datum] || Promise.resolve();
    swimQueue.current[datum] = previous.then(() => writeSwim(datum, draft)).catch((e) => console.error("[swim write]", e));
  };

  const handleSwimChange = (datum, field, value) => {
    if (readOnly) return;
    const base = swimDrafts[datum] ?? swimInputs(swimLogs[datum]);
    const draft = { ...base, [field]: value };
    setSwimDrafts((prev) => ({ ...prev, [datum]: draft }));
    const timerKey = swimTimerKey(datum);
    clearTimeout(saveTimers.current[timerKey]);
    saveTimers.current[timerKey] = setTimeout(() => {
      delete saveTimers.current[timerKey];
      commitSwim(datum, draft);
    }, 500);
  };

  // Leaving the card: write what is pending now, then drop every draft so a
  // card shows its stored row again. A draft that can't be written (metres
  // without minutes, invalid text) is dropped without a write.
  const flushSwim = () => {
    for (const [datum, draft] of Object.entries(swimDrafts)) {
      const timerKey = swimTimerKey(datum);
      if (!saveTimers.current[timerKey]) continue;
      clearTimeout(saveTimers.current[timerKey]);
      delete saveTimers.current[timerKey];
      commitSwim(datum, draft);
    }
    if (Object.keys(swimDrafts).length > 0) setSwimDrafts({});
  };

  const saveSwap = (original, newExercise, yw, dayId) => {
    if (readOnly) return;
    const k = sKey(original, yw, dayId);
    const { jaar, week: weekNr } = splitYw(yw);
    setSwaps((prev) => ({ ...prev, [k]: newExercise }));
    supabase.from("exercise_swaps").upsert(
      { original_exercise: original, new_exercise: newExercise, jaar, week: weekNr, day: dayId },
      { onConflict: "original_exercise,jaar,week,day" }
    ).then(({ error }) => { if (error) console.error("[saveSwap error]", error); });
    setSwapModal(null);
  };

  const revertSwap = (original, yw, dayId) => {
    if (readOnly) return;
    const k = sKey(original, yw, dayId);
    const { jaar, week: weekNr } = splitYw(yw);
    setSwaps((prev) => { const next = { ...prev }; delete next[k]; return next; });
    supabase.from("exercise_swaps")
      .delete()
      .eq("original_exercise", original)
      .eq("jaar", jaar)
      .eq("week", weekNr)
      .eq("day", dayId)
      .then(({ error }) => { if (error) console.error("[revertSwap error]", error); });
  };

  const saveScore = (datum, training, motivatie) => {
    if (readOnly) return;
    setDayScores((prev) => ({ ...prev, [datum]: { training, motivatie } }));
    supabase.from("day_scores").upsert(
      { datum, score_training: training, score_motivatie: motivatie },
      { onConflict: "datum" }
    ).then(({ error }) => { if (error) console.error("[saveScore error]", error); });
    setScorePrompt(null);
  };

  const snelTimerLook = (key) => {
    if (!theme) return null;
    switch (key) {
      case "mobility": return { color: theme.mobility, icon: "mobility" };
      case "spiergroep": return { color: blockColor.day, icon: usesSupersetLayout(week) ? "bolt" : "target" };
      case "losse": return { color: blockColor.day, icon: "target" };
      case "core": return { color: blockColor.day, icon: "flame" };
      case "kettlebell": return { color: blockColor.accent, icon: "kettlebell" };
      case "barbell": return { color: blockColor.accent, icon: "barbell" };
      default: return { color: theme.accent, icon: null };
    }
  };

  // New look: the exercise row(s) the timer card shows, for the week and day
  // the timer was started on (captured in activeSection, so switching day
  // never changes a running timer). Rule in src/snel/timerExercises.js:
  // done = checked off OR a weight logged that week. Each row also gets its
  // mini chart's points (`chart`, or null) for that week's block, looked up
  // by the shown name (after a KB swap); range rule in src/snel/timerChart.js.
  const timerRowsFor = (key, yw, dayIdx) => {
    const w = schema.weeks.find(x => x.yw === yw);
    const d = w?.days[dayIdx];
    if (!d) return [];
    const swappable = key === "kettlebell" || key === "core";
    const rows = timerExercises(key, d, {
      superset: usesSupersetLayout(w),
      displayName: swappable ? (ex) => swaps[sKey(ex.name, yw, d.dag_nummer)] || ex.name : undefined,
      isDone: (name) => {
        const m = weights[wKey(name, yw)]?.M;
        return completedExercises.has(eKey(name, yw, d.dag_nummer)) || (m !== "" && m != null);
      },
      valueOf: (name) => formatPrevText(findPrevWeight(name, yw, weights)),
    });
    // No weights in these sections.
    if (key === "core" || key === "mobility") return rows;
    const range = { yw, blockStart: ywOf(w.jaar, w.startWeek), blockEnd: ywOf(w.jaar, w.eindWeek) };
    return rows.map(row => ({
      ...row,
      chart: timerChartPoints(progressieData(row.name, schema.weeks, weights, w).chartData, range),
    }));
  };

  const handleTimerClick = (key, label, icon, seconds, accent) => {
    if (activeTimer === key) {
      setActiveTimer(null);
      setActiveSection(null);
      setTimerLocked(false);
      NativeTimer.stop().catch(console.error);
    } else {
      BatteryOptimization.checkAndRequest().then((res) => {
        console.log("[Battery] isIgnoring:", res.isIgnoring, "prompted:", res.prompted, "error:", res.error);
      }).catch((err) => {
        console.log("[Battery] plugin not available:", err);
      });
      // `snel`: the redesign timer bar's block colour + icon, captured at
      // start so switching day doesn't recolour a running timer. null with
      // the flag off (unused there); SnelTimerBar falls back to the accent.
      // `card`: the week + day the timer belongs to and the timer card's
      // exercise rows (new look only; null with the flag off).
      const dayIdx = week.days.indexOf(day);
      const card = theme ? { yw: week.yw, dayIdx, rows: timerRowsFor(key, week.yw, dayIdx) } : null;
      const section = { key, label, icon, seconds, accent, snel: snelTimerLook(key), card };
      setActiveTimer(key);
      setActiveSection(section);
      setTimerLocked(true);
      start(seconds, label);
    }
  };

  const bbStartPress = (e) => {
    bbLongPressed.current = false;
    if (readOnly) return;
    const t = e.touches?.[0];
    if (t) bbStartPos.current = { x: t.clientX, y: t.clientY };
    bbTimerRef.current = setTimeout(() => {
      bbLongPressed.current = true;
      triggerImpact();
      toggleExerciseCompletion(day.barbell.name, week.yw, day.dag_nummer);
    }, 1000);
  };
  const bbCancelPress = () => clearTimeout(bbTimerRef.current);
  const bbHandleTouchMove = (e) => {
    const t = e.touches?.[0];
    if (!t) return;
    if (Math.abs(t.clientX - bbStartPos.current.x) > 10 || Math.abs(t.clientY - bbStartPos.current.y) > 10) bbCancelPress();
  };

  const toggleDayCompletion = (yw, dayId) => {
    if (readOnly) return;
    const k = dKey(yw, dayId);
    const { jaar, week: weekNr } = splitYw(yw);
    if (completedDays.has(k)) {
      setCompletedDays((prev) => { const s = new Set(prev); s.delete(k); return s; });
      supabase.from("completed_days").delete().eq("jaar", jaar).eq("week", weekNr).eq("day", dayId).then();
    } else {
      setCompletedDays((prev) => new Set([...prev, k]));
      supabase.from("completed_days").insert({ jaar, week: weekNr, day: dayId }).then();
    }
  };

  const toggleExerciseCompletion = (exercise, yw, dayId) => {
    if (readOnly) return;
    const k = eKey(exercise, yw, dayId);
    const { jaar, week: weekNr } = splitYw(yw);
    if (completedExercises.has(k)) {
      setCompletedExercises((prev) => { const s = new Set(prev); s.delete(k); return s; });
      supabase.from("completed_exercises").delete().eq("exercise", exercise).eq("jaar", jaar).eq("week", weekNr).eq("day", dayId).then();
    } else {
      setCompletedExercises((prev) => new Set([...prev, k]));
      supabase.from("completed_exercises").insert({ exercise, jaar, week: weekNr, day: dayId }).then();
    }
  };

  return (
    <div
      onTouchStart={handlePullStart}
      onTouchMove={handlePullMove}
      onTouchEnd={handlePullEnd}
      style={{ fontFamily: "'Georgia', serif", minHeight: "100vh", background: theme ? theme.bg : "#f8f7f4", color: "#1a1a1a", userSelect: "none", WebkitUserSelect: "none", paddingBottom: activeTimer ? 100 : 0, overscrollBehaviorY: "contain" }}
    >
      {/* Pull-to-refresh indicator */}
      {(() => {
        const SHOW_AT = 150;
        const TRIGGER = 260;
        const r = 15;
        const circ = 2 * Math.PI * r;
        const progress = Math.max(0, Math.min(1, (pullY - SHOW_AT) / (TRIGGER - SHOW_AT)));
        const show = pullY >= SHOW_AT || refreshing;
        if (!show) return null;
        const arcLen = refreshing ? circ * 0.75 : progress * circ;
        return (
          <>
            <style>{`@keyframes ptr-spin { to { transform: rotate(360deg) } }`}</style>
            <div style={{ position: "fixed", top: 10, left: 0, right: 0, display: "flex", justifyContent: "center", zIndex: 300, pointerEvents: "none" }}>
              <svg
                width="44" height="44" viewBox="0 0 44 44"
                style={{
                  filter: "drop-shadow(0 2px 8px rgba(0,0,0,0.15))",
                  animation: refreshing ? "ptr-spin 0.8s linear infinite" : "none",
                  transformOrigin: "22px 22px",
                }}
              >
                <circle cx="22" cy="22" r="21" fill="white" />
                <circle cx="22" cy="22" r={r} fill="none" stroke="#e5e7eb" strokeWidth="3" />
                <circle
                  cx="22" cy="22" r={r}
                  fill="none" stroke="#f37121" strokeWidth="3" strokeLinecap="round"
                  strokeDasharray={`${arcLen} ${circ}`}
                  transform="rotate(-90 22 22)"
                />
              </svg>
            </div>
          </>
        );
      })()}

      {/* Header — orange for the current ISO year, grey for the read-only
          archive. The eyebrow opens the year sheet. */}
      {theme ? (
        <SnelHeader
          theme={theme}
          week={week}
          blockWeeks={schema.weeks.filter(w => w.schemaId === week.schemaId)}
          readOnly={readOnly}
          currentYearHasSchema={currentYearHasSchema}
          currentYear={today.isoYear}
          onOpenYearSheet={() => setYearSheetOpen(true)}
          onGoToCurrentYear={() => switchYear(today.isoYear)}
          onTitleTap={handleTitleTap}
        />
      ) : (
      <div style={{ background: brandColor, color: "#fff", padding: "14px 20px 20px", textAlign: "center", transition: "background 0.2s" }}>
        {week.startWeek != null && week.eindWeek != null && (
          <button
            onClick={() => setYearSheetOpen(true)}
            aria-label="Kies jaar"
            style={{ background: "none", border: "none", padding: "3px 6px 1px", margin: "0 0 4px", cursor: "pointer", fontFamily: "inherit", fontSize: 11, lineHeight: "17px", letterSpacing: 4, textTransform: "uppercase", color: "rgba(255,255,255,0.75)" }}
          >
            {readOnly ? `Archief ${week.jaar}` : week.jaar} · Week {week.startWeek} – {week.eindWeek}
            {/* Chevron as an SVG one cap-height tall sitting on the
                baseline, so its centre is the capitals' centre line in
                whatever font the phone renders (a "⌄" glyph sits at the
                bottom of its own box and rode low). The attributes are the
                fallback where the `cap` unit is unsupported. */}
            <svg aria-hidden="true" viewBox="0 0 10 10" width="0.7em" height="0.7em" style={{ width: "1cap", height: "1cap", marginLeft: 6, verticalAlign: "baseline", overflow: "visible" }}>
              <path d="M1.5 3.25 L5 6.75 L8.5 3.25" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
        <h1 onClick={handleTitleTap} style={{ margin: 0, fontSize: 26, fontWeight: 700, letterSpacing: -0.5 }}>
          {week.startWeek != null && week.eindWeek != null ? `Week ${week.week - week.startWeek + 1} van ${week.eindWeek - week.startWeek + 1}` : "Trainingsschema"}
        </h1>
        <div style={{ marginTop: 10, display: "flex", justifyContent: "center", alignItems: "center", gap: 8 }}>
          <span style={{ background: phase.bg, color: phase.text, fontSize: 14, fontWeight: 700, letterSpacing: 0.3, padding: "5px 16px", borderRadius: 20, fontFamily: "sans-serif" }}>
            {week.phase}
          </span>
        </div>
        {readOnly && (
          currentYearHasSchema ? (
            <button
              onClick={() => switchYear(today.isoYear)}
              style={{ marginTop: 12, background: "rgba(255,255,255,0.2)", color: "#fff", border: "none", borderRadius: 20, padding: "6px 16px", fontSize: 13, fontWeight: 700, fontFamily: "sans-serif", cursor: "pointer" }}
            >
              Naar {today.isoYear} →
            </button>
          ) : (
            <div style={{ marginTop: 12, fontSize: 13, fontFamily: "sans-serif", color: "rgba(255,255,255,0.85)" }}>
              Nog geen schema voor {today.isoYear}
            </div>
          )
        )}
      </div>
      )}

      {/* Offline indicator */}
      {schemaOffline && theme && (
        <div style={{ background: theme.card, borderBottom: `1px solid ${theme.line}`, padding: "6px 16px", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, fontFamily: theme.fontBody, fontWeight: 500, fontSize: 12, color: theme.muted }}>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 2l20 20M8.5 16.4a5 5 0 0 1 7 0M5 12.9a10 10 0 0 1 5.2-2.8M19 12.9a10 10 0 0 0-2.3-1.7M2 9.3a15 15 0 0 1 4.2-2.7M22 9.3A15 15 0 0 0 11 5.1M12 20h.01" />
          </svg>
          <span>Offline — schema uit cache</span>
        </div>
      )}
      {schemaOffline && !theme && (
        <div style={{ background: "#f1f5f9", borderBottom: "1px solid #e2e8f0", padding: "6px 16px", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, fontFamily: "sans-serif", fontSize: 12, color: "#64748b" }}>
          <span>📵</span>
          <span>Offline — schema uit cache</span>
        </div>
      )}

      {/* Week selector */}
      <div style={theme
        ? { padding: "14px 16px 0", overflowX: "auto", scrollbarWidth: "none" }
        : { background: "#fff", borderBottom: "1px solid #eee", padding: "14px 16px", overflowX: "auto" }}>
        <div style={{ display: "flex", gap: 8, justifyContent: "center", minWidth: "fit-content", margin: "0 auto" }}>
          {schema.weeks.map((w, i) => w.jaar === viewYear && (
            <button
              key={i}
              ref={el => weekButtonRefs.current[i] = el}
              onClick={() => { closeAndSave(); setSummaryOpen(false); setSelectedWeek(i); }}
              aria-current={theme && selectedWeek === i ? "true" : undefined}
              style={theme ? {
                flex: "none",
                height: 36,
                padding: "0 14px",
                borderRadius: 9,
                border: "none",
                cursor: "pointer",
                fontFamily: theme.fontBody,
                fontSize: 15,
                fontWeight: selectedWeek === i ? 600 : 500,
                background: selectedWeek === i ? theme.accent : theme.card,
                color: selectedWeek === i ? theme.onAccent : theme.muted,
                transition: "all 0.15s",
                whiteSpace: "nowrap",
              } : {
                padding: "8px 16px",
                borderRadius: 8,
                border: "none",
                cursor: "pointer",
                fontFamily: "sans-serif",
                fontSize: 13,
                fontWeight: selectedWeek === i ? 700 : 400,
                background: selectedWeek === i ? brandColor : "#f0f0f0",
                color: selectedWeek === i ? "#fff" : "#555",
                transition: "all 0.15s",
                whiteSpace: "nowrap",
              }}
            >
              {w.label}
            </button>
          ))}
        </div>
      </div>

      {/* Day selector */}
      <div style={theme
        ? { padding: "14px 12px 0", display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 4, maxWidth: 600, margin: "0 auto" }
        : { padding: "12px 12px 0", display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 5, maxWidth: 600, margin: "0 auto" }}>
        {week.days.map((d, i) => (
          <WeekDayTile
            key={`${schemaGen}-${i}`}
            theme={theme}
            day={d}
            isSelected={selectedDay === i}
            isToday={!readOnly && isTodayTile(week, d)}
            isCompleted={
              d.type === "training"
                ? (d.dag_nummer != null && completedDays.has(dKey(week.yw, d.dag_nummer)))
                : isSpecialActivityType(d.type) && Boolean(dayScores[dateForDay(week, d.dag_volgorde)])
            }
            onSelect={() => { closeAndSave(); setSummaryOpen(false); setSelectedDay(i); }}
            onOpenSummary={selectedDay === i && d === day && dayHasSummary(d, week, { dayScores, completedDays, weights, swaps, swimLogs }) ? () => setSummaryOpen(true) : undefined}
            onLongPress={readOnly ? undefined : () => {
              const datum = dateForDay(week, d.dag_volgorde);
              if (d.type === "training" && d.dag_nummer != null) {
                const willComplete = !completedDays.has(dKey(week.yw, d.dag_nummer));
                toggleDayCompletion(week.yw, d.dag_nummer);
                if (willComplete) setScorePrompt({ datum, dayLabel: d.naam });
              } else if (isSpecialActivityType(d.type)) {
                setScorePrompt({ datum, dayLabel: d.naam });
              }
            }}
          />
        ))}
      </div>

      {/* Day banner (new look only): the selected day's name and phase with
          its illustration. Display only. The 22px top gap is the space the
          summary tab hangs into under the selected tile. A day without art
          gets the banner without a picture (BANNER_WITHOUT_ART). */}
      {showDayBanner && (
        <div style={{ padding: "22px 12px 0", maxWidth: 600, margin: "0 auto" }}>
          <SnelDayBanner
            theme={theme}
            day={day}
            phase={week.phase}
            color={day.type === "training" ? dayColorOnDark(day.kleur) : theme.accent}
            art={dayArt}
          />
        </div>
      )}

      {/* Content */}
      <div style={{ padding: theme ? (showDayBanner ? "16px 16px 24px" : "22px 16px 24px") : "16px", maxWidth: 600, margin: "0 auto" }}>

        {day.type === "rust" && (() => {
          // Priority: week-specific row (week_nummer = calWeek) > catch-all (week_nummer = 0)
          const restGoals = (type) => {
            const all = (schema.restDayGoals || []).filter(g => g.dag_van_week === type && g.schema_id === week.schemaId);
            const specific = all.filter(g => g.week_nummer === week.week);
            return specific.length > 0 ? specific : all.filter(g => g.week_nummer === 0);
          };
          return day.naam === "Anti-zit"
            ? <StretchenCard theme={theme} goals={restGoals("stretchen")} day={day} />
            : <VrijeDagCard theme={theme} goals={restGoals("vrije_dag")} day={day} />;
        })()}

        {isSpecialActivityType(day.type) && (() => {
          const datum = dateForDay(week, day.dag_volgorde);
          const onOpenPrompt = readOnly ? undefined : () => setScorePrompt({ datum, dayLabel: day.naam });
          if (day.type === "zwemmen") {
            const draft = swimDrafts[datum];
            return (
              <ZwemmenCard
                theme={theme}
                day={day}
                score={dayScores[datum]}
                onOpenPrompt={onOpenPrompt}
                values={draft ?? swimInputs(swimLogs[datum])}
                hint={draft ? swimAction(draft).kind : null}
                saved={Boolean(savedIndicators[swimTimerKey(datum)])}
                readOnly={readOnly}
                datum={datum}
                onChange={handleSwimChange}
              />
            );
          }
          return day.type === "power_hour"
            ? <PowerHourCard theme={theme} day={day} score={dayScores[datum]} onOpenPrompt={onOpenPrompt} />
            : <BoksenCard theme={theme} day={day} score={dayScores[datum]} onOpenPrompt={onOpenPrompt} />;
        })()}

        {day.type === "training" && (<>

        {/* Mobility — warm-up done right after the bike, before the first
            real exercise. Rendered before the schema-branch ternary below so
            it sits above BOTH schema 2's Supersets and schema 1's Barbell
            Hoofdoefening, without touching either branch. Bare ExRow, no
            SwipeableRow (no swap for mobility) and no onToggle/weight props
            (no weight panel, no reps stepper, no "Laatste keer" line) —
            same minimal shape as a core row, just without the swap wrapper. */}
        {day.mobility.length > 0 && (
          <Section
            theme={theme}
            color={blockColor?.mobility}
            iconKind="mobility"
            title="Mobility"
            icon="🤸"
            accent="#0d9488"
            timerSeconds={60}
            timerActive={activeTimer === "mobility"}
            onTimerClick={() => handleTimerClick("mobility", "Mobility", "🤸", 60, "#0d9488")}
          >
            {day.mobility.map((ex, i) => (
              <ExRow
                key={i}
                num={i + 1}
                name={ex.name}
                sets={ex.sets}
                note={ex.note}
                accent="#0d9488"
                light="#ccfbf1"
                theme={theme}
                color={blockColor?.mobility}
                mobility
                completed={completedExercises.has(eKey(ex.name, week.yw, day.dag_nummer))}
                onLongPress={readOnly ? undefined : () => toggleExerciseCompletion(ex.name, week.yw, day.dag_nummer)}
              />
            ))}
          </Section>
        )}

        {/* Barbell */}
        {usesSupersetLayout(week) ? (() => {
          const { superset1, superset2, los } = supersetGroups(day);
          const ssProps = {
            expandedExercise,
            onToggle: handleExerciseClick,
            yw: week.yw,
            dayId: day.dag_nummer,
            weights,
            savedIndicators,
            completedExercises,
            onWeightChange: (name, wk, person, val) => handleWeightChange(name, wk, person, val),
            onRepsChange: (name, wk, person, val) => handleRepsChange(name, wk, person, val),
            getEffectiveReps: effectiveReps,
            personalRecords,
            toggleCompletion: readOnly ? undefined : toggleExerciseCompletion,
            readOnly,
            lightColor: colors.light,
            theme,
            openChartFor,
          };
          return (
            <>
            <Section theme={theme} color={blockColor?.day} iconKind="bolt" bodyGap={12} title="Supersets" icon="⚡" accent={colors.accent} timerSeconds={90} timerActive={activeTimer === "spiergroep"} onTimerClick={() => handleTimerClick("spiergroep", "Supersets", "⚡", 90, colors.accent)}>
              <SupersetBlock title={theme ? "Superset 1" : "SUPERSET 1"} exercises={superset1} accentColor={blockColor?.day ?? colors.accent} {...ssProps} />
              <SupersetBlock title={theme ? "Superset 2" : "SUPERSET 2"} exercises={superset2} accentColor={blockColor?.day ?? colors.accent} {...ssProps} />
            </Section>
            {los.length > 0 && (
              <Section theme={theme} color={blockColor?.day} iconKind="target" title="Losse oefeningen" icon="🎯" accent={colors.accent} timerSeconds={90} timerActive={activeTimer === "losse"} onTimerClick={() => handleTimerClick("losse", "Losse oefeningen", "🎯", 90, colors.accent)}>
                {los.map((ex, i) => {
                  const k = wKey(ex.name, week.yw);
                  const w = weights[k] || { M: "", Z: "" };
                  const prevResult = findPrevWeight(ex.name, week.yw, weights);
                  const prevW = prevResult || { M: null, Z: null };
                  return (
                    <ExRow
                      key={i}
                      num={i + 1}
                      name={ex.name}
                      sets={ex.sets}
                      note={ex.weight_hint}
                      accent={colors.accent}
                      light={colors.light}
                      optional={ex.optional}
                      theme={theme}
                      color={blockColor?.day}
                      expanded={expandedExercise === ex.name}
                      onToggle={() => handleExerciseClick(ex.name)}
                      weightM={w.M}
                      weightZ={w.Z}
                      onWeightChange={(person, value) => handleWeightChange(ex.name, week.yw, person, value)}
                      readOnly={readOnly}
                      repsM={effectiveReps(ex.name, week.yw, "M")}
                      repsZ={effectiveReps(ex.name, week.yw, "Z")}
                      onRepsChange={(person, value) => handleRepsChange(ex.name, week.yw, person, value)}
                      prevWeightM={prevW.M}
                      prevWeightZ={prevW.Z}
                      prevRepsM={prevW.repsM}
                      prevRepsZ={prevW.repsZ}
                      prevWeekLabel={prevResult?.label}
                      pr={personalRecords[ex.name]}
                      onOpenChart={openChartFor(ex.name)}
                      savedM={!!savedIndicators[`${ex.name}__${week.yw}__M`]}
                      savedZ={!!savedIndicators[`${ex.name}__${week.yw}__Z`]}
                      completed={completedExercises.has(eKey(ex.name, week.yw, day.dag_nummer))}
                      onLongPress={readOnly ? undefined : () => toggleExerciseCompletion(ex.name, week.yw, day.dag_nummer)}
                    />
                  );
                })}
              </Section>
            )}
            </>
          );
        })() : (
          <>
            <Section
              theme={theme}
              color={blockColor?.accent}
              iconKind="barbell"
              title="Barbell Hoofdoefening"
              icon="🏋️"
              accent="#f37121"
              timerSeconds={120}
              timerActive={activeTimer === "barbell"}
              onTimerClick={() => handleTimerClick("barbell", "Barbell Hoofdoefening", "🏋️", 120, "#f37121")}
            >
          {(() => {
            const k = wKey(day.barbell.name, week.yw);
            const w = weights[k] || { M: "", Z: "" };
            const prevResult = findPrevWeight(day.barbell.name, week.yw, weights);
            const prevW = prevResult || { M: null, Z: null };
            const hasPrev = prevW.M !== "" && prevW.M != null || prevW.Z !== "" && prevW.Z != null;
            const barbellCompleted = completedExercises.has(eKey(day.barbell.name, week.yw, day.dag_nummer));
            const bbReps = effectiveReps(day.barbell.name, week.yw, "M");
            const bbRepsNumM = bbReps === "" || bbReps == null ? null : Number(bbReps);
            return (
              <div style={theme ? { borderRadius: 12, overflow: "hidden", background: theme.row, border: `1px solid ${rowBorder(blockColor.accent)}` } : { borderRadius: 10, overflow: "hidden" }}>
                <div
                  style={theme
                    ? { minHeight: 44, boxSizing: "border-box", display: "flex", alignItems: "center", gap: 12, padding: "6px 12px", cursor: "pointer" }
                    : { background: "#f37121", padding: "14px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }}
                  onClick={(e) => { if (bbLongPressed.current) { bbLongPressed.current = false; e.stopPropagation(); return; } handleExerciseClick(day.barbell.name); }}
                  onMouseDown={bbStartPress} onMouseUp={bbCancelPress}
                  onTouchStart={bbStartPress} onTouchEnd={bbCancelPress} onTouchMove={bbHandleTouchMove}
                >
                  {theme ? (
                    // Schema-1 barbell card in the new look (not designed;
                    // decision PR 2): a normal dark row with a BB tag. The
                    // long press stays on the whole row, so the square has
                    // no handler of its own.
                    <>
                      <ExCircle theme={theme} color={blockColor.accent} num={1} completed={barbellCompleted} />
                      <SnelExName theme={theme} name={day.barbell.name} color={blockColor.accent} type="barbell" note={day.barbell.note} />
                      <SnelSetPill theme={theme} sets={day.barbell.sets} color={blockColor.accent} />
                    </>
                  ) : (<>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ visibility: barbellCompleted ? "visible" : "hidden", width: 24, height: 24, borderRadius: "50%", background: "#16a34a", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13, color: "#fff", fontWeight: 700, flexShrink: 0 }}>✓</span>
                    <div>
                      <div style={{ color: "#fff", fontWeight: 700, fontSize: 15 }}>{day.barbell.name}</div>
                      {day.barbell.note && <HintBadges text={day.barbell.note} onDark textColor="#ffcfa0" />}
                    </div>
                  </div>
                  <div style={{ background: "#fff", color: "#f37121", padding: "5px 12px", borderRadius: 20, fontSize: 13, fontWeight: 700, fontFamily: "sans-serif", whiteSpace: "nowrap" }}>
                    {day.barbell.sets}
                  </div>
                  </>)}
                </div>
                {expandedExercise === day.barbell.name && theme && (
                  <SnelLogPanel
                    theme={theme}
                    color={blockColor.accent}
                    weight={w.M}
                    onWeightChange={(v) => handleWeightChange(day.barbell.name, week.yw, "M", v)}
                    saved={savedIndicators[`${day.barbell.name}__${week.yw}__M`]}
                    reps={bbRepsNumM}
                    onRepsMinus={() => handleRepsChange(day.barbell.name, week.yw, "M", String(Math.max(1, bbRepsNumM - 1)))}
                    onRepsPlus={() => handleRepsChange(day.barbell.name, week.yw, "M", String(Math.min(50, (bbRepsNumM ?? 0) + 1)))}
                    readOnly={readOnly}
                    hasPrev={hasPrev}
                    prevLabel={prevResult?.label}
                    prevText={formatPrevText(prevW) ?? "—"}
                    pr={personalRecords[day.barbell.name]}
                    currentWeight={w.M}
                    onOpenChart={openChartFor(day.barbell.name)}
                    chartLabel={day.barbell.name}
                  />
                )}
                {expandedExercise === day.barbell.name && !theme && (
                  <div
                    style={{ background: theme ? theme.row : "#fff8f5", borderTop: theme ? `1px solid ${theme.line}` : "1px solid #f0d0b8", padding: "10px 12px 10px 16px", display: "flex", flexDirection: "column", gap: 8 }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ display: "flex", gap: 20, alignItems: "center" }}>
                      {["M", "Z"].map((person) => {
                        const currentReps = effectiveReps(day.barbell.name, week.yw, person);
                        const currentRepsNum = currentReps === "" || currentReps == null ? null : Number(currentReps);
                        return (
                        <div key={person} style={{ display: person === "Z" ? "none" : "flex", alignItems: "center", gap: 6 }}>
                          <input
                            type="number"
                            disabled={readOnly}
                            step="any"
                            min={0}
                            value={person === "M" ? w.M : w.Z}
                            onChange={(e) => handleWeightChange(day.barbell.name, week.yw, person, e.target.value)}
                            placeholder="kg"
                            style={{ width: 70, padding: "5px 8px", borderRadius: 6, border: "1px solid #e0c8b8", fontFamily: "sans-serif", fontSize: 13, outline: "none", background: "#fff" }}
                          />
                          <span style={{ display: "inline-flex", width: 14, justifyContent: "center", color: "#16a34a", fontSize: 14, fontWeight: 700, lineHeight: 1, visibility: savedIndicators[`${day.barbell.name}__${week.yw}__${person}`] ? "visible" : "hidden" }}>✓</span>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: 4 }}>
                            <button
                              type="button"
                              hidden={readOnly}
                              disabled={currentRepsNum == null}
                              onClick={() => handleRepsChange(day.barbell.name, week.yw, person, String(Math.max(1, currentRepsNum - 1)))}
                              style={{ width: 26, height: 26, borderRadius: 6, border: "1px solid #e0c8b8", background: "#fff", color: "#888", fontSize: 14, fontWeight: 700, lineHeight: 1, cursor: currentRepsNum == null ? "default" : "pointer", opacity: currentRepsNum == null ? 0.4 : 1 }}
                            >−</button>
                            <span style={{ minWidth: 18, textAlign: "center", fontFamily: "sans-serif", fontSize: 13, fontWeight: 700, color: theme ? theme.text : "#1a1a1a", userSelect: "none" }}>
                              {currentRepsNum ?? "–"}
                            </span>
                            <button
                              type="button"
                              hidden={readOnly}
                              onClick={() => handleRepsChange(day.barbell.name, week.yw, person, String(Math.min(50, (currentRepsNum ?? 0) + 1)))}
                              style={{ width: 26, height: 26, borderRadius: 6, border: "1px solid #e0c8b8", background: "#fff", color: "#888", fontSize: 14, fontWeight: 700, lineHeight: 1, cursor: "pointer" }}
                            >+</button>
                          </div>
                        </div>
                        );
                      })}
                    </div>
                    {(hasPrev || personalRecords[day.barbell.name]) && (
                      <div style={{ fontFamily: "sans-serif", fontSize: 11, color: "#bbb" }}>
                        {hasPrev && <>{prevResult?.label} · <span style={{ color: theme ? theme.text : "#1a1a1a" }}>{prevW.M !== "" && prevW.M != null ? `${prevW.M}kg${prevW.repsM !== "" && prevW.repsM != null ? ` × ${prevW.repsM}` : ''}` : "—"}</span><span style={{ display: "none" }}> / <span style={{ color: theme ? theme.text : "#1a1a1a" }}>Z:</span> <span style={{ color: theme ? theme.text : "#1a1a1a" }}>{prevW.Z !== "" && prevW.Z != null ? `${prevW.Z}kg${prevW.repsZ !== "" && prevW.repsZ != null ? ` × ${prevW.repsZ}` : ''}` : "—"}</span></span></>}<PrText theme={theme} pr={personalRecords[day.barbell.name]} currentWeight={w.M} standalone={!hasPrev} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </Section>

        {/* Spiergroep */}
        <Section
          theme={theme}
          color={blockColor?.day}
          iconKind="target"
          title="Spiergroep Oefeningen"
          icon="🎯"
          accent={colors.accent}
          timerSeconds={90}
          timerActive={activeTimer === "spiergroep"}
          onTimerClick={() => handleTimerClick("spiergroep", "Spiergroep Oefeningen", "🎯", 90, colors.accent)}
        >
          {day.spiergroep.map((ex, i) => {
            const k = wKey(ex.name, week.yw);
            const w = weights[k] || { M: "", Z: "" };
            const prevResult = findPrevWeight(ex.name, week.yw, weights);
            const prevW = prevResult || { M: null, Z: null };
            return (
              <ExRow
                key={i}
                num={i + 1}
                name={ex.name}
                sets={ex.sets}
                note={ex.note}
                accent={colors.accent}
                light={colors.light}
                optional={ex.optional}
                theme={theme}
                color={blockColor?.day}
                expanded={expandedExercise === ex.name}
                onToggle={() => handleExerciseClick(ex.name)}
                weightM={w.M}
                weightZ={w.Z}
                onWeightChange={(person, value) => handleWeightChange(ex.name, week.yw, person, value)}
                readOnly={readOnly}
                repsM={effectiveReps(ex.name, week.yw, "M")}
                repsZ={effectiveReps(ex.name, week.yw, "Z")}
                onRepsChange={(person, value) => handleRepsChange(ex.name, week.yw, person, value)}
                prevWeightM={prevW.M}
                prevWeightZ={prevW.Z}
                prevRepsM={prevW.repsM}
                prevRepsZ={prevW.repsZ}
                prevWeekLabel={prevResult?.label}
                pr={personalRecords[ex.name]}
                onOpenChart={openChartFor(ex.name)}
                savedM={!!savedIndicators[`${ex.name}__${week.yw}__M`]}
                savedZ={!!savedIndicators[`${ex.name}__${week.yw}__Z`]}
                completed={completedExercises.has(eKey(ex.name, week.yw, day.dag_nummer))}
                onLongPress={readOnly ? undefined : () => toggleExerciseCompletion(ex.name, week.yw, day.dag_nummer)}
              />
            );
          })}
        </Section>

          </>
        )}

                {/* Kettlebell */}
        <Section
          theme={theme}
          color={blockColor?.accent}
          iconKind="kettlebell"
          subtitle="full body"
          title={theme ? "Kettlebell" : "Kettlebell (Full Body)"}
          icon="🔔"
          accent="#c05621"
          timerSeconds={60}
          timerActive={activeTimer === "kettlebell"}
          onTimerClick={() => handleTimerClick("kettlebell", "Kettlebell (Full Body)", "🔔", 60, "#c05621")}
        >
          {(() => {
            const hiitInterval = day.kettlebell[0]?.hiitInterval || null;
            return (
              <>
                {hiitInterval && theme && (
                  // Spec 8: HIIT info on one compact line in an accent box.
                  <div style={{ minHeight: 40, boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "6px 12px", borderRadius: 10, border: `1px solid ${blockColor.accent}`, background: theme.row }}>
                    <span style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
                      <span style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 14, letterSpacing: 1.5, textTransform: "uppercase", color: blockColor.accent, whiteSpace: "nowrap" }}>HIIT</span>
                      <span style={{ fontSize: 13, color: theme.muted, whiteSpace: "nowrap" }}>per oefening</span>
                    </span>
                    <span style={{ display: "flex", alignItems: "baseline", gap: 6, whiteSpace: "nowrap" }}>
                      <span style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 18, color: blockColor.accent }}>{hiitInterval.work}s</span>
                      <span style={{ fontSize: 12, color: theme.muted }}>werk</span>
                      <span style={{ fontSize: 14, color: theme.phaseFuture }}>/</span>
                      <span style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 18, color: theme.text2 }}>{hiitInterval.rest}s</span>
                      <span style={{ fontSize: 12, color: theme.muted }}>rust</span>
                    </span>
                  </div>
                )}
                {hiitInterval && !theme && (
                  <div style={{
                    margin: "0 0 8px",
                    background: "#fff8f3",
                    border: "1.5px solid #f37121",
                    borderRadius: 10,
                    padding: "10px 14px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 18 }}>⚡</span>
                      <div>
                        <div style={{ fontSize: 12, fontWeight: 700, color: "#f37121", fontFamily: "sans-serif" }}>HIIT Intervallen</div>
                        <div style={{ fontSize: 11, color: "#888", fontFamily: "sans-serif" }}>werk / rust per oefening</div>
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <div style={{ textAlign: "center" }}>
                        <div style={{ fontSize: 18, fontWeight: 800, color: "#f37121", lineHeight: 1, fontFamily: "sans-serif" }}>{hiitInterval.work}s</div>
                        <div style={{ fontSize: 10, color: "#888", fontFamily: "sans-serif" }}>werk</div>
                      </div>
                      <div style={{ fontSize: 16, color: "#ccc" }}>/</div>
                      <div style={{ textAlign: "center" }}>
                        <div style={{ fontSize: 18, fontWeight: 800, color: "#888", lineHeight: 1, fontFamily: "sans-serif" }}>{hiitInterval.rest}s</div>
                        <div style={{ fontSize: 10, color: "#888", fontFamily: "sans-serif" }}>rust</div>
                      </div>
                    </div>
                  </div>
                )}
                {day.kettlebell.map((ex, i) => {
                  const sk = sKey(ex.name, week.yw, day.dag_nummer);
                  const swappedName = swaps[sk];
                  const displayName = swappedName || ex.name;
                  const k = wKey(displayName, week.yw);
                  const w = weights[k] || { M: "", Z: "" };
                  const prevResult = findPrevWeight(displayName, week.yw, weights);
                  const prevW = prevResult || { M: null, Z: null };
                  return (
                    <SwipeableRow
                      key={i}
                      theme={theme}
                      onSwipeRight={readOnly ? undefined : () => { closeAndSave(); setSwapModal({ original: ex.name, week: week.yw, day: day.dag_nummer, options: KB_EXERCISES }); }}
                      onSwipeLeft={swappedName && !readOnly ? () => revertSwap(ex.name, week.yw, day.dag_nummer) : undefined}
                    >
                      <ExRow
                        num={i + 1}
                        name={displayName}
                        sets={ex.sets}
                        note={ex.note}
                        accent="#c05621"
                        light="#fed7aa"
                        theme={theme}
                        color={blockColor?.accent}
                        optional={ex.optional}
                        expanded={expandedExercise === displayName}
                        onToggle={() => handleExerciseClick(displayName)}
                        weightM={w.M}
                        weightZ={w.Z}
                        onWeightChange={(person, value) => handleWeightChange(displayName, week.yw, person, value)}
                        readOnly={readOnly}
                        repsM={effectiveReps(displayName, week.yw, "M")}
                        repsZ={effectiveReps(displayName, week.yw, "Z")}
                        onRepsChange={(person, value) => handleRepsChange(displayName, week.yw, person, value)}
                        prevWeightM={prevW.M}
                        prevWeightZ={prevW.Z}
                        prevRepsM={prevW.repsM}
                        prevRepsZ={prevW.repsZ}
                        prevWeekLabel={prevResult?.label}
                        pr={personalRecords[displayName]}
                        onOpenChart={openChartFor(displayName)}
                        savedM={!!savedIndicators[`${displayName}__${week.yw}__M`]}
                        savedZ={!!savedIndicators[`${displayName}__${week.yw}__Z`]}
                        completed={completedExercises.has(eKey(displayName, week.yw, day.dag_nummer))}
                        onLongPress={readOnly ? undefined : () => toggleExerciseCompletion(displayName, week.yw, day.dag_nummer)}
                        swapped={!!swappedName}
                        originalName={swappedName ? ex.name : undefined}
                        hiitInterval={ex.hiitInterval || hiitInterval}
                      />
                    </SwipeableRow>
                  );
                })}
              </>
            );
          })()}
        </Section>

        {/* Core */}
        <Section
          theme={theme}
          color={blockColor?.day}
          iconKind="flame"
          title={theme ? "Core finisher" : "Core Finisher"}
          icon="🔥"
          accent="#7c3aed"
          timerSeconds={45}
          timerActive={activeTimer === "core"}
          onTimerClick={() => handleTimerClick("core", "Core Finisher", "🔥", 45, "#7c3aed")}
        >
          {day.core.map((ex, i) => {
            const sk = sKey(ex.name, week.yw, day.dag_nummer);
            const swappedName = swaps[sk];
            const displayName = swappedName || ex.name;
            return (
              <SwipeableRow
                key={i}
                theme={theme}
                onSwipeRight={readOnly ? undefined : () => { closeAndSave(); setSwapModal({ original: ex.name, week: week.yw, day: day.dag_nummer, options: CORE_EXERCISES }); }}
                onSwipeLeft={swappedName && !readOnly ? () => revertSwap(ex.name, week.yw, day.dag_nummer) : undefined}
              >
                <ExRow
                  num={i + 1}
                  name={displayName}
                  sets={ex.sets}
                  note={ex.note}
                  accent="#7c3aed"
                  light="#ede9fe"
                  theme={theme}
                  color={blockColor?.day}
                  optional={ex.optional}
                  completed={completedExercises.has(eKey(displayName, week.yw, day.dag_nummer))}
                  onLongPress={readOnly ? undefined : () => toggleExerciseCompletion(displayName, week.yw, day.dag_nummer)}
                  swapped={!!swappedName}
                  originalName={swappedName ? ex.name : undefined}
                />
              </SwipeableRow>
            );
          })}
        </Section>

        {/* Progress note — removed with the flag on (spec item 11; the
            purple "Nieuwe prikkel" card too, decision PR 2). */}
        {!theme && week.phase === "Opbouw" && (
          <div style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 10, padding: "12px 14px", marginTop: 4, fontFamily: "sans-serif", fontSize: 13, color: "#166534" }}>
            <strong>📈 Progressie:</strong> Verhoog het gewicht elke week. Week 1 = basisgewicht, Week 2 = +5kg/zwaarder, Week 3 = piekgewicht.
          </div>
        )}
        {!theme && week.phase === "Nieuwe Prikkel" && (
          <div style={{ background: "#f5f3ff", border: "1px solid #ddd6fe", borderRadius: 10, padding: "12px 14px", marginTop: 4, fontFamily: "sans-serif", fontSize: 13, color: "#5b21b6" }}>
            {schema.weeks[selectedWeek + 1]?.phase === "Nieuwe Prikkel"
              ? <><strong>⚡ Nieuwe prikkel:</strong> Nieuwe oefeningen activeren andere spiervezels. Begin met een goed uitvoerbaar gewicht en bouw op volgende week.</>
              : <><strong>⚡ Nieuwe prikkel:</strong> Piekweek — ga voor maximaal gewicht op alle oefeningen.</>
            }
          </div>
        )}

        {!theme && (
        <div style={{ textAlign: "center", color: "#bbb", fontSize: 11, fontFamily: "sans-serif", marginTop: 20, marginBottom: 8 }}>
          Core dagelijks herhalen · Rust: 60–90 sec tussen sets
        </div>
        )}

        </>)}

        {/* Progressie */}
        {(() => {
          const trainingDays = day.type === "training" ? [day] : [];
          const dayExercises = trainingDays.length > 0 ? [
            day.barbell.name,
            ...day.spiergroep.map(e => e.name),
            ...day.kettlebell.map(e => e.name),
          ] : [];
          const uniq = (arr) => [...new Set(arr)].filter(Boolean).filter(e => !dayExercises.includes(e));
          const allBarbell = uniq(schema.weeks.flatMap(w => w.days.filter(d => d.type === "training").map(d => d.barbell.name)));
          const allSpiergroep = uniq(schema.weeks.flatMap(w => w.days.filter(d => d.type === "training").flatMap(d => d.spiergroep.map(e => e.name))));
          const allKettlebell = uniq(schema.weeks.flatMap(w => w.days.filter(d => d.type === "training").flatMap(d => d.kettlebell.map(e => e.name))));
          const allCore = uniq(schema.weeks.flatMap(w => w.days.filter(d => d.type === "training").flatMap(d => d.core.map(e => e.name))));
          const allExercises = [...dayExercises, ...allBarbell, ...allSpiergroep, ...allKettlebell, ...allCore];
          const selEx = progressieExercise ?? allExercises[0];
          const { chartData, mMax, mGain, hasM1RM, m1rmMax, currentLabel } = progressieData(selEx, schema.weeks, weights, week);
          if (theme) {
            return (
              <SnelProgressie
                theme={theme}
                open={progressieOpen}
                onToggle={() => setProgressieOpen(o => !o)}
                selEx={selEx}
                exercises={allExercises}
                onSelect={setProgressieExercise}
                chartData={chartData}
                mMax={mMax}
                mGain={mGain}
                m1rmMax={m1rmMax}
                hasM1RM={hasM1RM}
                currentLabel={currentLabel}
              />
            );
          }
          return (
            <div style={{ marginTop: 12 }}>
              <div style={{
                background: "#fff", borderRadius: 12, boxShadow: "0 1px 4px #0001", overflow: "hidden",
                border: progressieOpen ? "2px solid #f37121" : "2px solid transparent", transition: "border 0.2s",
              }}>
                <button
                  onClick={() => setProgressieOpen(o => !o)}
                  style={{ width: "100%", background: "none", border: "none", cursor: "pointer", padding: "14px 16px", display: "flex", justifyContent: "space-between", alignItems: "center" }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 18 }}>📈</span>
                    <span style={{ fontWeight: 700, fontSize: 14, color: "#1a1a1a" }}>Progressie</span>
                  </div>
                  <span style={{ fontSize: 18, color: "#f37121", transform: progressieOpen ? "rotate(180deg)" : "rotate(0)", transition: "transform 0.2s", display: "inline-block" }}>⌄</span>
                </button>
                {progressieOpen && (
                  <div style={{ padding: "0 16px 16px" }}>
                    <select
                      value={selEx}
                      onChange={e => setProgressieExercise(e.target.value)}
                      style={{
                        width: "100%", padding: "10px 12px", borderRadius: 10, border: "1.5px solid #f37121",
                        fontSize: 14, fontWeight: 600, color: "#1a1a1a", background: "#fff", marginBottom: 16,
                        cursor: "pointer", outline: "none", appearance: "none",
                        backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%23f37121' d='M6 8L1 3h10z'/%3E%3C/svg%3E")`,
                        backgroundRepeat: "no-repeat", backgroundPosition: "right 12px center", paddingRight: 36,
                      }}
                    >
                      {allExercises.map(ex => <option key={ex} value={ex}>{ex}</option>)}
                    </select>
                    <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
                      <div style={{ flex: 1, background: "#fff8f3", border: "1px solid #f3712133", borderRadius: 10, padding: "10px 12px", textAlign: "center" }}>
                        <div style={{ fontSize: 11, color: "#888", marginBottom: 2 }}>M — Max</div>
                        <div style={{ fontSize: 18, fontWeight: 700, color: "#f37121" }}>{mMax != null ? `${mMax} kg` : "—"}</div>
                        <div style={{ fontSize: 11, color: mGain > 0 ? "#16a34a" : "#64748b", fontWeight: 600 }}>{mGain != null ? (mGain > 0 ? `+${mGain} kg` : `${mGain} kg`) : "—"}</div>
                      </div>
                    </div>
                    <ResponsiveContainer width="100%" height={220}>
                      <LineChart data={chartData} margin={{ top: 5, right: 5, left: -10, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                        <XAxis dataKey="week" tick={{ fontSize: 12, fill: "#888" }} />
                        <YAxis tick={{ fontSize: 12, fill: "#888" }} unit=" kg" />
                        <Tooltip content={<CustomTooltip />} />
                        <Legend wrapperStyle={{ fontSize: 13, paddingTop: 8 }} formatter={v => <span style={{ color: "#555", fontWeight: 600 }}>{v}</span>} />
                        <Line type="monotone" dataKey="M" name="M" stroke="#f37121" strokeWidth={3} dot={{ fill: "#f37121", strokeWidth: 2, r: 5 }} activeDot={{ r: 7 }} connectNulls />
                        {hasM1RM && (
                          <Line type="monotone" dataKey="M1RM" name="M · 1RM" stroke="#0ea5e9" strokeWidth={2} dot={{ fill: "#0ea5e9", strokeWidth: 1, r: 3 }} activeDot={{ r: 5 }} />
                        )}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* New look: the locked timer card brings its own backdrop (below). */}
      {timerLocked && !theme && <div style={{ position: "fixed", inset: 0, zIndex: 49 }} />}

      {activeTimer && activeSection && (() => {
        const progress = activeSection.seconds > 0 ? timeLeft / activeSection.seconds : 0;
        const isDone = timeLeft === 0;
        // Shared by the old bar and SnelTimerBar — the buttons do exactly
        // the same thing in both looks.
        const onUnlock = () => setTimerLocked(false);
        const onPausePlay = () => { if (running) { pause(); } else { start(timeLeft, activeSection?.label ?? ""); } };
        const onRestart = () => {
          restart(activeSection.seconds, activeSection.label);
          setTimerLocked(true);
          // New look: re-pick the card's exercise(s) for the timer's own
          // week and day (what was logged meanwhile counts); colour stays.
          const c = activeSection.card;
          if (c) setActiveSection({ ...activeSection, card: { ...c, rows: timerRowsFor(activeSection.key, c.yw, c.dayIdx) } });
        };
        const onStop = () => { setActiveTimer(null); setActiveSection(null); setTimerLocked(false); NativeTimer.stop().catch(console.error); };
        // New look, input locked: the timer as a card in the middle over the
        // shared backdrop (tapping it does nothing). Unlocking hands over to
        // the bottom bar below, unchanged.
        if (theme && timerLocked) return (
          <>
            <SnelBackdrop zIndex={49} onClick={() => {}} />
            <SnelTimerCard
              theme={theme}
              look={activeSection.snel}
              label={activeSection.label}
              rows={activeSection.card?.rows ?? []}
              timeLeft={timeLeft}
              progress={progress}
              isDone={isDone}
              onUnlock={onUnlock}
              onRestart={onRestart}
              onStop={onStop}
            />
          </>
        );
        if (theme) return (
          <SnelTimerBar
            theme={theme}
            look={activeSection.snel}
            label={activeSection.label}
            timeLeft={timeLeft}
            progress={progress}
            isDone={isDone}
            running={running}
            locked={timerLocked}
            onUnlock={onUnlock}
            onPausePlay={onPausePlay}
            onRestart={onRestart}
            onStop={onStop}
          />
        );
        return (
          <div style={{
            position: "fixed", bottom: 0, left: "50%", transform: "translateX(-50%)",
            width: "calc(100% - 32px)", maxWidth: 568, background: isDone ? "#16a34a" : activeSection.accent,
            color: "#fff", padding: "14px 20px", display: "flex", alignItems: "center", gap: 14,
            boxShadow: "0 -4px 20px #0004", borderRadius: "20px 20px 0 0", transition: "background 0.3s", zIndex: 50,
            overflow: "hidden",
          }}>
            {timerLocked && (
              <div style={{ position: "absolute", inset: 0, background: isDone ? "#16a34a" : activeSection.accent, display: "flex", alignItems: "center", padding: "0 20px", gap: 14, zIndex: 1 }}>
                <div style={{ position: "relative", width: 75, height: 75, flexShrink: 0 }}>
                  <svg width="75" height="75" style={{ transform: "rotate(-90deg)" }}>
                    <circle cx="37.5" cy="37.5" r="31" fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="4" />
                    <circle cx="37.5" cy="37.5" r="31" fill="none" stroke="#fff" strokeWidth="4"
                      strokeDasharray={2 * Math.PI * 31}
                      strokeDashoffset={2 * Math.PI * 31 * (1 - progress)}
                      strokeLinecap="round"
                      style={{ transition: "stroke-dashoffset 0.9s linear" }}
                    />
                  </svg>
                  <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: isDone ? 31 : 19, fontWeight: 700 }}>
                    {isDone ? "🔔" : formatTime(timeLeft)}
                  </div>
                </div>
                <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", textAlign: "center" }}>
                  <div style={{ fontSize: 13, opacity: 0.8 }}>{activeSection.icon} {activeSection.label} rust</div>
                  {isDone && <div style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.2, marginTop: 2 }}>Rust voorbij, ga! 💪</div>}
                </div>
                <button onClick={onUnlock}
                  style={{ background: "rgba(255,255,255,0.2)", border: "none", color: "#fff", borderRadius: 8, cursor: "pointer", fontSize: 20, WebkitAppearance: "none", appearance: "none", width: 38, height: 38, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  🔓
                </button>
              </div>
            )}
            <div style={{ position: "relative", width: 75, height: 75, flexShrink: 0 }}>
              <svg width="75" height="75" style={{ transform: "rotate(-90deg)" }}>
                <circle cx="37.5" cy="37.5" r="31" fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="4" />
                <circle cx="37.5" cy="37.5" r="31" fill="none" stroke="#fff" strokeWidth="4"
                  strokeDasharray={2 * Math.PI * 31}
                  strokeDashoffset={2 * Math.PI * 31 * (1 - progress)}
                  strokeLinecap="round"
                  style={{ transition: "stroke-dashoffset 0.9s linear" }}
                />
              </svg>
              <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: isDone ? 31 : 19, fontWeight: 700 }}>
                {isDone ? "🔔" : formatTime(timeLeft)}
              </div>
            </div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", textAlign: "center" }}>
              <div style={{ fontSize: 13, opacity: 0.8 }}>{activeSection.icon} {activeSection.label} rust</div>
              {isDone && <div style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.2, marginTop: 2 }}>Rust voorbij, ga! 💪</div>}
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              {!isDone && (
                <button onClick={onPausePlay}
                  style={{ background: "rgba(255,255,255,0.2)", border: "none", color: "#fff", borderRadius: 8, cursor: "pointer", fontSize: 20, lineHeight: 1, WebkitAppearance: "none", appearance: "none", width: 38, height: 38, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  {running ? "II" : "▶"}
                </button>
              )}
              <button onClick={onRestart}
                style={{ background: "rgba(255,255,255,0.2)", border: "none", color: "#fff", borderRadius: 8, cursor: "pointer", fontSize: 20, lineHeight: 1, WebkitAppearance: "none", appearance: "none", width: 38, height: 38, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                ↺
              </button>
              <button onClick={onStop}
                style={{ background: "rgba(255,255,255,0.2)", border: "none", color: "#fff", borderRadius: 8, cursor: "pointer", fontSize: 20, lineHeight: 1, WebkitAppearance: "none", appearance: "none", width: 38, height: 38, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                ✕
              </button>
            </div>
          </div>
        );
      })()}

      {swapModal && (
        <BottomSheet
          currentExercise={swaps[sKey(swapModal.original, swapModal.week, swapModal.day)] || swapModal.original}
          exercises={(swapModal.options || KB_EXERCISES).filter((n) => n !== (swaps[sKey(swapModal.original, swapModal.week, swapModal.day)] || swapModal.original))}
          onSelect={(name) => saveSwap(swapModal.original, name, swapModal.week, swapModal.day)}
          onClose={() => setSwapModal(null)}
          theme={theme}
        />
      )}

      {summaryOpen && (() => {
        const datum = dateForDay(week, day.dag_volgorde);
        let groups = [];
        let finisherBlocks = [];
        if (day.type === "training") {
          const displayName = (ex) => swaps[sKey(ex.name, week.yw, day.dag_nummer)] ?? ex.name;
          // Same grouping as the day screen above (schema 2: supersets +
          // losse oefeningen; schema 1: barbell + spiergroep).
          const raw = usesSupersetLayout(week)
            ? [
                { title: "Superset 1", exercises: [day.barbell, ...day.spiergroep.filter(ex => ex.note === "Superset 1")] },
                { title: "Superset 2", exercises: day.spiergroep.filter(ex => ex.note === "Superset 2") },
                { title: "Losse oefeningen", exercises: day.spiergroep.filter(ex => !ex.note || (ex.note !== "Superset 1" && ex.note !== "Superset 2")) },
              ]
            : [
                { title: "Barbell hoofdoefening", exercises: [day.barbell] },
                { title: "Spiergroep oefeningen", exercises: day.spiergroep },
              ];
          groups = raw
            .map(g => ({
              title: g.title,
              rows: g.exercises
                .filter(ex => ex?.name)
                .map(displayName)
                .filter(name => { const m = weights[wKey(name, week.yw)]?.M; return m !== "" && m != null; })
                .map(name => summarizeExercise(name, week.yw, weights, prescribedReps, swaps)),
            }))
            .filter(g => g.rows.length > 0);
          // Same order, names and colours as the day screen's sections;
          // same completion key as the ExCircle tick (name + week + dag_nummer).
          finisherBlocks = [
            { kind: "mobility", title: "Mobility", icon: "🤸", accent: "#0d9488", light: "#ccfbf1", list: day.mobility },
            { kind: "kettlebell", title: "Kettlebell (Full Body)", icon: "🔔", accent: "#c05621", light: "#fed7aa", list: day.kettlebell },
            { kind: "core", title: "Core Finisher", icon: "🔥", accent: "#7c3aed", light: "#ede9fe", list: day.core },
          ]
            .map(({ list, ...b }) => ({
              ...b,
              items: list.filter(ex => ex?.name).map(ex => {
                const name = displayName(ex);
                return { name, optional: !!ex.optional, done: completedExercises.has(eKey(name, week.yw, day.dag_nummer)) };
              }),
            }))
            .filter(b => b.items.length > 0);
        }
        return (
          <DaySummarySheet
            day={day}
            weekNum={week.week}
            phase={week.phase}
            datum={datum}
            score={dayScores[datum]}
            groups={groups}
            finisherBlocks={finisherBlocks}
            swimLine={day.type === "zwemmen" ? formatSwimLine(swimLogs[datum]) : null}
            onClose={() => setSummaryOpen(false)}
            theme={theme}
            dayColor={theme ? dayColorOnDark(day.kleur) : null}
          />
        );
      })()}

      {yearSheetOpen && (
        <YearSheet
          years={schemaYears}
          currentYear={today.isoYear}
          viewYear={viewYear}
          onSelect={switchYear}
          onClose={() => setYearSheetOpen(false)}
        />
      )}

      {scorePrompt && (
        <ScorePromptModal
          dayLabel={scorePrompt.dayLabel}
          initialScore={dayScores[scorePrompt.datum]}
          onSubmit={(training, motivatie) => saveScore(scorePrompt.datum, training, motivatie)}
          onClose={() => setScorePrompt(null)}
          theme={theme}
        />
      )}

      {/* New look: progression sheet opened from a log panel's chart
          button. Same data as the Progressie card (progressieData). */}
      {theme && chartSheetEx && (
        <SnelChartSheet
          theme={theme}
          name={chartSheetEx}
          data={progressieData(chartSheetEx, schema.weeks, weights, week)}
          onClose={() => setChartSheetEx(null)}
        />
      )}

      {toast && <Toast text={toast} />}
    </div>
  );
}

// "Snel" progression sheet (mockup "Grafiek geopend", 13 Dec 2026), opened
// from the chart button in the inline log panel. Shows the Progressie card's
// own body (stats, chart, legend) for one exercise. Closes via ✕, a tap on
// the backdrop, or a swipe down on the handle. The open/close effect is
// DaySummarySheet's (scroll lock, Escape, history entry for the back
// gesture). Touches stop here so the page's pull-to-refresh never starts
// from inside the sheet.
function SnelChartSheet({ theme, name, data, onClose }) {
  useEffect(() => {
    document.body.style.overflow = "hidden";
    window.history.pushState({ chartSheet: true }, "");
    const closedViaPopstate = { current: false };
    const handlePopState = () => { closedViaPopstate.current = true; onClose(); };
    const handleKeyDown = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("keydown", handleKeyDown);
      if (!closedViaPopstate.current) window.history.back();
    };
    // Mount/unmount only — same reasoning as ScorePromptModal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swipe down on the handle: the sheet follows the finger; past 80 px it
  // closes, otherwise it snaps back.
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef(null);
  const stop = (e) => e.stopPropagation();
  const handleTouch = {
    onTouchStart: (e) => { dragStart.current = e.touches[0].clientY; setDragging(true); },
    onTouchMove: (e) => { if (dragStart.current != null) setDragY(Math.max(0, e.touches[0].clientY - dragStart.current)); },
    onTouchEnd: () => {
      if (dragStart.current == null) return;
      dragStart.current = null;
      setDragging(false);
      if (dragY > 80) onClose(); else setDragY(0);
    },
  };

  return (
    <div onTouchStart={stop} onTouchMove={stop} onTouchEnd={stop}>
      <SnelBackdrop zIndex={100} onClick={onClose} />
      <div
        role="dialog"
        aria-label={`Progressie ${name}`}
        style={{ position: "fixed", bottom: 0, left: 0, right: 0, maxWidth: 600, margin: "0 auto", background: theme.card, borderTop: `1px solid ${theme.line}`, borderRadius: "20px 20px 0 0", padding: "10px 16px calc(28px + env(safe-area-inset-bottom))", zIndex: 101, maxHeight: "85vh", overflowY: "auto", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 12, color: theme.text, fontFamily: theme.fontBody, transform: dragY ? `translateY(${dragY}px)` : undefined, transition: dragging ? "none" : "transform 0.2s ease-out" }}
      >
        <div {...handleTouch} style={{ display: "flex", justifyContent: "center", margin: "-10px -16px 0", padding: "10px 0 8px", touchAction: "none", flex: "none" }}>
          <div aria-hidden="true" style={{ width: 40, height: 4, borderRadius: 2, background: theme.phaseFuture }} />
        </div>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, padding: "0 4px" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
            <span style={{ fontFamily: theme.fontHead, fontWeight: 600, fontSize: 12, letterSpacing: 2, color: theme.accent }}>PROGRESSIE</span>
            <div style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 28, lineHeight: 1, textTransform: "uppercase", overflowWrap: "anywhere" }}>{name}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Sluiten"
            style={{ width: 44, height: 44, flex: "none", border: "none", borderRadius: 22, background: theme.line, padding: 0, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", WebkitAppearance: "none", appearance: "none" }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={theme.text2} strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <SnelProgressieBody theme={theme} {...data} />
      </div>
    </div>
  );
}

function Toast({ text }) {
  return (
    <div role="status" style={{ position: "fixed", left: 0, right: 0, bottom: 120, display: "flex", justifyContent: "center", zIndex: 400, pointerEvents: "none" }}>
      <div style={{ background: "#1a1f27", color: "#eef1f5", border: "1px solid #2a313c", borderRadius: 999, padding: "10px 18px", fontFamily: "sans-serif", fontSize: 14, fontWeight: 600, boxShadow: "0 6px 24px rgba(0,0,0,0.35)" }}>
        {text}
      </div>
    </div>
  );
}

// "Snel" timer bar (spec "Timer bar", TimerStaten.dc.html; PR 3). Look only:
// the buttons get the old bar's handlers, and the states map onto what the
// timer actually does (decision 11 Nov 2026). Every timer is one rest
// countdown — there is no work phase, so "WERK" never shows. After every
// start/restart the input is locked (as before); then the only button is
// the lock in the middle slot (= the old 🔓, unlock), the side slots stay
// empty. Unlocked: pause/play, restart, stop. Done (not designed): ring full
// in `success`, bell, "KLAAR", no pause button (as before).
// `look` = { color, icon } captured at start; null when the timer was
// started with the flag off → accent, no icon.
function SnelTimerBar({ theme, look, label, timeLeft, progress, isDone, running, locked, onUnlock, onPausePlay, onRestart, onStop }) {
  const blockColour = look?.color || theme.accent;
  const c = isDone ? theme.success : blockColour;
  const paused = !running && !isDone;
  const r = 26;
  const circ = 2 * Math.PI * r;
  const ringColor = paused ? theme.muted : c;
  const iconButton = (kind, ariaLabel, onClick, filled) => (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      style={{ width: 42, height: 44, flex: "none", padding: 0, border: "none", borderRadius: 12, background: filled ? c : theme.line, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", WebkitAppearance: "none", appearance: "none" }}
    >
      <SnelIcon kind={kind} color={filled ? theme.bg : theme.text} size={20} strokeWidth={2.2} />
    </button>
  );
  const emptySlot = <span aria-hidden="true" style={{ width: 42, height: 44, flex: "none" }} />;
  return (
    <div
      role="region"
      aria-label="Rusttimer"
      style={{ position: "fixed", left: 10, right: 10, bottom: 14, maxWidth: 580, margin: "0 auto", boxSizing: "border-box", padding: "10px 12px", borderRadius: 18, background: theme.bg, border: `1px solid ${barBorder(c)}`, boxShadow: "0 -8px 24px rgba(0,0,0,0.45)", display: "flex", alignItems: "center", gap: 12, zIndex: 50, color: theme.text, fontFamily: theme.fontBody }}
    >
      <div style={{ position: "relative", width: 64, height: 64, flex: "none" }}>
        <svg aria-hidden="true" width="64" height="64" viewBox="0 0 64 64" style={{ display: "block" }}>
          <circle cx="32" cy="32" r={r} fill="none" stroke={theme.phaseFuture} strokeWidth="5" />
          <circle
            cx="32" cy="32" r={r} fill="none" stroke={ringColor} strokeWidth="5" strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={isDone ? 0 : circ * (1 - progress)}
            transform="rotate(-90 32 32)"
            style={{ transition: "stroke-dashoffset 0.9s linear" }}
          />
        </svg>
        <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 20 }}>
          {isDone ? <SnelIcon kind="bell" color={c} size={24} /> : formatTime(timeLeft)}
        </span>
      </div>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ fontFamily: theme.fontHead, fontWeight: 600, fontSize: 12, letterSpacing: 1.5, color: paused ? theme.muted : c }}>
          {isDone ? "KLAAR" : paused ? "GEPAUZEERD" : "RUST"}
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 17, textTransform: isDone ? "none" : "uppercase", whiteSpace: "nowrap" }}>
          {!isDone && look?.icon && <SnelIcon kind={look.icon} color={blockColour} size={15} />}
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{isDone ? "Rust voorbij, ga!" : label}</span>
        </span>
      </div>
      <div style={{ display: "flex", gap: 5, flex: "none" }}>
        {locked ? (
          <>{emptySlot}{iconButton("lock", "Invoer vrijgeven", onUnlock, true)}{emptySlot}</>
        ) : (
          <>
            {isDone ? emptySlot : iconButton(running ? "pause" : "play", running ? "Pauze" : "Verder", onPausePlay, false)}
            {iconButton("restart", "Opnieuw", onRestart, false)}
            {iconButton("stop", "Stop", onStop, false)}
          </>
        )}
      </div>
    </div>
  );
}

// "Snel" timer card (mockup "Timer in het midden", 13 Dec 2026): the timer
// while the input is locked, centred over the shared backdrop instead of the
// bottom bar. Same handlers as the bar; the timer itself is unchanged.
// Locked: only the unlock button. Done while still locked: success ring +
// bell + "KLAAR", restart and stop (restart locks again, stop closes).
// `rows` = [{ num, name, value, chart }] picked at start/restart for the
// timer's own week and day (src/snel/timerExercises.js); [] → section name
// only. `chart` = the mini progression chart's points, null/absent → none.
// `look` = { color, icon } captured at start (null → accent, no icon).
function SnelTimerCard({ theme, look, label, rows, timeLeft, progress, isDone, onUnlock, onRestart, onStop }) {
  const blockColour = look?.color || theme.accent;
  const c = isDone ? theme.success : blockColour;
  // With at least one mini chart the ring shrinks to make room.
  const hasChart = rows.some(row => row.chart);
  const has1rm = rows.some(row => row.chart?.some(p => p.M1RM != null));
  const size = hasChart ? 120 : 150;
  const stroke = hasChart ? 8 : 9;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const button = (kind, ariaLabel, onClick, filled) => (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      style={{ width: 56, height: 52, flex: "none", padding: 0, border: "none", borderRadius: 14, background: filled ? c : theme.line, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", WebkitAppearance: "none", appearance: "none" }}
    >
      <SnelIcon kind={kind} color={filled ? theme.bg : theme.text} size={24} strokeWidth={2.2} />
    </button>
  );
  return (
    <div
      role="region"
      aria-label="Rusttimer"
      style={{ position: "fixed", left: 24, right: 24, top: "50%", transform: "translateY(-50%)", maxWidth: 420, margin: "0 auto", boxSizing: "border-box", padding: "20px 18px 18px", borderRadius: 24, background: theme.bg, border: `1px solid ${barBorder(c)}`, boxShadow: "0 16px 48px rgba(0,0,0,.55)", display: "flex", flexDirection: "column", alignItems: "center", gap: 14, zIndex: 50, color: theme.text, fontFamily: theme.fontBody }}
    >
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2, maxWidth: "100%" }}>
        <span style={{ fontFamily: theme.fontHead, fontWeight: 600, fontSize: 13, letterSpacing: 2, color: c }}>
          {isDone ? "KLAAR" : "RUST"}
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 8, maxWidth: "100%", minWidth: 0, fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 22, textTransform: isDone ? "none" : "uppercase", whiteSpace: "nowrap" }}>
          {!isDone && look?.icon && <SnelIcon kind={look.icon} color={blockColour} size={20} />}
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{isDone ? "Rust voorbij, ga!" : label}</span>
        </span>
      </div>
      <div style={{ position: "relative", width: size, height: size, flex: "none" }}>
        <svg aria-hidden="true" width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ display: "block" }}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={theme.phaseFuture} strokeWidth={stroke} />
          <circle
            cx={size / 2} cy={size / 2} r={r} fill="none" stroke={c} strokeWidth={stroke} strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={isDone ? 0 : circ * (1 - progress)}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: "stroke-dashoffset 0.9s linear" }}
          />
        </svg>
        <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: hasChart ? 38 : 46 }}>
          {isDone ? <SnelIcon kind="bell" color={c} size={hasChart ? 42 : 52} /> : formatTime(timeLeft)}
        </span>
      </div>
      <div style={{ display: "flex", gap: 10 }}>
        {isDone ? (
          <>{button("restart", "Opnieuw", onRestart, false)}{button("stop", "Stop", onStop, false)}</>
        ) : button("lock", "Invoer vrijgeven", onUnlock, true)}
      </div>
      {rows.length > 0 && (
        <div style={{ alignSelf: "stretch", borderTop: `1px solid ${theme.line}`, paddingTop: 12, display: "flex", flexDirection: "column", gap: hasChart ? 12 : 8 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontFamily: theme.fontHead, fontWeight: 600, fontSize: 11, letterSpacing: 1.5, color: theme.muted }}>LAATSTE KEER</span>
            {hasChart && (
              <span style={{ display: "flex", gap: 12, fontSize: 12, lineHeight: "13px", color: theme.text2 }}>
                <span style={{ display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 12, height: 3, borderRadius: 2, background: theme.accent }} />gewicht</span>
                {has1rm && <span style={{ display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 12, height: 3, borderRadius: 2, background: theme.oneRm }} />1RM</span>}
              </span>
            )}
          </div>
          {rows.map(row => (
            <div key={`${row.num}-${row.name}`} style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                <span aria-hidden="true" style={{ width: 22, height: 22, flex: "none", borderRadius: 7, background: blockColour, color: theme.bg, transform: "skewX(-8deg)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 14, lineHeight: 1 }}>{row.num}</span>
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontFamily: theme.fontBody, fontWeight: 600, fontStyle: "italic", fontSize: 15, color: theme.text }}>{row.name}</span>
                {row.value && (
                  <span style={{ flex: "none", fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 17, color: theme.text, whiteSpace: "nowrap" }}>{row.value}</span>
                )}
              </div>
              {row.chart && <SnelTimerChart theme={theme} name={row.name} points={row.chart} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// "Snel" header (redesign spec item 1). Same handlers as the old header:
// the eyebrow opens the year sheet, the title takes the 5-tap flag toggle,
// the archive keeps its "Naar <jaar>" button / "Nog geen schema" line.
function SnelHeader({ theme, week, blockWeeks, readOnly, currentYearHasSchema, currentYear, onOpenYearSheet, onGoToCurrentYear, onTitleTap }) {
  const hasRange = week.startWeek != null && week.eindWeek != null;
  const isDeload = week.phase === "Deload";
  return (
    <header style={{ padding: "20px 20px 18px", display: "flex", flexDirection: "column", gap: 12, borderBottom: `1px solid ${theme.headerLine}`, color: theme.text, fontFamily: theme.fontBody }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        {hasRange ? (
          <button
            onClick={onOpenYearSheet}
            aria-label="Kies jaar"
            style={{ minHeight: 32, padding: 0, border: "none", background: "transparent", color: theme.muted, display: "flex", alignItems: "center", gap: 6, fontFamily: theme.fontHead, fontWeight: 600, fontSize: 13, letterSpacing: 2, textTransform: "uppercase", cursor: "pointer", whiteSpace: "nowrap" }}
          >
            {readOnly ? `Archief ${week.jaar}` : week.jaar} · Week {week.startWeek}–{week.eindWeek}
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
          </button>
        ) : <span />}
        <div style={{ padding: "4px 10px", borderRadius: 8, background: isDeload ? theme.deload : theme.accent, color: theme.onAccent, fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 14, letterSpacing: 1, textTransform: "uppercase", transform: "skewX(-8deg)", whiteSpace: "nowrap" }}>
          {week.phase}
        </div>
      </div>
      <h1 onClick={onTitleTap} style={{ margin: 0, fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 44, lineHeight: 0.95, textTransform: "uppercase", letterSpacing: 0.5, whiteSpace: "nowrap" }}>
        {hasRange
          ? <>Week {week.week - week.startWeek + 1}<span style={{ color: theme.muted }}> / {week.eindWeek - week.startWeek + 1}</span></>
          : "Trainingsschema"}
      </h1>
      <PhaseBar theme={theme} weeks={blockWeeks} selectedYw={week.yw} />
      {readOnly && (
        currentYearHasSchema ? (
          <button
            onClick={onGoToCurrentYear}
            style={{ alignSelf: "flex-start", background: theme.card, color: theme.text, border: `1px solid ${theme.line2}`, borderRadius: 9, padding: "7px 14px", fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 15, textTransform: "uppercase", letterSpacing: 0.5, cursor: "pointer" }}
          >
            Naar {currentYear} →
          </button>
        ) : (
          <div style={{ fontSize: 13, fontWeight: 500, color: theme.muted }}>
            Nog geen schema voor {currentYear}
          </div>
        )
      )}
    </header>
  );
}

// Weeks of the displayed block grouped per consecutive schema_weeks.phase.
// Before the selected week = done (dimmed), the selected week = taller with
// a white outline, after = outline only; deload weeks cyan. Only the
// current group carries its name: block 37-43 has a different phase every
// week, and seven names don't fit at phone width (decision 2026-11-10).
function PhaseBar({ theme, weeks, selectedYw }) {
  const sorted = [...weeks].sort((a, b) => a.yw - b.yw);
  if (sorted.length === 0) return null;
  const groups = [];
  for (const w of sorted) {
    const last = groups[groups.length - 1];
    if (last && last.phase === w.phase) last.weeks.push(w);
    else groups.push({ phase: w.phase, weeks: [w] });
  }
  const pos = sorted.findIndex(w => w.yw === selectedYw) + 1;
  let weeksBefore = 0;
  return (
    <div role="img" aria-label={`Week ${pos} van ${sorted.length}, fase ${sorted[pos - 1]?.phase ?? ""}`} style={{ display: "flex", gap: 8, paddingTop: 4 }}>
      {groups.map((g, gi) => {
        const deload = g.phase === "Deload";
        const current = g.weeks.some(w => w.yw === selectedYw);
        const color = deload ? theme.deload : theme.accent;
        // A name wider than its group overflows inward, never off the bar:
        // groups in the right half align it to their right edge.
        const rightHalf = weeksBefore + g.weeks.length / 2 > sorted.length / 2;
        weeksBefore += g.weeks.length;
        return (
          // Every week bar the same width, deload included: the group grows
          // with its week count, and its basis is exactly its own 3px
          // inter-week gaps, so those don't eat into its bars' share.
          <div key={gi} style={{ flex: `${g.weeks.length} 1 ${3 * (g.weeks.length - 1)}px`, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ height: 13, display: "flex", justifyContent: rightHalf ? "flex-end" : "flex-start" }}>
              {current && (
                <span style={{ flex: "none", lineHeight: "13px", fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 11, letterSpacing: 1, textTransform: "uppercase", color, whiteSpace: "nowrap" }}>
                  {g.phase}
                </span>
              )}
            </div>
            <div style={{ display: "flex", gap: 3, alignItems: "flex-end", height: 10 }}>
              {g.weeks.map(w => {
                const state = w.yw < selectedYw ? "done" : w.yw === selectedYw ? "current" : "future";
                const doneColor = deload ? theme.phaseDoneDeload : theme.phaseDone;
                // Every state has a 1px border (done: in its own fill colour):
                // with flex 1 + border-box a borderless bar would start 2px
                // smaller than a bordered one and end up narrower.
                return (
                  <div key={w.yw} style={{
                    flex: 1, boxSizing: "border-box", borderRadius: 2,
                    height: state === "current" ? 10 : 6,
                    background: state === "done" ? doneColor : state === "current" ? color : "transparent",
                    border: `1px solid ${state === "current" ? theme.text : state === "future" ? (deload ? theme.phaseDoneDeload : theme.phaseFuture) : doneColor}`,
                  }} />
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── "Snel" shared pieces (spec "Shared components"); only rendered with
// the flag on. Values from docs/redesign-snel/reference/Main.dc.html.

// Line icons replacing every emoji in the redesigned blocks.
function SnelIcon({ kind, color, size = 20, strokeWidth = 2.2 }) {
  const common = { "aria-hidden": "true", width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: color, strokeWidth, strokeLinecap: "round", strokeLinejoin: "round", style: { flex: "none", display: "block" } };
  switch (kind) {
    case "mobility": return <svg {...common}><circle cx="12" cy="4.5" r="2" /><path d="M12 7v6M7 21l5-8 5 8M5 10l7-1 7 1" /></svg>;
    case "bolt": return <svg {...common}><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" /></svg>;
    case "target": return <svg {...common}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.2" fill={color} /></svg>;
    case "kettlebell": return <svg {...common}><path d="M9 9V7a3 3 0 0 1 6 0v2" /><circle cx="12" cy="15" r="6" /></svg>;
    case "flame": return <svg {...common}><path d="M12 3c.5 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-3.5 2-6 1.5 1 2.5 2.5 2.5 4.5 1-2 1.5-5.5.5-8.5z" /></svg>;
    case "trend": return <svg {...common}><path d="M3 17l6-6 4 4 8-8M15 7h6v6" /></svg>;
    case "barbell": return <svg {...common}><path d="M6 8v8M3 10v4M18 8v8M21 10v4M6 12h12" /></svg>;
    case "stopwatch": return <svg {...common}><circle cx="12" cy="13" r="8" /><path d="M12 13V9M10 2h4" /></svg>;
    case "waves": return <svg {...common}><path d="M2 8c2.5-2 4.5-2 7 0s4.5 2 7 0 4.5-2 6 0M2 13c2.5-2 4.5-2 7 0s4.5 2 7 0 4.5-2 6 0M2 18c2.5-2 4.5-2 7 0s4.5 2 7 0 4.5-2 6 0" /></svg>;
    case "check": return <svg {...common}><path d="M5 12l5 5L19 7" /></svg>;
    case "chevron": return <svg {...common}><path d="m6 9 6 6 6-6" /></svg>;
    case "arrow": return <svg {...common}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
    case "undo": return <svg {...common}><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>;
    // Timer bar (PR 3, TimerStaten.dc.html)
    case "pause": return <svg {...common}><path d="M9 5v14M15 5v14" /></svg>;
    case "play": return <svg {...common}><path d="M8 5l11 7-11 7z" /></svg>;
    case "restart": return <svg {...common}><path d="M4 12a8 8 0 1 0 2.3-5.6" /><path d="M4 4v4h4" /></svg>;
    case "stop": return <svg {...common}><path d="M6 6l12 12M18 6 6 18" /></svg>;
    case "lock": return <svg {...common}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
    case "bell": return <svg {...common}><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20a2 2 0 0 0 4 0" /></svg>;
    case "car": return <svg {...common}><path d="M5 16H3v-4l2-5h11l4 5h1v4h-2" /><path d="M9 16h6" /><circle cx="7" cy="16.5" r="2" /><circle cx="17" cy="16.5" r="2" /><path d="M6 12h13" /></svg>;
    case "umbrella": return <svg {...common}><path d="M3 11a9 7 0 0 1 18 0z" /><path d="M12 11l-3 9" /><path d="M3 21h18" /></svg>;
    case "stairs": return <svg {...common}><path d="M3 20h5v-5h5v-5h5V5h3" /></svg>;
    case "stand": return <svg {...common}><circle cx="12" cy="4.5" r="2" /><path d="M12 7v7M9 21l3-7 3 7M8 10h8" /></svg>;
    case "moon": return <svg {...common}><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /></svg>;
    case "wind": return <svg {...common}><path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h7" /></svg>;
    case "people": return <svg {...common}><circle cx="9" cy="7" r="3" /><path d="M3 20v-1a6 6 0 0 1 12 0v1" /><circle cx="17" cy="9" r="2.5" /><path d="M17 14a4.5 4.5 0 0 1 4.5 4.5V20" /></svg>;
    case "sparkle": return <svg {...common}><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" /></svg>;
    case "goal": return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M8 12l3 3 5-6" /></svg>;
    default: return null;
  }
}

// Small uppercase tag under an exercise name (BB, DB, Dropset, +gewicht
// piek, Optioneel, …). `dashed` = Optioneel's dashed outline.
function SnelTag({ bg = "transparent", fg, border, dashed, children }) {
  return (
    <span style={{ padding: "1px 6px", borderRadius: 5, border: `1px ${dashed ? "dashed" : "solid"} ${border}`, background: bg, color: fg, fontSize: 11, lineHeight: "15px", fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.5, whiteSpace: "nowrap", flexShrink: 0 }}>
      {children}
    </span>
  );
}

// Outlined set pill in the block colour. Not italic (spec).
function SnelSetPill({ theme, sets, color, dashed, mobility }) {
  return (
    <span style={{ padding: "3px 10px", borderRadius: 999, border: `1px ${dashed ? "dashed" : "solid"} ${color}`, color, fontFamily: theme.fontHead, fontWeight: 700, fontSize: 15, lineHeight: "18px", whiteSpace: "nowrap", flexShrink: 0 }}>
      {formatSnelSets(sets, { mobility })}
    </span>
  );
}

// KB "40s | 20s" split pill (spec 8: "the split pill on the row stays").
function SnelSplitPill({ theme, interval, color }) {
  return (
    <span style={{ display: "flex", borderRadius: 999, overflow: "hidden", border: `1px solid ${color}`, fontFamily: theme.fontHead, fontWeight: 700, fontSize: 15, lineHeight: "18px", whiteSpace: "nowrap", flexShrink: 0 }}>
      <span style={{ padding: "2px 9px", color }}>{interval.work}s</span>
      <span style={{ padding: "2px 9px", background: theme.line, color: theme.text2 }}>{interval.rest}s</span>
    </span>
  );
}

function Section({ theme, color, iconKind, subtitle, bodyGap, title, icon, accent, timerSeconds, timerActive, onTimerClick, children }) {
  if (theme) {
    return (
      <section style={{ background: theme.card, border: `1px solid ${theme.cardBorder}`, borderRadius: 16, padding: 12, marginBottom: 14, display: "flex", flexDirection: "column", gap: bodyGap ?? 6, fontFamily: theme.fontBody, color: theme.text }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <SnelIcon kind={iconKind} color={color} />
            <h3 style={{ margin: 0, fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 20, lineHeight: "24px", textTransform: "uppercase", letterSpacing: 0.4, whiteSpace: "nowrap" }}>{title}</h3>
            {subtitle && <span style={{ fontSize: 13, color: theme.muted, whiteSpace: "nowrap" }}>{subtitle}</span>}
          </div>
          <button
            type="button"
            onClick={onTimerClick}
            aria-pressed={timerActive ? "true" : "false"}
            aria-label={`Rusttimer ${formatSnelTimer(timerSeconds)}`}
            style={{ display: "flex", alignItems: "center", gap: 4, padding: "3px 9px", borderRadius: 8, border: "none", background: timerActive ? color : theme.text, color: theme.bg, fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 15, lineHeight: "18px", whiteSpace: "nowrap", cursor: "pointer", flexShrink: 0 }}
          >
            <SnelIcon kind="stopwatch" color={theme.bg} size={14} strokeWidth={2.6} />
            {formatSnelTimer(timerSeconds)}
          </button>
        </div>
        {children}
      </section>
    );
  }
  return (
    <div style={{ background: "#fff", borderRadius: 12, marginBottom: 12, overflow: "hidden", boxShadow: "0 1px 4px #0001" }}>
      <div style={{ padding: "14px 16px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 18 }}>{icon}</span>
          <span style={{ fontWeight: 700, fontSize: 14, color: "#1a1a1a" }}>{title}</span>
        </div>
        <button
          onClick={onTimerClick}
          style={{ background: timerActive ? accent : "#f0f0f0", border: "none", borderRadius: 8, padding: "6px 12px", cursor: "pointer", display: "flex", alignItems: "center", gap: 5, fontSize: 13, fontWeight: 600, color: timerActive ? "#fff" : "#555", transition: "all 0.15s" }}
        >
          ⏱ {formatTimerLabel(timerSeconds)}
        </button>
      </div>
      <div style={{ padding: "0 12px 12px", display: "flex", flexDirection: "column", gap: 8 }}>{children}</div>
    </div>
  );
}

// Name column of a redesigned exercise row: name (Barlow 600 italic 16,
// never dimmed) and, under it, the tags in spec order — OPTIONEEL, then
// GEWIJZIGD, equipment (supersets only), then the weight_hint/note tags.
function SnelExName({ theme, name, color, optional, swapped, type, note, originalName }) {
  const segments = note ? note.split("·").map(s => s.trim()).filter(Boolean) : [];
  const typeLabel = type === "barbell" ? "BB" : type === "dumbbell" ? "DB" : type;
  const typeColors = type === "barbell" ? { bg: theme.text, fg: theme.bg, border: theme.text }
    : type === "dumbbell" ? { bg: "#3B82F6", fg: "#FFFFFF", border: "#3B82F6" }
    : { bg: "transparent", fg: theme.text2, border: theme.phaseFuture };
  const hasTags = optional || swapped || type || segments.length > 0;
  return (
    <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
      <span style={{ fontSize: 16, lineHeight: "20px", fontWeight: 600, fontStyle: "italic", color: theme.text }}>{name}</span>
      {hasTags && (
        <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 5 }}>
          {optional && <SnelTag fg={color} border={color} dashed>Optioneel</SnelTag>}
          {swapped && <SnelTag fg={color} border={color}>Gewijzigd</SnelTag>}
          {type && <SnelTag {...typeColors}>{typeLabel}</SnelTag>}
          {segments.map((seg, i) => seg.length > 20
            ? <span key={i} style={{ fontSize: 12, lineHeight: "15px", color: theme.muted }}>{seg}</span>
            : <SnelTag key={i} {...snelHintTag(theme, seg)}>{seg}</SnelTag>)}
        </span>
      )}
      {originalName && <span style={{ fontSize: 12, lineHeight: "15px", color: theme.muted }}>↩ {originalName}</span>}
    </span>
  );
}

function ExRow({ num, name, sets, note, accent, light, optional, expanded, onToggle, weightM, weightZ, onWeightChange, repsM, repsZ, onRepsChange, prevWeightM, prevWeightZ, prevRepsM, prevRepsZ, prevWeekLabel, pr, savedM, savedZ, completed, onLongPress, swapped, originalName, hiitInterval, readOnly, theme, color, mobility, onOpenChart }) {
  const isClickable = !!onToggle;
  const hasPrev = (prevWeightM !== "" && prevWeightM != null) || (prevWeightZ !== "" && prevWeightZ != null);
  const repsNumM = repsM === "" || repsM == null ? null : Number(repsM);
  const panel = expanded && theme ? (
    <SnelLogPanel
      theme={theme}
      color={color}
      weight={weightM}
      onWeightChange={(v) => onWeightChange("M", v)}
      saved={savedM}
      reps={repsNumM}
      onRepsMinus={() => onRepsChange("M", String(Math.max(1, repsNumM - 1)))}
      onRepsPlus={() => onRepsChange("M", String(Math.min(50, (repsNumM ?? 0) + 1)))}
      readOnly={readOnly}
      hasPrev={hasPrev}
      prevLabel={prevWeekLabel || "Vorige week"}
      prevText={formatPrevText({ M: prevWeightM, repsM: prevRepsM }) ?? "—"}
      pr={pr}
      currentWeight={weightM}
      onOpenChart={onOpenChart}
      chartLabel={name}
    />
  ) : expanded && (
        <div
          style={{ background: theme ? theme.row : "#fff8f5", borderTop: theme ? `1px solid ${theme.line}` : "1px solid #f0d0b8", padding: "10px 12px 10px 48px", display: "flex", flexDirection: "column", gap: 8 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ display: "flex", gap: 20, alignItems: "center" }}>
            {["M", "Z"].map((person) => {
              const currentReps = person === "M" ? repsM : repsZ;
              const currentRepsNum = currentReps === "" || currentReps == null ? null : Number(currentReps);
              return (
              <div key={person} style={{ display: person === "Z" ? "none" : "flex", alignItems: "center", gap: 6 }}>
                <input
                  type="number"
                  disabled={readOnly}
                  step="any"
                  min={0}
                  value={person === "M" ? weightM : weightZ}
                  onChange={(e) => onWeightChange(person, e.target.value)}
                  placeholder="kg"
                  style={{ width: 70, padding: "5px 8px", borderRadius: 6, border: "1px solid #e0c8b8", fontFamily: "sans-serif", fontSize: 13, outline: "none", background: "#fff" }}
                />
                <span style={{ display: "inline-flex", width: 14, justifyContent: "center", color: "#16a34a", fontSize: 14, fontWeight: 700, lineHeight: 1, visibility: ((person === "M" && savedM) || (person === "Z" && savedZ)) ? "visible" : "hidden" }}>✓</span>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: 4 }}>
                  <button
                    type="button"
                    hidden={readOnly}
                    disabled={currentRepsNum == null}
                    onClick={() => onRepsChange(person, String(Math.max(1, currentRepsNum - 1)))}
                    style={{ width: 26, height: 26, borderRadius: 6, border: "1px solid #e0c8b8", background: "#fff", color: "#888", fontSize: 14, fontWeight: 700, lineHeight: 1, cursor: currentRepsNum == null ? "default" : "pointer", opacity: currentRepsNum == null ? 0.4 : 1 }}
                  >−</button>
                  <span style={{ minWidth: 18, textAlign: "center", fontFamily: "sans-serif", fontSize: 13, fontWeight: 700, color: theme ? theme.text : "#1a1a1a", userSelect: "none" }}>
                    {currentRepsNum ?? "–"}
                  </span>
                  <button
                    type="button"
                    hidden={readOnly}
                    onClick={() => onRepsChange(person, String(Math.min(50, (currentRepsNum ?? 0) + 1)))}
                    style={{ width: 26, height: 26, borderRadius: 6, border: "1px solid #e0c8b8", background: "#fff", color: "#888", fontSize: 14, fontWeight: 700, lineHeight: 1, cursor: "pointer" }}
                  >+</button>
                </div>
              </div>
              );
            })}
          </div>
          {(hasPrev || pr) && (
            <div style={{ fontFamily: "sans-serif", fontSize: 11, color: "#bbb" }}>
              {hasPrev && <>{prevWeekLabel || "Vorige week"} · <span style={{ color: theme ? theme.text : "#1a1a1a" }}>{prevWeightM !== "" && prevWeightM != null ? `${prevWeightM}kg${prevRepsM !== "" && prevRepsM != null ? ` × ${prevRepsM}` : ''}` : "—"}</span><span style={{ display: "none" }}> / <span style={{ color: theme ? theme.text : "#1a1a1a" }}>Z:</span> <span style={{ color: theme ? theme.text : "#1a1a1a" }}>{prevWeightZ !== "" && prevWeightZ != null ? `${prevWeightZ}kg${prevRepsZ !== "" && prevRepsZ != null ? ` × ${prevRepsZ}` : ''}` : "—"}</span></span></>}<PrText theme={theme} pr={pr} currentWeight={weightM} standalone={!hasPrev} />
            </div>
          )}
        </div>
  );
  if (theme) {
    return (
      // Contrast pass step 1: standalone rows get a 1px block-colour border
      // (38 % over the row colour); optional rows keep their dashed one.
      <div style={{ borderRadius: 12, overflow: "hidden", border: optional ? `1px dashed ${color}` : `1px solid ${rowBorder(color)}`, background: optional ? "transparent" : theme.row }}>
        <div
          style={{ minHeight: 44, boxSizing: "border-box", display: "flex", alignItems: "center", gap: 12, padding: "6px 12px", cursor: isClickable ? "pointer" : "default" }}
          onClick={onToggle}
        >
          <ExCircle theme={theme} color={color} num={num} completed={completed} accent={accent} optional={optional} onLongPress={onLongPress} />
          <SnelExName theme={theme} name={name} color={color} optional={optional} swapped={swapped} note={note} originalName={originalName} />
          {hiitInterval
            ? <SnelSplitPill theme={theme} interval={hiitInterval} color={color} />
            : <SnelSetPill theme={theme} sets={sets} color={color} dashed={optional} mobility={mobility} />}
        </div>
        {panel}
      </div>
    );
  }
  return (
    <div style={{ borderRadius: 8, overflow: "hidden", border: optional ? "1.5px dashed #f37121" : "none" }}>
      <div
        style={{ display: "flex", alignItems: "center", gap: 10, background: hexA(light, 0.33), padding: "10px 12px", cursor: isClickable ? "pointer" : "default" }}
        onClick={onToggle}
      >
        <ExCircle num={num} completed={completed} accent={accent} optional={optional} onLongPress={onLongPress} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span style={{ fontSize: 14, fontWeight: 600, color: "#1a1a1a" }}>{name}</span>
            {optional && <span style={{ fontSize: 10, background: "#fff0e6", color: "#f37121", padding: "2px 7px", borderRadius: 10, fontFamily: "sans-serif", fontWeight: 700, letterSpacing: 0.5, border: "1px solid #f37121" }}>OPTIONEEL</span>}
            {swapped && <span style={{ fontSize: 10, background: "#fff0e6", color: "#f37121", padding: "2px 7px", borderRadius: 10, fontFamily: "sans-serif", fontWeight: 700, letterSpacing: 0.5, border: "1px solid #f37121" }}>GEWIJZIGD</span>}
          </div>
          {note && <HintBadges text={note} textColor={optional ? "#f37121" : accent} />}
          {originalName && <div style={{ fontSize: 11, color: "#bbb", fontFamily: "sans-serif", marginTop: 1 }}>↩ {originalName}</div>}
        </div>
        {hiitInterval ? (
          <div style={{ display: "flex" }}>
            <div style={{ background: optional ? "#fff0e6" : "#f37121", color: optional ? "#f37121" : "#fff", border: optional ? "1px solid #f37121" : "none", padding: "4px 8px", borderRadius: "10px 0 0 10px", fontSize: 12, fontWeight: 700, fontFamily: "sans-serif", whiteSpace: "nowrap" }}>
              {hiitInterval.work}s
            </div>
            <div style={{ background: "#888", color: "#fff", padding: "4px 8px", borderRadius: "0 10px 10px 0", fontSize: 12, fontWeight: 700, fontFamily: "sans-serif", whiteSpace: "nowrap" }}>
              {hiitInterval.rest}s
            </div>
          </div>
        ) : (
          <div style={{ background: optional ? "#fff0e6" : accent, color: optional ? "#f37121" : "#fff", padding: "4px 10px", borderRadius: 20, fontSize: 12, fontWeight: 700, fontFamily: "sans-serif", whiteSpace: "nowrap", flexShrink: 0, border: optional ? "1px solid #f37121" : "none" }}>
            {sets}
          </div>
        )}
      </div>
      {panel}
    </div>
  );
}


function TypeBadge({ type }) {
  const cfg = {
    barbell:  { bg: "#1a1a1a", label: "BB" },
    dumbbell: { bg: "#3b82f6", label: "DB" },
    cable:    { bg: "#8b5cf6", label: "cable" },
    machine:  { bg: "#059669", label: "machine" },
  };
  const c = cfg[type];
  if (!c) return null;
  return <Badge bg={c.bg} color="#fff">{c.label}</Badge>;
}

// Shared pill used by TypeBadge (equipment) and HintBadges (weight hints).
function Badge({ bg, color, children }) {
  return (
    <span style={{ fontSize: 9, background: bg, color, padding: "2px 6px", borderRadius: 10, fontFamily: "sans-serif", fontWeight: 700, flexShrink: 0, whiteSpace: "nowrap" }}>
      {children}
    </span>
  );
}

// Weight hints ("+gewicht", "+5kg piek", "Focusgewicht") get a solid red pill;
// everything else ("dropset", "deload", "60-70%") a soft slate one.
function hintColors(segment) {
  if (/gewicht|^\+\d/i.test(segment)) return { bg: "#dc2626", color: "#fff" };
  return { bg: "#e2e8f0", color: "#334155" };
}

// Renders a weight_hint / note string as a row of badges, split on "·" at
// render time (the DB stores e.g. "+gewicht · dropset" as one string).
// Segments longer than 20 chars stay plain text so free-text KB/core notes
// are never squeezed into a pill. onDark: the orange schema-1 barbell card.
function HintBadges({ text, onDark, textColor }) {
  const segments = text.split("·").map(s => s.trim()).filter(Boolean);
  if (segments.length === 0) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4, marginTop: 1 }}>
      {segments.map((s, i) => {
        if (s.length > 20) return <span key={i} style={{ fontSize: 11, color: textColor, fontFamily: "sans-serif" }}>{s}</span>;
        const c = onDark ? { bg: "rgba(255,255,255,0.22)", color: "#fff" } : hintColors(s);
        return <Badge key={i} bg={c.bg} color={c.color}>{s}</Badge>;
      })}
    </div>
  );
}

function SupersetBlock({ title, exercises, accentColor, lightColor, expandedExercise, onToggle, yw, dayId, weights, savedIndicators, completedExercises, onWeightChange, onRepsChange, getEffectiveReps, toggleCompletion, personalRecords, readOnly, theme, openChartFor }) {
  return (
    <div style={theme ? { display: "flex", flexDirection: "column", gap: 6 } : { marginBottom: 8 }}>
      {theme ? (
        // Spec 6: label as plain italic text in the day colour, no pill, no line.
        <span style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 13, lineHeight: "16px", letterSpacing: 1.5, textTransform: "uppercase", color: accentColor }}>{title}</span>
      ) : (
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, paddingLeft: 4 }}>
        <div style={{ background: accentColor, color: "#fff", fontSize: 10, fontWeight: 800, letterSpacing: 1, padding: "3px 8px", borderRadius: 20, fontFamily: "sans-serif" }}>
          {title}
        </div>
        <div style={{ flex: 1, height: 1, background: hexA(accentColor, 0.25) }} />
      </div>
      )}
      <div style={theme
        ? { background: theme.row, borderRadius: 12, overflow: "hidden", border: `1px solid ${rowBorder(accentColor)}` }
        : { background: "#fff", borderRadius: 12, overflow: "hidden", border: `2px solid ${hexA(accentColor, 0.2)}` }}>
        {exercises.map((ex, i) => {
          const type = inferExerciseType(ex.name, ex.categorie);
          const k = wKey(ex.name, yw);
          const w = weights[k] || { M: "", Z: "" };
          const prevResult = findPrevWeight(ex.name, yw, weights);
          const prevW = prevResult || { M: null, Z: null };
          const hasPrev = (prevW.M !== "" && prevW.M != null) || (prevW.Z !== "" && prevW.Z != null);
          const isExpanded = expandedExercise === ex.name;
          const isCompleted = completedExercises.has(eKey(ex.name, yw, dayId));
          return (
            <div key={i}>
              {theme ? (
              <div
                style={{ minHeight: 44, boxSizing: "border-box", display: "flex", alignItems: "center", gap: 12, padding: "6px 12px", cursor: "pointer" }}
                onClick={() => onToggle(ex.name)}
              >
                <ExCircle theme={theme} color={accentColor} num={i + 1} completed={isCompleted} accent={accentColor} onLongPress={toggleCompletion ? () => toggleCompletion(ex.name, yw, dayId) : undefined} />
                <SnelExName theme={theme} name={ex.name} color={accentColor} type={type} note={ex.weight_hint} />
                <SnelSetPill theme={theme} sets={ex.sets} color={accentColor} />
              </div>
              ) : (
              <div
                style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", background: hexA(lightColor, 0.33), cursor: "pointer" }}
                onClick={() => onToggle(ex.name)}
              >
                <ExCircle num={i + 1} completed={isCompleted} accent={accentColor} onLongPress={toggleCompletion ? () => toggleCompletion(ex.name, yw, dayId) : undefined} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 14, fontWeight: 700, color: "#1a1a1a", fontFamily: "sans-serif" }}>{ex.name}</span>
                    <TypeBadge type={type} />
                  </div>
                  {ex.weight_hint && <HintBadges text={ex.weight_hint} textColor={accentColor} />}
                </div>
                <div style={{ background: accentColor, color: "#fff", padding: "4px 10px", borderRadius: 20, fontSize: 12, fontWeight: 700, fontFamily: "sans-serif", whiteSpace: "nowrap", flexShrink: 0 }}>
                  {ex.sets}
                </div>
              </div>
              )}
              {isExpanded && (() => {
                const currentReps = getEffectiveReps(ex.name, yw, "M");
                const currentRepsNum = currentReps === "" || currentReps == null ? null : Number(currentReps);
                if (theme) return (
                  <SnelLogPanel
                    theme={theme}
                    color={accentColor}
                    weight={w.M}
                    onWeightChange={(v) => onWeightChange(ex.name, yw, "M", v)}
                    saved={savedIndicators[`${ex.name}__${yw}__M`]}
                    reps={currentRepsNum}
                    onRepsMinus={() => onRepsChange(ex.name, yw, "M", String(Math.max(1, currentRepsNum - 1)))}
                    onRepsPlus={() => onRepsChange(ex.name, yw, "M", String(Math.min(50, (currentRepsNum ?? 0) + 1)))}
                    readOnly={readOnly}
                    hasPrev={hasPrev}
                    prevLabel={prevResult?.label}
                    prevText={formatPrevText(prevW) ?? "—"}
                    pr={personalRecords[ex.name]}
                    currentWeight={w.M}
                    onOpenChart={openChartFor?.(ex.name)}
                    chartLabel={ex.name}
                  />
                );
                return (
                <div style={{ background: theme ? theme.row : "#fff8f5", borderTop: theme ? `1px solid ${theme.line}` : "1px solid #f0d0b8", padding: "10px 12px 10px 52px", display: "flex", flexDirection: "column", gap: 8 }} onClick={e => e.stopPropagation()}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <input type="number" disabled={readOnly} step="any" min={0} value={w.M} onChange={e => onWeightChange(ex.name, yw, "M", e.target.value)} placeholder="kg" style={{ width: 70, padding: "5px 8px", borderRadius: 6, border: "1px solid #e0c8b8", fontFamily: "sans-serif", fontSize: 13, outline: "none", background: "#fff" }} />
                    <span style={{ display: "inline-flex", width: 14, justifyContent: "center", color: "#16a34a", fontSize: 14, fontWeight: 700, visibility: savedIndicators[`${ex.name}__${yw}__M`] ? "visible" : "hidden" }}>✓</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: 4 }}>
                      <button
                        type="button"
                        hidden={readOnly}
                        disabled={currentRepsNum == null}
                        onClick={() => onRepsChange(ex.name, yw, "M", String(Math.max(1, currentRepsNum - 1)))}
                        style={{ width: 26, height: 26, borderRadius: 6, border: "1px solid #e0c8b8", background: "#fff", color: "#888", fontSize: 14, fontWeight: 700, lineHeight: 1, cursor: currentRepsNum == null ? "default" : "pointer", opacity: currentRepsNum == null ? 0.4 : 1 }}
                      >−</button>
                      <span style={{ minWidth: 18, textAlign: "center", fontFamily: "sans-serif", fontSize: 13, fontWeight: 700, color: theme ? theme.text : "#1a1a1a", userSelect: "none" }}>
                        {currentRepsNum ?? "–"}
                      </span>
                      <button
                        type="button"
                        hidden={readOnly}
                        onClick={() => onRepsChange(ex.name, yw, "M", String(Math.min(50, (currentRepsNum ?? 0) + 1)))}
                        style={{ width: 26, height: 26, borderRadius: 6, border: "1px solid #e0c8b8", background: "#fff", color: "#888", fontSize: 14, fontWeight: 700, lineHeight: 1, cursor: "pointer" }}
                      >+</button>
                    </div>
                  </div>
                  {(hasPrev || personalRecords[ex.name]) && (
                    <div style={{ fontFamily: "sans-serif", fontSize: 11, color: "#bbb" }}>
                      {hasPrev && <>{prevResult?.label} · <span style={{ color: theme ? theme.text : "#1a1a1a" }}>{prevW.M !== "" && prevW.M != null ? `${prevW.M}kg${prevW.repsM !== "" && prevW.repsM != null ? ` × ${prevW.repsM}` : ''}` : "—"}</span></>}<PrText theme={theme} pr={personalRecords[ex.name]} currentWeight={w.M} standalone={!hasPrev} />
                    </div>
                  )}
                </div>
                );
              })()}
              {i < exercises.length - 1 && !isExpanded && theme && (
                // Spec 6: "GEEN RUST →" connector with a short day-colour bar.
                <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "2px 12px 2px 25px" }}>
                  <div style={{ width: 2, height: 16, background: accentColor }} />
                  <span style={{ fontFamily: theme.fontHead, fontWeight: 600, fontSize: 12, lineHeight: "14px", letterSpacing: 1.5, textTransform: "uppercase", color: theme.muted }}>Geen rust</span>
                  <SnelIcon kind="arrow" color={theme.muted} size={12} strokeWidth={2.4} />
                </div>
              )}
              {i < exercises.length - 1 && !isExpanded && !theme && (
                <div style={{ display: "flex", alignItems: "center", padding: "0 14px", background: "#fff" }}>
                  <div style={{ width: 28, display: "flex", justifyContent: "center" }}>
                    <div style={{ width: 2, height: 16, background: hexA(accentColor, 0.38), borderRadius: 1 }} />
                  </div>
                  <div style={{ flex: 1, paddingLeft: 10 }}>
                    <span style={{ fontSize: 9, color: accentColor, fontFamily: "sans-serif", fontWeight: 700, letterSpacing: 1 }}>GEEN RUST →</span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ExCircle({ num, completed, accent, optional, onLongPress, theme, color }) {
  const timer = useRef(null);
  const longPressed = useRef(false);
  const startPos = useRef({ x: 0, y: 0 });

  const startPress = (e) => {
    longPressed.current = false;
    // No handler (read-only archive): no haptic, no long press at all.
    if (!onLongPress) return;
    const t = e.touches?.[0];
    if (t) startPos.current = { x: t.clientX, y: t.clientY };
    timer.current = setTimeout(() => {
      longPressed.current = true;
      triggerImpact();
      onLongPress();
    }, 1000);
  };

  const cancelPress = () => clearTimeout(timer.current);

  const handleTouchMove = (e) => {
    const t = e.touches?.[0];
    if (!t) return;
    if (Math.abs(t.clientX - startPos.current.x) > 10 || Math.abs(t.clientY - startPos.current.y) > 10) cancelPress();
  };

  // Shared by both looks: the same element carries the same long press.
  const pressHandlers = {
    onMouseDown: startPress,
    onMouseUp: cancelPress,
    onTouchStart: startPress,
    onTouchEnd: cancelPress,
    onTouchMove: handleTouchMove,
    onClick: (e) => { if (longPressed.current) { longPressed.current = false; e.stopPropagation(); } },
  };

  if (theme) {
    // Spec "Number square" / "Done": skewed 26×26, filled in the block
    // colour; done = dark square, 1.5 px border, check in the block colour.
    return (
      <div
        {...pressHandlers}
        aria-label={completed ? "gedaan" : undefined}
        style={{
          width: 26, height: 26, flex: "none", boxSizing: "border-box", borderRadius: 8,
          background: completed ? theme.bg : (optional ? "transparent" : color),
          border: completed ? `1.5px solid ${color}` : (optional ? `1px dashed ${color}` : "none"),
          color: optional ? color : theme.bg,
          display: "flex", alignItems: "center", justifyContent: "center",
          fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 16, lineHeight: 1,
          transform: "skewX(-8deg)", cursor: "pointer", userSelect: "none",
        }}
      >
        {completed ? <SnelIcon kind="check" color={color} size={15} strokeWidth={3.4} /> : num}
      </div>
    );
  }

  return (
    <div
      {...pressHandlers}
      style={{
        width: 26, height: 26, borderRadius: "50%",
        background: completed ? "#16a34a" : (optional ? "transparent" : accent),
        color: completed ? "#fff" : (optional ? "#f37121" : "#fff"),
        border: completed ? "none" : (optional ? "1.5px dashed #f37121" : "none"),
        display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: completed ? 14 : 12, fontWeight: 700, fontFamily: "sans-serif",
        flexShrink: 0, cursor: "pointer", userSelect: "none",
      }}
    >
      {completed ? "✓" : num}
    </div>
  );
}

const STREK_ICONS = { trap: "🪜", sta_op: "🧍", avond: "🌙", vacuum: "💨" };
const VRIJ_ICONS  = { gezin: "👨‍👩‍👧", optioneel: "✨" };

// Rest-day / Power Hour / Boksen / Zwemmen cards in the new look: not designed yet
// (spec "Not designed yet"), same tokens, line icons instead of emoji.
const SNEL_GOAL_ICONS = { trap: "stairs", sta_op: "stand", avond: "moon", vacuum: "wind", gezin: "people", optioneel: "sparkle" };

function snelCardStyle(theme, extra) {
  return { background: theme.card, border: `1px solid ${theme.cardBorder}`, borderRadius: 16, marginBottom: 14, fontFamily: theme.fontBody, color: theme.text, ...extra };
}

function snelCardTitle(theme, color) {
  return { fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 22, lineHeight: "26px", textTransform: "uppercase", letterSpacing: 0.4, color };
}

function StretchenCard({ goals, day, theme }) {
  if (theme) {
    return (
      <div style={snelCardStyle(theme, { padding: 14 })}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
          <SnelIcon kind="car" color={theme.text2} size={30} strokeWidth={2} />
          <div>
            <div style={snelCardTitle(theme, theme.text)}>Anti-zit dag</div>
            <div style={{ fontSize: 13, color: theme.muted, marginTop: 2 }}>Blijf in beweging — geen training, wel actief</div>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {goals.length === 0 && (
            <div style={{ fontSize: 14, color: theme.muted, textAlign: "center", padding: "12px 0" }}>Geen doelen gevonden</div>
          )}
          {goals.map((g, i) => (
            <div key={i} style={{ minHeight: 44, boxSizing: "border-box", display: "flex", alignItems: "center", gap: 12, background: theme.row, borderRadius: 12, padding: "8px 12px" }}>
              <SnelIcon kind={SNEL_GOAL_ICONS[g.type] || "goal"} color={theme.text2} />
              <div style={{ flex: 1, fontSize: 15, lineHeight: 1.35, color: theme.text }}>{g.beschrijving}</div>
              {g.duur_minuten && (
                <span style={{ padding: "3px 10px", borderRadius: 999, border: `1px solid ${theme.phaseFuture}`, color: theme.text2, fontFamily: theme.fontHead, fontWeight: 700, fontSize: 15, lineHeight: "18px", whiteSpace: "nowrap", flexShrink: 0 }}>
                  {g.duur_minuten} min
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div style={{ background: "#fff", borderRadius: 14, padding: "20px", boxShadow: "0 1px 4px #0001", marginBottom: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
        <span style={{ fontSize: 32 }}>{day.emoji}</span>
        <div>
          <div style={{ fontWeight: 700, fontSize: 16, color: "#1a1a1a", fontFamily: "sans-serif" }}>Anti-zit dag</div>
          <div style={{ fontSize: 12, color: "#64748b", fontFamily: "sans-serif", marginTop: 2 }}>Blijf in beweging — geen training, wel actief</div>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {goals.length === 0 && (
          <div style={{ fontSize: 13, color: "#94a3b8", fontFamily: "sans-serif", textAlign: "center", padding: "12px 0" }}>Geen doelen gevonden</div>
        )}
        {goals.map((g, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, background: "#f8faff", borderRadius: 10, padding: "11px 14px" }}>
            <span style={{ fontSize: 20, flexShrink: 0 }}>{STREK_ICONS[g.type] || "✅"}</span>
            <div style={{ flex: 1, fontSize: 14, color: "#1e293b", fontFamily: "sans-serif", lineHeight: 1.4 }}>{g.beschrijving}</div>
            {g.duur_minuten && (
              <span style={{ fontSize: 11, fontWeight: 700, color: "#64748b", background: "#e2e8f0", borderRadius: 20, padding: "2px 8px", flexShrink: 0, fontFamily: "sans-serif" }}>
                {g.duur_minuten} min
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function VrijeDagCard({ goals, day, theme }) {
  const main   = goals.find(g => g.type === "gezin");
  const optie  = goals.find(g => g.type === "optioneel");
  if (theme) {
    return (
      <div style={snelCardStyle(theme, { padding: "24px 18px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center" })}>
        <SnelIcon kind="umbrella" color={theme.text2} size={40} strokeWidth={1.8} />
        <div style={{ ...snelCardTitle(theme, theme.text), marginTop: 12, marginBottom: 8 }}>Vrije dag</div>
        <div style={{ fontSize: 15, color: theme.text2, lineHeight: 1.5, marginBottom: optie ? 16 : 0 }}>
          {main?.beschrijving || "Tijd met het gezin staat voorop vandaag."}
        </div>
        {optie && (
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8, border: `1px solid ${theme.phaseFuture}`, borderRadius: 12, padding: "7px 14px", fontSize: 13, lineHeight: 1.35, color: theme.text2, textAlign: "left" }}>
            <SnelIcon kind="sparkle" color={theme.text2} size={14} strokeWidth={2.2} />
            <span>{optie.beschrijving}{optie.duur_minuten && <span style={{ fontWeight: 600, whiteSpace: "nowrap" }}> · {optie.duur_minuten} min</span>}</span>
          </div>
        )}
      </div>
    );
  }
  return (
    <div style={{ background: "#fff", borderRadius: 14, padding: "28px 20px", textAlign: "center", boxShadow: "0 1px 4px #0001", marginBottom: 12 }}>
      <div style={{ fontSize: 48, marginBottom: 12 }}>{day.emoji}</div>
      <div style={{ fontWeight: 700, fontSize: 18, color: "#1a1a1a", marginBottom: 8, fontFamily: "sans-serif" }}>Vrije dag</div>
      <div style={{ fontSize: 14, color: "#334155", fontFamily: "sans-serif", lineHeight: 1.6, marginBottom: optie ? 16 : 0 }}>
        {main?.beschrijving || "Tijd met het gezin staat voorop vandaag."}
      </div>
      {optie && (
        <div style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#f1f5f9", borderRadius: 20, padding: "6px 14px", fontSize: 13, color: "#64748b", fontFamily: "sans-serif" }}>
          <span>{VRIJ_ICONS.optioneel}</span>
          <span>{optie.beschrijving}</span>
          {optie.duur_minuten && <span style={{ fontWeight: 700 }}>· {optie.duur_minuten} min</span>}
        </div>
      )}
    </div>
  );
}

// Header color #ea580c is intentionally NOT the shared #f97316 used
// elsewhere for these day types — a pre-existing, known inconsistency
// carried forward unchanged (see rename plan §1, "Card copy" — flagged,
// not part of this migration's scope).
// Read-only 5-star row — empty (score undefined/0) or filled up to
// `value`. Used on PowerHourCard/BoksenCard/ZwemmenCard, the only place a saved score
// is shown outside the entry prompt itself (no dashboard, no chart —
// point 10 is explicit that this is the only display surface).
function StarRow({ value = 0, theme, size = 18 }) {
  if (theme) {
    // Score-popup rule: filled accent / empty dim outline. size: 18 on the
    // Power Hour / Boksen / Zwemmen cards, 20 on the summary's rating cards (mockup).
    return (
      <div style={{ display: "flex", gap: 3 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <svg key={n} aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill={n <= value ? theme.accent : "none"} stroke={n <= value ? theme.accent : theme.dim} strokeWidth="2" strokeLinejoin="round">
            <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
          </svg>
        ))}
      </div>
    );
  }
  return (
    <div style={{ display: "flex", gap: 2 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} style={{ fontSize: 15, color: n <= value ? "#ea580c" : "#fdba9c" }}>{n <= value ? "★" : "☆"}</span>
      ))}
    </div>
  );
}

// Score entry point shared by PowerHourCard/BoksenCard/ZwemmenCard — a two-row star
// summary (empty when no score exists yet, the visible affordance) plus a
// button that opens the same ScorePromptModal the tile long-press does.
function ScoreSummary({ score, onOpenPrompt, theme }) {
  if (theme) {
    const label = { fontSize: 13, color: theme.muted, minWidth: 90, textAlign: "right" };
    return (
      <div style={{ marginTop: 16, paddingTop: 16, borderTop: `1px solid ${theme.line}`, width: "100%" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "center", marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={label}>Training</span>
            <StarRow theme={theme} value={score?.training} />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={label}>Energie</span>
            <StarRow theme={theme} value={score?.motivatie} />
          </div>
        </div>
        {onOpenPrompt && (
          <button
            type="button"
            onClick={onOpenPrompt}
            style={{ minHeight: 44, background: theme.accent, color: theme.onAccent, border: "none", borderRadius: 10, padding: "0 20px", fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 17, textTransform: "uppercase", letterSpacing: 0.5, cursor: "pointer" }}
          >
            {score ? "Score aanpassen" : "Geef een score"}
          </button>
        )}
      </div>
    );
  }
  return (
    <div style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid #fed7aa" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "center", marginBottom: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 12, color: "#9a3412", fontFamily: "sans-serif", minWidth: 90, textAlign: "right" }}>Training</span>
          <StarRow value={score?.training} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 12, color: "#9a3412", fontFamily: "sans-serif", minWidth: 90, textAlign: "right" }}>Energie</span>
          <StarRow value={score?.motivatie} />
        </div>
      </div>
      {onOpenPrompt && (
        <button
          onClick={onOpenPrompt}
          style={{ background: "#ea580c", color: "#fff", border: "none", borderRadius: 10, padding: "10px 20px", fontSize: 13, fontWeight: 700, fontFamily: "sans-serif", cursor: "pointer" }}
        >
          {score ? "Score aanpassen" : "Geef een score"}
        </button>
      )}
    </div>
  );
}

function PowerHourCard({ day, score, onOpenPrompt, theme }) {
  if (theme) {
    return (
      <div style={snelCardStyle(theme, { padding: "24px 18px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center" })}>
        <SnelIcon kind="stopwatch" color={theme.accent} size={40} strokeWidth={1.9} />
        <div style={{ ...snelCardTitle(theme, theme.accent), marginTop: 12, marginBottom: 8 }}>Power Hour</div>
        <div style={{ fontSize: 15, color: theme.text2, lineHeight: 1.5, marginBottom: 12 }}>Externe sportzaal — buiten dit trainingsschema.</div>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 6, border: `1px solid ${theme.accent}`, borderRadius: 999, padding: "4px 12px", color: theme.accent, fontFamily: theme.fontHead, fontWeight: 700, fontSize: 15 }}>
          <SnelIcon kind="stopwatch" color={theme.accent} size={14} strokeWidth={2.4} />
          <span>HIIT</span>
        </div>
        <ScoreSummary theme={theme} score={score} onOpenPrompt={onOpenPrompt} />
      </div>
    );
  }
  return (
    <div style={{ background: "#fff7ed", border: "2px solid #fed7aa", borderRadius: 14, padding: "28px 20px", textAlign: "center", boxShadow: "0 1px 4px #0001", marginBottom: 12 }}>
      <div style={{ fontSize: 48, marginBottom: 12 }}>{day.emoji}</div>
      <div style={{ fontWeight: 700, fontSize: 18, color: "#ea580c", marginBottom: 8, fontFamily: "sans-serif" }}>Power Hour</div>
      <div style={{ fontSize: 14, color: "#7c2d12", fontFamily: "sans-serif", lineHeight: 1.5, marginBottom: 12 }}>
        Externe sportzaal — buiten dit trainingsschema.
      </div>
      <div style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#ffedd5", borderRadius: 20, padding: "5px 14px", fontSize: 12, color: "#9a3412", fontFamily: "sans-serif", fontWeight: 600 }}>
        <span>🕐</span><span>HIIT</span>
      </div>
      <ScoreSummary score={score} onOpenPrompt={onOpenPrompt} />
    </div>
  );
}

function BoksenCard({ day, score, onOpenPrompt, theme }) {
  if (theme) {
    return (
      <div style={snelCardStyle(theme, { padding: "24px 18px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center" })}>
        <SnelIcon kind="bolt" color={theme.accent} size={40} strokeWidth={1.9} />
        <div style={{ ...snelCardTitle(theme, theme.accent), marginTop: 12, marginBottom: 8 }}>Boksen</div>
        <div style={{ fontSize: 15, color: theme.text2, lineHeight: 1.5, marginBottom: 12 }}>Boksen in Beverwijk</div>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 6, border: `1px solid ${theme.accent}`, borderRadius: 999, padding: "4px 12px", color: theme.accent, fontFamily: theme.fontHead, fontWeight: 700, fontSize: 15 }}>
          <SnelIcon kind="bolt" color={theme.accent} size={14} strokeWidth={2.4} />
          <span>Boksen &amp; Zaktraining</span>
        </div>
        <ScoreSummary theme={theme} score={score} onOpenPrompt={onOpenPrompt} />
      </div>
    );
  }
  return (
    <div style={{ background: "#fff7ed", border: "2px solid #fed7aa", borderRadius: 14, padding: "28px 20px", textAlign: "center", boxShadow: "0 1px 4px #0001", marginBottom: 12 }}>
      <div style={{ fontSize: 48, marginBottom: 12 }}>{day.emoji}</div>
      <div style={{ fontWeight: 700, fontSize: 18, color: "#ea580c", marginBottom: 8, fontFamily: "sans-serif" }}>Boksen</div>
      <div style={{ fontSize: 14, color: "#7c2d12", fontFamily: "sans-serif", lineHeight: 1.5, marginBottom: 12 }}>
        Boksen in Beverwijk
      </div>
      <div style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#ffedd5", borderRadius: 20, padding: "5px 14px", fontSize: 12, color: "#9a3412", fontFamily: "sans-serif", fontWeight: 600 }}>
        <span>🥊</span><span>Boksen &amp; Zaktraining</span>
      </div>
      <ScoreSummary score={score} onOpenPrompt={onOpenPrompt} />
    </div>
  );
}

// Swim day (dag_van_week 'zwemmen' via week_overrides). Same shell as
// BoksenCard plus the swim log: minutes and metres, saved without a button
// the way the weight panel saves (FitnessSchema handleSwimChange). `values`
// are the strings shown (draft, else the stored row); `hint` is
// swimAction(draft).kind while a draft exists.
const SWIM_HINTS = {
  needsMinutes: "Vul ook de minuten in om op te slaan",
  invalid: "Alleen getallen, bijvoorbeeld 25 of 22,5",
};

function ZwemmenCard({ day, datum, score, onOpenPrompt, theme, values, hint, saved, readOnly, onChange }) {
  const hintText = SWIM_HINTS[hint] || null;
  const fields = [
    { key: "min", unit: "min", label: "Duur in minuten", inputMode: "decimal" },
    { key: "m", unit: "m", label: "Afstand in meters", inputMode: "numeric" },
  ];
  if (theme) {
    return (
      <div style={snelCardStyle(theme, { padding: "24px 18px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center" })}>
        <SnelIcon kind="waves" color={theme.accent} size={40} strokeWidth={1.9} />
        <div style={{ ...snelCardTitle(theme, theme.accent), marginTop: 12, marginBottom: 8 }}>Zwemmen</div>
        <div style={{ fontSize: 15, color: theme.text2, lineHeight: 1.5, marginBottom: 14 }}>Banen zwemmen</div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", maxWidth: 320 }}>
          {fields.map((f) => (
            <label key={f.key} style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", height: 44, boxSizing: "border-box", border: `1px solid ${theme.accent}`, borderRadius: 10, background: theme.bg, padding: "0 12px", gap: 6, opacity: readOnly ? 0.6 : 1 }}>
              <input
                type="text"
                inputMode={f.inputMode}
                autoComplete="off"
                disabled={readOnly}
                value={values[f.key]}
                onChange={(e) => onChange(datum, f.key, e.target.value)}
                aria-label={f.label}
                data-swim={f.key}
                style={{ flex: 1, minWidth: 0, width: "100%", border: "none", background: "transparent", color: theme.text, padding: 0, fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 22, outline: "none", textAlign: "right" }}
              />
              <span style={{ fontSize: 14, color: theme.muted, fontFamily: theme.fontBody }}>{f.unit}</span>
            </label>
          ))}
          <span role="status" aria-label={saved ? "Opgeslagen" : undefined} style={{ width: 28, height: 28, flex: "none", display: "flex", alignItems: "center", justifyContent: "center", visibility: saved ? "visible" : "hidden" }}>
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={theme.success} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L19 7" /></svg>
          </span>
        </div>
        {hintText && <div data-swim-hint style={{ fontSize: 12, color: theme.muted, marginTop: 8 }}>{hintText}</div>}
        <ScoreSummary theme={theme} score={score} onOpenPrompt={onOpenPrompt} />
      </div>
    );
  }
  return (
    <div style={{ background: "#fff7ed", border: "2px solid #fed7aa", borderRadius: 14, padding: "28px 20px", textAlign: "center", boxShadow: "0 1px 4px #0001", marginBottom: 12 }}>
      <div style={{ fontSize: 48, marginBottom: 12 }}>{day.emoji}</div>
      <div style={{ fontWeight: 700, fontSize: 18, color: "#ea580c", marginBottom: 8, fontFamily: "sans-serif" }}>Zwemmen</div>
      <div style={{ fontSize: 14, color: "#7c2d12", fontFamily: "sans-serif", lineHeight: 1.5, marginBottom: 12 }}>
        Banen zwemmen
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
        {fields.map((f) => (
          <label key={f.key} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontFamily: "sans-serif", fontSize: 13, color: "#9a3412" }}>
            <input
              type="text"
              inputMode={f.inputMode}
              autoComplete="off"
              disabled={readOnly}
              value={values[f.key]}
              onChange={(e) => onChange(datum, f.key, e.target.value)}
              aria-label={f.label}
              data-swim={f.key}
              style={{ width: 64, padding: "5px 8px", borderRadius: 6, border: "1px solid #e0c8b8", fontFamily: "sans-serif", fontSize: 13, outline: "none", background: "#fff", textAlign: "right" }}
            />
            {f.unit}
          </label>
        ))}
        <span role="status" aria-label={saved ? "Opgeslagen" : undefined} style={{ width: 16, color: "#16a34a", fontWeight: 900, visibility: saved ? "visible" : "hidden" }}>✓</span>
      </div>
      {hintText && <div data-swim-hint style={{ fontSize: 12, color: "#9a3412", fontFamily: "sans-serif", marginTop: 8 }}>{hintText}</div>}
      <ScoreSummary score={score} onOpenPrompt={onOpenPrompt} />
    </div>
  );
}

// Line icons for the redesigned day strip (spec item 3), for days without
// a silhouette (src/snel/dayArt.js): rest days, boksen (lightning bolt, not
// designed yet) and a training day whose name matches no muscle group.
// power_hour and zwemmen (stopwatch, three waves) are only used if their
// silhouette is ever removed from dayArt.js.
function DayTileIcon({ kind, color }) {
  const common = { "aria-hidden": "true", height: 18, viewBox: "0 0 24 24", fill: "none", stroke: color, strokeLinecap: "round", strokeLinejoin: "round" };
  switch (kind) {
    case "training": return <svg {...common} width="18" strokeWidth="2.2"><path d="M6 8v8M3 10v4M18 8v8M21 10v4M6 12h12" /></svg>;
    case "auto": return <svg {...common} width="20" strokeWidth="2"><path d="M5 16H3v-4l2-5h11l4 5h1v4h-2" /><path d="M9 16h6" /><circle cx="7" cy="16.5" r="2" /><circle cx="17" cy="16.5" r="2" /><path d="M6 12h13" /></svg>;
    case "strand": return <svg {...common} width="18" strokeWidth="2"><path d="M3 11a9 7 0 0 1 18 0z" /><path d="M12 11l-3 9" /><path d="M3 21h18" /></svg>;
    case "power_hour": return <svg {...common} width="18" strokeWidth="2.2"><circle cx="12" cy="13" r="8" /><path d="M12 13V9M10 2h4" /></svg>;
    case "boksen": return <svg {...common} width="18" strokeWidth="2.2"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" /></svg>;
    case "zwemmen": return <svg {...common} width="18" strokeWidth="2.2"><path d="M2 8c2.5-2 4.5-2 7 0s4.5 2 7 0 4.5-2 6 0M2 13c2.5-2 4.5-2 7 0s4.5 2 7 0 4.5-2 6 0M2 18c2.5-2 4.5-2 7 0s4.5 2 7 0 4.5-2 6 0" /></svg>;
    default: return null;
  }
}

function WeekDayTile({ theme, day, isSelected, isToday, isCompleted, onSelect, onLongPress, onOpenSummary }) {
  const timer = useRef(null);
  const longPressed = useRef(false);
  const startPos = useRef({ x: 0, y: 0 });
  const isRust = day.type === "rust";
  const isSpecialActivity = isSpecialActivityType(day.type);
  const tileColor = day.kleur || (day.dag_nummer ? dayColors[day.dag_nummer].accent : null) || (isSpecialActivity ? "#f97316" : "#94a3b8");

  const startPress = (e) => {
    // Rest days have nothing to complete or score. power_hour/boksen used
    // to be excluded here too (a deliberate "wasted haptic" guard, back
    // when long-press did nothing for these types) — now it opens the
    // star-score prompt, so the gesture does something and the guard no
    // longer applies to them.
    if (isRust || !onLongPress) return;
    longPressed.current = false;
    const t = e.touches?.[0];
    if (t) startPos.current = { x: t.clientX, y: t.clientY };
    timer.current = setTimeout(() => { longPressed.current = true; triggerImpact(); onLongPress(); }, 1000);
  };
  const cancelPress = () => clearTimeout(timer.current);
  const handleMove = (e) => {
    const t = e.touches?.[0];
    if (!t) return;
    if (Math.abs(t.clientX - startPos.current.x) > 10 || Math.abs(t.clientY - startPos.current.y) > 10) cancelPress();
  };

  // Shared by both looks (theme = redesign tokens, null = old look) so the
  // gestures can't drift apart: the tile's long press / select, and the
  // summary tab's stop-everything handlers.
  const tileHandlers = {
    onMouseDown: startPress, onMouseUp: cancelPress,
    onTouchStart: startPress, onTouchEnd: cancelPress, onTouchMove: handleMove,
    onClick: () => { if (longPressed.current) { longPressed.current = false; return; } onSelect(); },
  };
  const summaryTabHandlers = {
    role: "button",
    tabIndex: 0,
    "aria-label": "Samenvatting van de training",
    onMouseDown: (e) => e.stopPropagation(),
    onMouseUp: (e) => e.stopPropagation(),
    onTouchStart: (e) => e.stopPropagation(),
    onTouchMove: (e) => e.stopPropagation(),
    onTouchEnd: (e) => e.stopPropagation(),
    onClick: (e) => { e.stopPropagation(); onOpenSummary(); },
    onKeyDown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onOpenSummary(); } },
  };

  if (theme) {
    const tint = isSelected ? theme.accent : null;
    // Silhouette when the day has art (src/snel/dayArt.js), otherwise the
    // line icon. Done keeps the icon (accent) and adds the check badge.
    const art = dayArtFor(day);
    const icon = day.type === "training" ? "training"
      : day.type === "power_hour" ? "power_hour"
      : day.type === "boksen" ? "boksen"
      : day.type === "zwemmen" ? "zwemmen"
      : day.naam === "Anti-zit" ? "auto" : "strand";
    const iconColor = (isCompleted || isSelected) ? theme.accent : (isRust ? theme.dim : theme.muted);
    return (
      <button
        {...tileHandlers}
        aria-pressed={isSelected}
        aria-label={day.naam || day.dag_label}
        style={{
          position: "relative", minWidth: 0, minHeight: 74, boxSizing: "border-box",
          padding: "11px 1px 7px", borderRadius: 12,
          border: `1px solid ${isSelected ? theme.accent : theme.cardBorder}`,
          background: isSelected ? theme.selectedTile : theme.card,
          display: "flex", flexDirection: "column", alignItems: "center", gap: 6,
          cursor: "pointer", userSelect: "none", fontFamily: theme.fontBody,
        }}
      >
        {isToday && <span aria-hidden="true" style={{ position: "absolute", top: 4, left: "50%", width: 5, height: 5, marginLeft: -2.5, borderRadius: 3, background: theme.accent }} />}
        <span style={{ fontFamily: theme.fontHead, fontWeight: 700, fontSize: 15, lineHeight: "18px", textTransform: "uppercase", color: tint || (isRust ? theme.muted : theme.text2) }}>
          {day.dag_label}
        </span>
        <span aria-hidden="true" style={{ height: 30, display: "flex", alignItems: "center", justifyContent: "center", color: iconColor }}>
          {art
            ? <span data-tile-silhouette style={{ width: 30, height: 30, background: "currentColor", WebkitMaskImage: `url("${art.silhouette}")`, maskImage: `url("${art.silhouette}")`, WebkitMaskSize: "contain", maskSize: "contain", WebkitMaskRepeat: "no-repeat", maskRepeat: "no-repeat", WebkitMaskPosition: "center", maskPosition: "center" }} />
            : <DayTileIcon kind={icon} color={iconColor} />}
        </span>
        {isCompleted && (
          <span aria-hidden="true" data-tile-done style={{ position: "absolute", top: -6, right: -6, width: 18, height: 18, borderRadius: 9, background: theme.accent, boxShadow: `0 0 0 2px ${theme.bg}`, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1 }}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={theme.onAccent} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L19 7" /></svg>
          </span>
        )}
        {onOpenSummary && (
          <a
            {...summaryTabHandlers}
            style={{ position: "absolute", left: "50%", bottom: -18, width: 44, height: 32, marginLeft: -22, display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 1, cursor: "pointer" }}
          >
            <span style={{ width: 30, height: 18, borderRadius: "0 0 9px 9px", background: theme.accent, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={theme.onAccent} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </span>
          </a>
        )}
      </button>
    );
  }

  return (
    <button
      {...tileHandlers}
      style={{
        display: "flex", flexDirection: "column", alignItems: "center",
        padding: "0 2px 6px", borderRadius: 10,
        border: isSelected ? `2px solid ${tileColor}` : isToday ? "2px solid #ddd" : "2px solid transparent",
        cursor: "pointer", background: isSelected ? (day.dag_nummer ? dayColors[day.dag_nummer].bg : hexA(tileColor, 0.15)) : "#fff",
        boxShadow: isSelected ? `0 2px 8px ${hexA(tileColor, 0.25)}` : "0 1px 3px rgba(0,0,0,0.06)",
        userSelect: "none", minWidth: 0,
        ...(onOpenSummary ? { position: "relative" } : {}),
      }}
    >
      {/* Today dot zone — fixed 8px, always present */}
      <div style={{ height: 8, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {isToday && <div style={{ width: 5, height: 5, borderRadius: "50%", background: "#f37121" }} />}
      </div>

      {/* Day label — fixed 16px */}
      <div style={{ height: 16, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700, color: isSelected ? tileColor : "#aaa", letterSpacing: 0.5, fontFamily: "sans-serif" }}>
        {day.dag_label}
      </div>

      {/* Emoji / checkmark — fixed 24px */}
      <div style={{ height: 24, display: "flex", alignItems: "center", justifyContent: "center", opacity: isRust ? 0.45 : 1 }}>
        {isCompleted
          ? <span style={{ fontSize: 14, fontWeight: 900, color: "#16a34a", lineHeight: 1 }}>✓</span>
          : <span style={{ fontSize: 16, lineHeight: 1 }}>{day.emoji}</span>
        }
      </div>

      {/* Separator zone — fixed 7px, rust dot centered inside */}
      <div style={{ height: 7, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {isRust && <div style={{ width: 4, height: 4, borderRadius: "50%", background: "#94a3b8" }} />}
      </div>

      {/* Name zone — fixed 30px (3 × 10px lines), always 3 rows so all tiles align */}
      <div style={{ height: 30, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-start", overflow: "hidden", fontSize: 10, fontWeight: 700, lineHeight: "10px", fontFamily: "sans-serif", color: isSpecialActivity ? "#f97316" : isRust ? "#94a3b8" : tileColor }}>
        {(() => { const words = (day.naam || "").split(" "); while (words.length < 3) words.push(" "); return words.map((w, i) => <div key={i}>{w}</div>); })()}
      </div>

      {/* Day summary tab — hangs from the selected tile's bottom border
          into the 16px gap above the first card. The outer element is a
          44px-wide invisible hit area; every pointer event stops here so
          a tap never starts the tile's long-press timer, re-selects the
          tile, or starts a pull-to-refresh. */}
      {onOpenSummary && (
        <a
          {...summaryTabHandlers}
          style={{ position: "absolute", left: "50%", bottom: -18, width: 44, height: 32, marginLeft: -22, display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 1, cursor: "pointer" }}
        >
          <div style={{ width: 30, height: 18, borderRadius: "0 0 9px 9px", background: tileColor, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </div>
        </a>
      )}
    </button>
  );
}

function DayButton({ day, isSelected, isCompleted, colors, onSelect, onLongPress }) {
  const c = colors;
  const timer = useRef(null);
  const longPressed = useRef(false);
  const startPos = useRef({ x: 0, y: 0 });

  const startPress = (e) => {
    longPressed.current = false;
    const t = e.touches?.[0];
    if (t) startPos.current = { x: t.clientX, y: t.clientY };
    timer.current = setTimeout(() => {
      longPressed.current = true;
      triggerImpact();
      onLongPress();
    }, 1000);
  };

  const cancelPress = () => clearTimeout(timer.current);

  const handleTouchMove = (e) => {
    const t = e.touches?.[0];
    if (!t) return;
    if (Math.abs(t.clientX - startPos.current.x) > 10 || Math.abs(t.clientY - startPos.current.y) > 10) cancelPress();
  };

  return (
    <button
      onMouseDown={startPress}
      onMouseUp={cancelPress}
      onTouchStart={startPress}
      onTouchEnd={cancelPress}
      onTouchMove={handleTouchMove}
      onClick={() => { if (longPressed.current) { longPressed.current = false; return; } onSelect(); }}
      style={{
        padding: "10px 6px",
        borderRadius: 10,
        border: isSelected ? `2px solid ${c.accent}` : "2px solid transparent",
        cursor: "pointer",
        background: isSelected ? c.bg : "#fff",
        textAlign: "center",
        transition: "all 0.15s",
        boxShadow: isSelected ? `0 2px 8px ${c.accent}33` : "0 1px 3px #0001",
        userSelect: "none",
      }}
    >
      <div style={{ position: "relative", display: "inline-block" }}>
        <div style={{ fontSize: 20 }}>{day.emoji}</div>
        {isCompleted && (
          <div style={{ position: "absolute", top: -4, right: -6, background: "#16a34a", color: "#fff", borderRadius: "50%", width: 14, height: 14, fontSize: 9, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900 }}>✓</div>
        )}
      </div>
      <div style={{ fontSize: 10, fontFamily: "sans-serif", fontWeight: 600, color: isSelected ? c.accent : "#888", marginTop: 2, lineHeight: 1.2 }}>
        {day.name}
      </div>
    </button>
  );
}

function SwipeableRow({ onSwipeRight, onSwipeLeft, children, theme }) {
  const startX = useRef(null);
  const startY = useRef(null);
  const swiped = useRef(false);
  const isMouseDown = useRef(false);
  const [offsetX, setOffsetX] = useState(0);

  const onStart = (e) => {
    const p = e.touches?.[0] || e;
    startX.current = p.clientX;
    startY.current = p.clientY;
    swiped.current = false;
  };

  const onMove = (e) => {
    if (startX.current === null || swiped.current) return;
    const p = e.touches?.[0] || e;
    const dx = p.clientX - startX.current;
    const dy = Math.abs(p.clientY - startY.current);
    if (dy > 30) { startX.current = null; setOffsetX(0); return; }
    if (dx > 0 && onSwipeRight) {
      setOffsetX(Math.min(dx, 80));
      if (dx >= 60) {
        swiped.current = true;
        startX.current = null;
        setOffsetX(0);
        onSwipeRight();
      }
    } else if (dx < 0 && onSwipeLeft) {
      setOffsetX(Math.max(dx, -80));
      if (dx <= -60) {
        swiped.current = true;
        startX.current = null;
        setOffsetX(0);
        onSwipeLeft();
      }
    } else {
      startX.current = null;
      setOffsetX(0);
    }
  };

  const onEnd = () => { isMouseDown.current = false; startX.current = null; setOffsetX(0); };

  return (
    <div style={{ position: "relative", overflow: "hidden" }}>
      {onSwipeLeft && offsetX < 0 && (
        <div style={{ position: "absolute", right: 0, top: 0, bottom: 0, display: "flex", alignItems: "center", paddingRight: 16, color: theme ? theme.peak.text : "#dc2626", fontSize: 13, fontWeight: 700, fontFamily: theme ? theme.fontBody : "sans-serif" }}>
          ↩ Terug
        </div>
      )}
      <div
        onMouseDown={(e) => { isMouseDown.current = true; onStart(e); }}
        onMouseMove={(e) => { if (isMouseDown.current) onMove(e); }}
        onMouseUp={onEnd}
        onTouchStart={onStart}
        onTouchMove={onMove}
        onTouchEnd={onEnd}
        onClick={(e) => { if (swiped.current) { swiped.current = false; e.stopPropagation(); } }}
        style={{ transform: `translateX(${offsetX}px)`, transition: offsetX === 0 ? "transform 0.2s" : "none" }}
      >
        {children}
      </div>
    </div>
  );
}

// TRAINING_SCORE_DESCRIPTIONS / ENERGY_SCORE_DESCRIPTIONS: src/scoreDescriptions.js.
const TRAINING_SCORE_QUESTION = "Hoe ging de training?";
const ENERGY_SCORE_QUESTION = "Hoe was je energie voor de training?";

// Interactive 1-5 star row for ScorePromptModal — tap a star to set the
// value. Distinct from the read-only StarRow on PowerHourCard/BoksenCard/ZwemmenCard,
// which only ever displays a saved score.
function StarPicker({ label, value, onChange, descriptions }) {
  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ fontFamily: "sans-serif", fontSize: 14, color: "#1a1a1a", marginBottom: 8, textAlign: "center" }}>{label}</div>
      <div style={{ display: "flex", justifyContent: "center", gap: 6 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(n)}
            style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 30, color: n <= value ? "#f37121" : "#ddd", lineHeight: 1, WebkitAppearance: "none", appearance: "none" }}
          >
            {n <= value ? "★" : "☆"}
          </button>
        ))}
      </div>
      {/* Reserves two lines' worth of height up front (the two longest
          descriptions wrap at this modal's width; the shortest doesn't) so
          the star row above never shifts when a shorter or longer
          description swaps in on tap. */}
      <div style={{ fontFamily: "sans-serif", fontSize: 12, color: "#999", textAlign: "center", marginTop: 8, lineHeight: 1.4, minHeight: 34 }}>
        {value > 0 ? descriptions[value] : ""}
      </div>
    </div>
  );
}

// Point 10: centred overlay for the two-question session score, opened by
// the long-press that already marks a day complete (training) or by the
// tile long-press / card button on Power Hour and Boksen days, which have
// no other completion state. A new component, not a BottomSheet
// adaptation — that slides up from the bottom, which is the wrong pattern
// for a form the user is asked to fill in, not a list to pick from.
//
// Scroll-lock, Escape, and Android back-gesture handling are all new
// here — BottomSheet has none of the three. The back-gesture fix needs no
// native dependency (@capacitor/app is not installed): pushing a dummy
// history entry makes the WebView's own canGoBack() true, so a hardware
// back press or back gesture fires `popstate` and closes this overlay
// instead of the app's default (no router, no other history anywhere in
// this app) fallback of exiting/minimizing. See the effect below for why
// the cleanup only calls history.back() when we did NOT arrive via that
// popstate — otherwise it would consume a second, unrelated entry.
//
// No focus trap: this app is touch-primary, no component anywhere manages
// focus, and adding one here would be new scope beyond what this feature
// needs.
function ScorePromptModal({ dayLabel, initialScore, onSubmit, onClose, theme }) {
  const [training, setTraining] = useState(initialScore?.training ?? 0);
  const [motivatie, setMotivatie] = useState(initialScore?.motivatie ?? 0);

  useEffect(() => {
    document.body.style.overflow = "hidden";
    window.history.pushState({ scorePrompt: true }, "");
    const closedViaPopstate = { current: false };
    const handlePopState = () => { closedViaPopstate.current = true; onClose(); };
    const handleKeyDown = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("keydown", handleKeyDown);
      // Closed via any path OTHER than the back gesture (backdrop, submit,
      // this component simply unmounting) — the entry pushed above is
      // still sitting there, unconsumed, and would otherwise eat a later,
      // unrelated back-press. Listeners are already removed, so the
      // popstate this causes can't re-trigger handlePopState.
      if (!closedViaPopstate.current) window.history.back();
    };
    // Mount/unmount only — onClose is stable enough for this file's own
    // convention (see e.g. the swap/timer effects), and re-running this
    // on every render would push a new history entry each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canSubmit = training > 0 && motivatie > 0;

  if (theme) {
    return (
      <SnelScorePopup
        theme={theme}
        dayLabel={dayLabel}
        training={training}
        motivatie={motivatie}
        onTraining={setTraining}
        onMotivatie={setMotivatie}
        trainingLabel={TRAINING_SCORE_QUESTION}
        energyLabel={ENERGY_SCORE_QUESTION}
        trainingDescriptions={TRAINING_SCORE_DESCRIPTIONS}
        energyDescriptions={ENERGY_SCORE_DESCRIPTIONS}
        canSubmit={canSubmit}
        onSubmit={onSubmit}
        onClose={onClose}
      />
    );
  }

  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "#0007", zIndex: 100 }} />
      <div style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%, -50%)", background: "#fff", borderRadius: 18, padding: "24px 20px", zIndex: 101, width: "calc(100% - 48px)", maxWidth: 340, boxShadow: "0 10px 40px rgba(0,0,0,0.25)" }}>
        {dayLabel && (
          <div style={{ textAlign: "center", fontFamily: "sans-serif", fontSize: 12, color: "#999", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 16 }}>{dayLabel}</div>
        )}
        <StarPicker label={TRAINING_SCORE_QUESTION} value={training} onChange={setTraining} descriptions={TRAINING_SCORE_DESCRIPTIONS} />
        <StarPicker label={ENERGY_SCORE_QUESTION} value={motivatie} onChange={setMotivatie} descriptions={ENERGY_SCORE_DESCRIPTIONS} />
        <button
          onClick={() => canSubmit && onSubmit(training, motivatie)}
          disabled={!canSubmit}
          style={{ width: "100%", background: canSubmit ? "#f37121" : "#f3d9c4", color: "#fff", border: "none", borderRadius: 10, padding: "12px", fontSize: 15, fontWeight: 700, fontFamily: "sans-serif", cursor: canSubmit ? "pointer" : "default", marginTop: 4 }}
        >
          Opslaan
        </button>
      </div>
    </>
  );
}

// Year picker opened from the header eyebrow: every year that has a
// schema, newest first, the current ISO year marked. Same open/close
// mechanics as ScorePromptModal (scroll lock, Escape, back gesture via a
// pushed history entry that is popped again on any other close).
function YearSheet({ years, currentYear, viewYear, onSelect, onClose }) {
  useEffect(() => {
    document.body.style.overflow = "hidden";
    window.history.pushState({ yearSheet: true }, "");
    const closedViaPopstate = { current: false };
    const handlePopState = () => { closedViaPopstate.current = true; onClose(); };
    const handleKeyDown = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("keydown", handleKeyDown);
      if (!closedViaPopstate.current) window.history.back();
    };
    // Mount/unmount only — same reasoning as ScorePromptModal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "#0007", zIndex: 100 }} />
      <div role="dialog" aria-label="Kies jaar" style={{ position: "fixed", left: 0, right: 0, bottom: 0, background: "#fff", borderRadius: "20px 20px 0 0", padding: "20px 16px 28px", zIndex: 101, maxWidth: 600, margin: "0 auto", boxShadow: "0 -10px 40px rgba(0,0,0,0.2)", fontFamily: "sans-serif" }}>
        <div style={{ fontSize: 12, color: "#999", textTransform: "uppercase", letterSpacing: 0.5, textAlign: "center", marginBottom: 14 }}>Jaar</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {years.map((y) => {
            const selected = y === viewYear;
            const isCurrent = y === currentYear;
            return (
              <button
                key={y}
                onClick={() => onSelect(y)}
                style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "14px 16px", borderRadius: 12, border: selected ? `2px solid ${isCurrent ? "#f37121" : "#64748b"}` : "2px solid #eee", background: selected ? (isCurrent ? "#fff8f3" : "#f1f5f9") : "#fff", cursor: "pointer", fontSize: 16, fontWeight: selected ? 700 : 500, color: "#1a1a1a" }}
              >
                <span>{y}</span>
                <span style={{ fontSize: 12, fontWeight: 600, color: isCurrent ? "#f37121" : "#64748b" }}>{isCurrent ? "Huidig jaar" : "Archief"}</span>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

function BottomSheet({ currentExercise, exercises, onSelect, onClose, theme }) {
  const [hovered, setHovered] = useState(null);
  if (theme) {
    // Swap sheet in the new look (not designed yet). Same overlay, same
    // handlers; dark sheet, accent arrow.
    return (
      <>
        <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "#000a", zIndex: 100 }} />
        <div style={{ position: "fixed", bottom: 0, left: 0, right: 0, background: theme.card, borderTop: `1px solid ${theme.cardBorder}`, borderRadius: "20px 20px 0 0", padding: "12px 16px 48px", zIndex: 101, maxHeight: "70vh", overflowY: "auto", fontFamily: theme.fontBody, color: theme.text }}>
          <div style={{ width: 40, height: 4, borderRadius: 2, background: theme.line2, margin: "0 auto 14px" }} />
          <div style={{ textAlign: "center", marginBottom: 8, paddingBottom: 14, borderBottom: `1px solid ${theme.line}` }}>
            <div style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 13, letterSpacing: 1.5, textTransform: "uppercase", color: theme.accent, marginBottom: 4 }}>Wissel voor</div>
            <div style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 24, lineHeight: "28px", textTransform: "uppercase" }}>{currentExercise}</div>
          </div>
          {exercises.map((name) => (
            <div
              key={name}
              onClick={() => onSelect(name)}
              onMouseEnter={() => setHovered(name)}
              onMouseLeave={() => setHovered(null)}
              style={{ minHeight: 48, boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 8px", borderBottom: `1px solid ${theme.line}`, fontSize: 16, fontWeight: 600, fontStyle: "italic", cursor: "pointer", borderRadius: 8, background: hovered === name ? theme.row : "transparent", transition: "background 0.15s" }}
            >
              <span>{name}</span>
              <SnelIcon kind="arrow" color={theme.accent} size={18} strokeWidth={2.4} />
            </div>
          ))}
        </div>
      </>
    );
  }
  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "#0005", zIndex: 100 }} />
      <div style={{ position: "fixed", bottom: 0, left: 0, right: 0, background: "#fff", borderRadius: "16px 16px 0 0", padding: "16px 16px 48px", zIndex: 101, maxHeight: "70vh", overflowY: "auto" }}>
        <div style={{ width: 40, height: 4, borderRadius: 2, background: "#ddd", margin: "0 auto 16px" }} />
        <div style={{ textAlign: "center", marginBottom: 16, paddingBottom: 16, borderBottom: "1px solid #eee" }}>
          <div style={{ fontFamily: "sans-serif", fontSize: 11, color: "#999", marginBottom: 4, letterSpacing: 0.5, textTransform: "uppercase" }}>Wissel voor</div>
          <div style={{ fontFamily: "'Georgia', serif", fontWeight: 700, fontSize: 16, color: "#1a1a1a" }}>{currentExercise}</div>
        </div>
        {exercises.map((name) => (
          <div
            key={name}
            onClick={() => onSelect(name)}
            onMouseEnter={() => setHovered(name)}
            onMouseLeave={() => setHovered(null)}
            style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 8px", borderBottom: "1px solid #f0f0f0", fontFamily: "sans-serif", fontSize: 14, color: "#1a1a1a", cursor: "pointer", background: hovered === name ? "#fff8f3" : "transparent", transition: "background 0.15s" }}
          >
            <span>{name}</span>
            <span style={{ color: "#f37121", fontSize: 16, fontWeight: 700 }}>→</span>
          </div>
        ))}
      </div>
    </>
  );
}

// 80x28 sparkline for the day summary over the last <=6 measured weeks:
// orange = kg, blue = estimated 1RM (weeks with usable reps only, never
// bridged over a week without). Both are % change vs. their own first
// point in the window, on one shared y-scale with a minimum 10-point span
// so a small change doesn't look steep. Today is the last point, except on
// a deload day (deload rows are never drawn).
//
// With `theme` (redesign): 96x44 as in the mockup, accent kg line, cyan
// 1RM, stroke 2 and r 3.5 dots. The points and the scale are computed the
// same way in both looks.
function Sparkline({ points, theme }) {
  const W = theme ? 96 : 80, H = theme ? 44 : 28, PAD = theme ? 4 : 3;
  const kgLine = theme ? theme.accent : "#fdba8c";
  const kgDot = theme ? theme.accent : "#f37121";
  const eColor = theme ? theme.oneRm : "#0ea5e9";
  const stroke = theme ? 2 : 1.5;
  const dotR = theme ? 3.5 : 2.75;
  if (!points.length) return null;
  const pct = (v, base) => (v / base - 1) * 100;
  const kgPct = points.map(p => pct(p.kg, points[0].kg));
  const firstE = points.find(p => p.e1rm != null)?.e1rm;
  const ePct = points.map(p => (p.e1rm != null ? pct(p.e1rm, firstE) : null));
  const all = [0, ...kgPct, ...ePct.filter(v => v != null)];
  let lo = Math.min(...all), hi = Math.max(...all);
  if (hi - lo < 10) { const mid = (hi + lo) / 2; lo = mid - 5; hi = mid + 5; }
  const x = (i) => (points.length === 1 ? W / 2 : PAD + (i * (W - 2 * PAD)) / (points.length - 1));
  const y = (v) => H - PAD - ((v - lo) * (H - 2 * PAD)) / (hi - lo);
  // Runs of consecutive points that have an e1RM.
  const runs = [];
  ePct.forEach((v, i) => {
    if (v == null) return;
    if (i > 0 && ePct[i - 1] != null) runs[runs.length - 1].push(i);
    else runs.push([i]);
  });
  const last = points.length - 1;
  const signed = (v) => `${v >= 0 ? "+" : "−"}${formatNl(Math.abs(v), 1)}%`;
  const lastE = ePct[last] ?? [...ePct].reverse().find(v => v != null);
  const label = `Gewicht ${signed(kgPct[last])}${firstE != null ? ` en geschat 1RM ${signed(lastE)}` : ""} ten opzichte van het eerste punt in het grafiekje`;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} style={{ flexShrink: 0, display: "block" }}>
      {points.length > 1 && (
        <polyline points={kgPct.map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke={kgLine} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" />
      )}
      {runs.map((run, j) => run.length > 1
        ? <polyline key={j} data-line="e1rm" points={run.map(i => `${x(i)},${y(ePct[i])}`).join(" ")} fill="none" stroke={eColor} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" strokeOpacity={theme ? 1 : 0.8} />
        : run[0] !== last && <circle key={j} data-line="e1rm" cx={x(run[0])} cy={y(ePct[run[0]])} r={theme ? 2 : 1.5} fill={eColor} />
      )}
      {/* Today's dots. When both land on the same spot (same % change),
          the blue one becomes a ring around the orange one so both stay
          visible. */}
      {ePct[last] != null && Math.abs(y(ePct[last]) - y(kgPct[last])) < 3 ? (
        <>
          <circle data-dot="e1rm" cx={x(last)} cy={y(ePct[last])} r={theme ? 5 : 3.5} fill={eColor} />
          <circle data-dot="kg" cx={x(last)} cy={y(kgPct[last])} r={theme ? 3 : 2} fill={kgDot} />
        </>
      ) : (
        <>
          <circle data-dot="kg" cx={x(last)} cy={y(kgPct[last])} r={dotR} fill={kgDot} />
          {ePct[last] != null && <circle data-dot="e1rm" cx={x(last)} cy={y(ePct[last])} r={dotR} fill={eColor} />}
        </>
      )}
    </svg>
  );
}

function SummaryScoreCard({ label, value, descriptions, theme }) {
  if (theme) {
    return (
      <div style={{ background: theme.card, border: `1px solid ${theme.cardBorder}`, borderRadius: 14, padding: 12, display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
        <span style={{ fontFamily: theme.fontHead, fontWeight: 600, fontSize: 13, letterSpacing: 1.5, textTransform: "uppercase", color: theme.muted }}>{label}</span>
        <div role="img" aria-label={value ? `${value} van 5` : "Nog geen score"}>
          <StarRow theme={theme} value={value} size={20} />
        </div>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.4, color: value ? theme.text : theme.dim }}>
          {value ? descriptions[value] : "Nog geen score"}
        </p>
      </div>
    );
  }
  return (
    <div style={{ flex: 1, minWidth: 0, background: "#fff8f3", border: "1px solid #f3712133", borderRadius: 10, padding: "10px 12px" }}>
      <div style={{ fontFamily: "sans-serif", fontSize: 11, color: "#888", marginBottom: 4 }}>{label}</div>
      <StarRow value={value} />
      <div style={{ fontFamily: "sans-serif", fontSize: 12, color: value ? "#1a1a1a" : "#bbb", lineHeight: 1.4, marginTop: 6 }}>
        {value ? descriptions[value] : "Nog geen score"}
      </div>
    </div>
  );
}

function SummaryPill({ bg, color, children }) {
  return (
    <span style={{ background: bg, color, fontFamily: "sans-serif", fontSize: 12, fontWeight: 700, padding: "4px 10px", borderRadius: 20, whiteSpace: "nowrap" }}>
      {children}
    </span>
  );
}

// Read-only summary of one day (selected day in the selected week), opened
// from the tab under the selected day tile. Built entirely from state the
// app already loaded — no fetches, no writes. Visual shell mirrors
// BottomSheet; the open/close effect is ScorePromptModal's verbatim
// (scroll-lock, Escape, history entry for the back gesture) so a future
// native back-button fix covers this overlay the same way.
function DaySummarySheet({ day, weekNum, phase, datum, score, groups, finisherBlocks, swimLine, onClose, theme, dayColor }) {
  useEffect(() => {
    document.body.style.overflow = "hidden";
    window.history.pushState({ daySummary: true }, "");
    const closedViaPopstate = { current: false };
    const handlePopState = () => { closedViaPopstate.current = true; onClose(); };
    const handleKeyDown = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("keydown", handleKeyDown);
      if (!closedViaPopstate.current) window.history.back();
    };
    // Mount/unmount only — same reasoning as ScorePromptModal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isTraining = day.type === "training";
  const rows = groups.flatMap(g => g.rows);
  const prCount = rows.filter(r => r.prKg || r.pr1rm).length;

  if (theme) {
    return (
      <SnelDaySummary
        theme={theme}
        dayColor={dayColor}
        day={day}
        weekNum={weekNum}
        phase={phase}
        datum={datum}
        score={score}
        groups={groups}
        finisherBlocks={finisherBlocks}
        swimLine={swimLine}
        isTraining={isTraining}
        rowCount={rows.length}
        prCount={prCount}
        onClose={onClose}
      />
    );
  }

  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "#0005", zIndex: 100 }} />
      <div
        role="dialog"
        aria-label={`Samenvatting ${day.naam}`}
        style={{ position: "fixed", bottom: 0, left: 0, right: 0, maxWidth: 600, margin: "0 auto", background: "#fff", borderRadius: "16px 16px 0 0", padding: "16px 16px calc(32px + env(safe-area-inset-bottom))", zIndex: 101, maxHeight: "85vh", overflowY: "auto", boxSizing: "border-box" }}
      >
        <div style={{ width: 40, height: 4, borderRadius: 2, background: "#ddd", margin: "0 auto 8px" }} />
        <button
          type="button"
          onClick={onClose}
          aria-label="Sluiten"
          style={{ position: "absolute", top: 8, right: 8, width: 44, height: 44, border: "none", background: "none", padding: 0, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", WebkitAppearance: "none", appearance: "none" }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#888" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>

        {/* Header */}
        <div style={{ paddingRight: 40, marginBottom: 16 }}>
          <div style={{ fontFamily: "sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: 2, textTransform: "uppercase", color: "#f37121", marginBottom: 4 }}>Samenvatting</div>
          <div style={{ fontFamily: "'Georgia', serif", fontSize: 22, fontWeight: 700, color: "#1a1a1a", lineHeight: 1.2 }}>{day.naam}</div>
          <div style={{ fontFamily: "sans-serif", fontSize: 13, color: "#888", marginTop: 4 }}>
            {formatSummaryDate(datum, day.dag_label)} · Week {weekNum}{phase ? ` · ${phase}` : ""}
          </div>
        </div>

        {/* Scores (score_motivatie holds the energy score) */}
        <div style={{ display: "flex", gap: 8, marginBottom: isTraining ? 16 : 0 }}>
          <SummaryScoreCard label="Training" value={score?.training} descriptions={TRAINING_SCORE_DESCRIPTIONS} />
          <SummaryScoreCard label="Energie" value={score?.motivatie} descriptions={ENERGY_SCORE_DESCRIPTIONS} />
        </div>

        {swimLine && (
          <div data-swim-line style={{ marginTop: 12, fontFamily: "sans-serif", fontSize: 15, fontWeight: 700, color: "#1a1a1a" }}>{swimLine}</div>
        )}

        {isTraining && (
          <>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16 }}>
              <SummaryPill bg="#f0f0f2" color="#3f3f46">{rows.length} oefeningen</SummaryPill>
              {prCount > 0 && <SummaryPill bg="#fff0e6" color="#f37121">{prCount} met een PR</SummaryPill>}
            </div>

            {groups.map((g) => (
              <div key={g.title} style={{ marginBottom: 16 }}>
                <div style={{ fontFamily: "sans-serif", fontSize: 10, fontWeight: 800, letterSpacing: 1, textTransform: "uppercase", color: "#888", marginBottom: 6 }}>{g.title}</div>
                <div style={{ border: "1px solid #f0f0f0", borderRadius: 12, overflow: "hidden" }}>
                  {g.rows.map((r, i) => (
                    <div key={r.name} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderTop: i > 0 ? "1px solid #f0f0f0" : "none" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                          <span style={{ fontFamily: "sans-serif", fontSize: 14, fontWeight: 700, color: "#1a1a1a", overflowWrap: "anywhere" }}>{r.name}</span>
                          {r.prKg && <Badge bg="#f37121" color="#fff">PR kg</Badge>}
                          {r.pr1rm && <Badge bg="#f37121" color="#fff">PR 1RM</Badge>}
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 4 }}>
                          <span style={{ fontFamily: "sans-serif", fontSize: 14, color: "#1a1a1a" }}>
                            {formatNl(r.kg)} kg{r.reps != null ? ` × ${r.reps}` : ""}
                          </span>
                          <span style={{ fontFamily: "sans-serif", fontSize: 11, fontWeight: 700, padding: "2px 7px", borderRadius: 10, whiteSpace: "nowrap", background: r.delta.up ? "#e7f5ec" : "#f0f0f2", color: r.delta.up ? "#166534" : "#3f3f46" }}>
                            {r.delta.label}
                          </span>
                        </div>
                        {(r.prevKg != null || r.e1rm != null) && (
                          <div style={{ fontFamily: "sans-serif", fontSize: 11, color: "#888", marginTop: 3 }}>
                            {[
                              r.prevKg != null ? `Vorige keer ${formatNl(r.prevKg)} kg${r.prevReps != null ? ` × ${r.prevReps}` : ""}` : null,
                              r.e1rm != null ? `1RM ≈ ${formatNl(r.e1rm, 1)} kg${r.e1rmDelta ? ` (${r.e1rmDelta})` : ""}` : null,
                            ].filter(Boolean).map((part, k) => (
                              <span key={k}>{k > 0 && " · "}<span style={{ whiteSpace: "nowrap" }}>{part}</span></span>
                            ))}
                          </div>
                        )}
                      </div>
                      <Sparkline points={r.spark} />
                    </div>
                  ))}
                </div>
              </div>
            ))}

            {/* Every mobility/KB/core exercise with its tick. Not done is
                muted grey, never red — skipping a finisher isn't a failure. */}
            {finisherBlocks.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontFamily: "sans-serif", fontSize: 10, fontWeight: 800, letterSpacing: 1, textTransform: "uppercase", color: "#888", marginBottom: 6 }}>Mobility, KB &amp; Core</div>
                <div style={{ border: "1px solid #f0f0f0", borderRadius: 12, padding: "2px 12px" }}>
                  {finisherBlocks.map((b, i) => (
                    <div key={b.title} data-block={b.title} style={{ padding: "8px 0", borderTop: i > 0 ? "1px solid #f0f0f0" : "none" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                        <span style={{ fontSize: 14 }} aria-hidden="true">{b.icon}</span>
                        <span style={{ fontFamily: "sans-serif", fontSize: 13, fontWeight: 700, color: "#1a1a1a" }}>{b.title}</span>
                        {b.items.some(it => it.optional) && <span style={{ fontSize: 10, background: "#fff0e6", color: "#f37121", padding: "2px 7px", borderRadius: 10, fontFamily: "sans-serif", fontWeight: 700, letterSpacing: 0.5, border: "1px solid #f37121" }}>OPTIONEEL</span>}
                        <span style={{ marginLeft: "auto", fontFamily: "sans-serif", fontSize: 12, color: "#888" }}>
                          {b.items.filter(it => it.done).length}/{b.items.length}
                        </span>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                        {b.items.map(it => (
                          <span
                            key={it.name}
                            data-done={it.done}
                            style={{ fontFamily: "sans-serif", fontSize: 12, fontWeight: it.done ? 700 : 500, padding: "4px 10px", borderRadius: 20, background: it.done ? b.light : "#f4f4f5", color: it.done ? b.accent : "#a1a1aa", border: it.optional ? "1.5px dashed #f37121" : "1.5px solid transparent", overflowWrap: "anywhere" }}
                          >
                            {it.done && <span aria-hidden="true">✓ </span>}{it.name}
                            <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{it.done ? ", gedaan" : ", niet gedaan"}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ fontFamily: "sans-serif", fontSize: 11, color: "#bbb", lineHeight: 1.5 }}>
              1RM is een schatting (Epley). Rond 15 reps en hoger is hij indicatief. Grafiekje: oranje is gewicht, blauw is geschat 1RM, beide als verandering t.o.v. hun eerste punt. De stip is vandaag.
            </div>
          </>
        )}
      </div>
    </>
  );
}

// Day summary in the "Snel" look (spec: "Summary sheet", PR 4). Gets the
// rows, finisher blocks and counts DaySummarySheet already computed; the
// open/close effect stays in DaySummarySheet. Accent throughout (grey in the
// archive, as every accent since PR 2); per finisher row mobility teal, KB
// accent, core the day colour.
function SnelDaySummary({ theme, dayColor, day, weekNum, phase, datum, score, groups, finisherBlocks, swimLine, isTraining, rowCount, prCount, onClose }) {
  const groupLabel = { padding: "0 4px", fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 14, letterSpacing: 1.5, textTransform: "uppercase", color: theme.muted };
  const box = { background: theme.card, border: `1px solid ${theme.cardBorder}`, borderRadius: 14 };
  const statTile = (n, label, color) => (
    <div style={{ ...box, padding: 12, display: "flex", flexDirection: "column", gap: 2 }}>
      <span style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 34, lineHeight: 1, color }}>{n}</span>
      <span style={{ fontSize: 12, color: theme.muted, textTransform: "uppercase", letterSpacing: 1, fontWeight: 600 }}>{label}</span>
    </div>
  );
  const kindColor = { mobility: theme.mobility, kettlebell: theme.accent, core: dayColor || theme.accent };
  const kindIcon = { mobility: "mobility", kettlebell: "kettlebell", core: "flame" };
  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(5,7,10,0.7)", zIndex: 100 }} />
      <div
        role="dialog"
        aria-label={`Samenvatting ${day.naam}`}
        style={{ position: "fixed", bottom: 0, left: 0, right: 0, maxWidth: 600, margin: "0 auto", background: theme.bg, borderTop: `1px solid ${theme.line2}`, borderRadius: "24px 24px 0 0", padding: "10px 16px calc(24px + env(safe-area-inset-bottom))", zIndex: 101, maxHeight: "85vh", overflowY: "auto", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 16, color: theme.text, fontFamily: theme.fontBody }}
      >
        <div aria-hidden="true" style={{ width: 40, height: 4, borderRadius: 2, background: theme.phaseFuture, alignSelf: "center", flex: "none" }} />

        {/* Header */}
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, padding: "0 4px" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
            <span style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 14, letterSpacing: 2, textTransform: "uppercase", color: theme.accent }}>Samenvatting</span>
            <div style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 40, lineHeight: 0.95, textTransform: "uppercase", overflowWrap: "anywhere" }}>{day.naam}</div>
            <span style={{ fontSize: 14, color: theme.muted }}>
              {formatSummaryDate(datum, day.dag_label).toLowerCase()} · week {weekNum}{phase ? ` · ${phase.toLowerCase()}` : ""}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Sluiten"
            style={{ width: 44, height: 44, flex: "none", border: "none", borderRadius: 22, background: theme.headerLine, padding: 0, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", WebkitAppearance: "none", appearance: "none" }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={theme.text2} strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        {isTraining && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
            {statTile(rowCount, "oefeningen", theme.text)}
            {statTile(prCount, "PR's", prCount > 0 ? theme.accent : theme.muted)}
          </div>
        )}

        {/* Scores (score_motivatie holds the energy score) */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
          <SummaryScoreCard theme={theme} label="Training" value={score?.training} descriptions={TRAINING_SCORE_DESCRIPTIONS} />
          <SummaryScoreCard theme={theme} label="Energie" value={score?.motivatie} descriptions={ENERGY_SCORE_DESCRIPTIONS} />
        </div>

        {swimLine && (
          <div data-swim-line style={{ ...box, padding: "12px 14px", display: "flex", alignItems: "center", gap: 10 }}>
            <SnelIcon kind="waves" color={theme.accent} size={20} />
            <span style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 22, color: theme.text }}>{swimLine}</span>
          </div>
        )}

        {isTraining && (
          <>
            {groups.map((g) => (
              <div key={g.title} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <span style={groupLabel}>{g.title}</span>
                <div style={{ ...box, overflow: "hidden" }}>
                  {g.rows.map((r, i) => (
                    <div key={r.name} style={{ padding: "12px 14px", borderTop: i > 0 ? `1px solid ${theme.line}` : "none", display: "flex", gap: 10, alignItems: "center" }}>
                      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                          <span style={{ fontSize: 16, fontWeight: 600, fontStyle: "italic", overflowWrap: "anywhere" }}>{r.name}</span>
                          {[r.prKg && "PR kg", r.pr1rm && "PR 1RM"].filter(Boolean).map((t) => (
                            <span key={t} style={{ padding: "1px 6px", borderRadius: 5, background: theme.accent, color: theme.onAccent, fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 12, letterSpacing: 0.5, textTransform: "uppercase", whiteSpace: "nowrap" }}>{t}</span>
                          ))}
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 8 }}>
                          <span style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 24, lineHeight: 1 }}>
                            {formatNl(r.kg)} kg{r.reps != null ? ` × ${r.reps}` : ""}
                          </span>
                          <span style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 15, color: r.delta.up ? theme.gain : theme.muted, whiteSpace: "nowrap" }}>
                            {r.delta.label}
                          </span>
                        </div>
                        {(r.prevKg != null || r.e1rm != null) && (
                          <div style={{ fontSize: 12, color: theme.muted, lineHeight: 1.35 }}>
                            {[
                              r.prevKg != null ? `Vorige keer ${formatNl(r.prevKg)} kg${r.prevReps != null ? ` × ${r.prevReps}` : ""}` : null,
                              r.e1rm != null ? `1RM ≈ ${formatNl(r.e1rm, 1)} kg${r.e1rmDelta ? ` (${r.e1rmDelta})` : ""}` : null,
                            ].filter(Boolean).map((part, k) => (
                              <span key={k}>{k > 0 && " · "}<span style={{ whiteSpace: "nowrap" }}>{part}</span></span>
                            ))}
                          </div>
                        )}
                      </div>
                      <Sparkline points={r.spark} theme={theme} />
                    </div>
                  ))}
                </div>
              </div>
            ))}

            {/* Every mobility/KB/core exercise with its tick. Not done is
                muted, never red — skipping a finisher isn't a failure. */}
            {finisherBlocks.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <span style={groupLabel}>Mobility, KB &amp; Core</span>
                <div style={{ ...box, padding: "4px 14px" }}>
                  {finisherBlocks.map((b, i) => {
                    const c = kindColor[b.kind];
                    const doneCount = b.items.filter(it => it.done).length;
                    return (
                      <div key={b.title} data-block={b.title} style={{ padding: "12px 0", borderTop: i > 0 ? `1px solid ${theme.line}` : "none", display: "flex", flexDirection: "column", gap: 8 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flexWrap: "wrap" }}>
                            <SnelIcon kind={kindIcon[b.kind]} color={c} size={18} />
                            <span style={{ fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 18, textTransform: "uppercase", letterSpacing: 0.5 }}>{b.title}</span>
                            {b.items.some(it => it.optional) && (
                              <span style={{ padding: "1px 6px", borderRadius: 5, border: `1px dashed ${c}`, color: c, fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.5 }}>Optioneel</span>
                            )}
                          </div>
                          <span style={{ fontFamily: theme.fontHead, fontWeight: 700, fontSize: 17, color: doneCount > 0 ? c : theme.muted, flex: "none" }}>
                            {doneCount}/{b.items.length}
                          </span>
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {b.items.map(it => {
                            const tint = `color-mix(in srgb, ${c} 20%, ${theme.card})`;
                            return (
                              <span
                                key={it.name}
                                data-done={it.done}
                                style={{ display: "flex", alignItems: "center", gap: 5, padding: "5px 10px", borderRadius: 999, border: `1px ${it.optional ? "dashed" : "solid"} ${it.optional ? c : (it.done ? tint : theme.phaseFuture)}`, background: it.done ? tint : "transparent", color: it.done ? theme.text : theme.muted, fontSize: 13, fontWeight: 600, overflowWrap: "anywhere" }}
                              >
                                {it.done && (
                                  <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }}><path d="M5 12l5 5L19 7" /></svg>
                                )}
                                {it.name}
                                <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{it.done ? ", gedaan" : ", niet gedaan"}</span>
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "0 4px" }}>
              <div aria-hidden="true" style={{ display: "flex", gap: 16, fontSize: 13, color: theme.text2 }}>
                <span style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 14, height: 3, borderRadius: 2, background: theme.accent }} />gewicht</span>
                <span style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 14, height: 3, borderRadius: 2, background: theme.oneRm }} />1RM</span>
              </div>
              <p style={{ margin: 0, fontSize: 12, lineHeight: 1.45, color: theme.muted }}>
                1RM is een schatting (Epley). Rond 15 reps en hoger is hij indicatief. Grafiekje: {theme.weightWord} is gewicht, blauw is geschat 1RM, beide als verandering t.o.v. hun eerste punt. De stip is vandaag.
              </p>
            </div>
          </>
        )}
      </div>
    </>
  );
}
