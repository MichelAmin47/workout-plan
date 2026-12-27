// Data range and geometry of the mini progression chart on the "Snel" timer
// card. Pure (no React, no JSX), so scripts/test-timer-chart.mjs can import
// it. Input points are progressieData() rows: { yw, M, M1RM }, deload weeks
// already left out there.
import { isoWeekSerial } from "../isoWeek.js";

const MIN_POINTS = 2;
const FALLBACK_WEEKS = 8;

// Which points the chart shows, or null for no chart. A point needs a weight;
// 0 is a weight (bodyweight), as in progressieData.
//   - the timer's own block (blockStart..blockEnd) when it has >= 2 points;
//   - else the last 8 logged weeks up to and including the timer's week,
//     across blocks and years;
//   - still fewer than 2: null.
// yw = year * 100 + week: fine to compare and sort, never to subtract.
export function timerChartPoints(points, { yw, blockStart, blockEnd }) {
  const logged = points.filter(p => p.M != null).sort((a, b) => a.yw - b.yw);
  const block = logged.filter(p => p.yw >= blockStart && p.yw <= blockEnd);
  if (block.length >= MIN_POINTS) return block;
  const recent = logged.filter(p => p.yw <= yw).slice(-FALLBACK_WEEKS);
  return recent.length >= MIN_POINTS ? recent : null;
}

const serial = (yw) => isoWeekSerial(Math.floor(yw / 100), yw % 100);

// Real calendar weeks between two yw keys: 202653 -> 202701 is 1.
export function weeksBetween(fromYw, toYw) {
  return serial(toYw) - serial(fromYw);
}

// Monotone cubic through the points: the same formula as the existing
// chart's type="monotone" (d3 curveMonotoneX), so both charts bend alike.
export function monotonePath(pts) {
  if (pts.length < 2) return "";
  const f = (n) => Number(n.toFixed(2));
  const n = pts.length;
  const slope = (i) => (pts[i + 1].y - pts[i].y) / (pts[i + 1].x - pts[i].x);
  const sign = (v) => (v < 0 ? -1 : 1);
  const t = new Array(n);
  for (let i = 1; i < n - 1; i++) {
    const h0 = pts[i].x - pts[i - 1].x, h1 = pts[i + 1].x - pts[i].x;
    const s0 = slope(i - 1), s1 = slope(i);
    const p = (s0 * h1 + s1 * h0) / (h0 + h1);
    t[i] = (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0;
  }
  t[0] = n === 2 ? slope(0) : (3 * slope(0) - t[1]) / 2;
  t[n - 1] = n === 2 ? slope(0) : (3 * slope(n - 2) - t[n - 2]) / 2;
  let d = `M${f(pts[0].x)},${f(pts[0].y)}`;
  for (let i = 0; i < n - 1; i++) {
    const a = pts[i], b = pts[i + 1], dx = (b.x - a.x) / 3;
    d += `C${f(a.x + dx)},${f(a.y + dx * t[i])},${f(b.x - dx)},${f(b.y - dx * t[i + 1])},${f(b.x)},${f(b.y)}`;
  }
  return d;
}

// Upper bound of a label's width in Barlow Condensed 600 at 13px.
const labelWidth = (text) => [...text].reduce((w, c) => w + (c === "." ? 3.5 : 6.5), 0);

const LABEL_GAP = 7;    // dot centre to label
const LABEL_LINE = 13;  // minimum vertical distance between two labels

// Positions in px for a chart of `width` x `height` (mockup: 304 x 82).
// Weight and 1RM share one y scale, fitted to this chart's own min and max.
export function timerChartGeometry(points, width, height) {
  const top = 9;
  const baseline = height - 16;
  const bottom = baseline - 6;
  const first = points[0], last = points[points.length - 1];
  const last1rm = points.filter(p => p.M1RM != null).at(-1) ?? null;
  const texts = {
    first: String(first.M),
    last: String(last.M),
    oneRm: last1rm ? String(Math.round(last1rm.M1RM)) : null,
  };
  const x0 = Math.max(26, LABEL_GAP + labelWidth(texts.first));
  const x1 = width - Math.max(30, LABEL_GAP + Math.max(labelWidth(texts.last), labelWidth(texts.oneRm ?? "")));
  const span = weeksBetween(first.yw, last.yw);
  const x = (p) => x0 + (weeksBetween(first.yw, p.yw) / span) * (x1 - x0);

  const values = points.flatMap(p => (p.M1RM != null ? [p.M, p.M1RM] : [p.M]));
  const lo = Math.min(...values), hi = Math.max(...values);
  // All values equal: a flat line in the middle.
  const y = (v) => (hi === lo ? (top + bottom) / 2 : bottom - ((v - lo) / (hi - lo)) * (bottom - top));

  const weight = points.map(p => ({ x: x(p), y: y(p.M) }));
  const oneRm = points.filter(p => p.M1RM != null).map(p => ({ x: x(p), y: y(p.M1RM) }));

  const firstLabel = { text: texts.first, x: x0 - LABEL_GAP, y: weight[0].y };
  const lastLabel = { text: texts.last, x: x1 + LABEL_GAP, y: weight.at(-1).y };
  const oneRmLabel = last1rm ? { text: texts.oneRm, x: oneRm.at(-1).x + LABEL_GAP, y: oneRm.at(-1).y } : null;
  // The right-hand labels: moved apart when they would overlap. The 1RM is
  // never below the weight, so its label is the upper one.
  if (oneRmLabel) {
    const overlapX = oneRmLabel.x + labelWidth(oneRmLabel.text) > lastLabel.x;
    const gap = lastLabel.y - oneRmLabel.y;
    if (overlapX && Math.abs(gap) < LABEL_LINE) {
      const half = LABEL_LINE / 2;
      const mid = Math.min(Math.max((lastLabel.y + oneRmLabel.y) / 2, top + half - 3), bottom - half + 3);
      oneRmLabel.y = mid - half;
      lastLabel.y = mid + half;
    }
  }
  return { x0, x1, baseline, weight, oneRm, firstLabel, lastLabel, oneRmLabel };
}
