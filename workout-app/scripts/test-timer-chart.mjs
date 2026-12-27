// Tests for src/snel/timerChart.js (mini progression chart on the timer card).
// Run: npm run test:timerchart
import assert from "node:assert/strict";
import { monotonePath, timerChartGeometry, timerChartPoints, weeksBetween } from "../src/snel/timerChart.js";

// Points as progressieData() returns them: [yw, weight, reps?].
const pts = (...rows) => rows.map(([yw, M, reps]) => ({
  yw, M, M1RM: M != null && reps ? Math.round(M * (1 + reps / 30) * 10) / 10 : null,
}));
const yws = (points) => points && points.map(p => p.yw);
const block27 = (yw) => ({ yw, blockStart: 202701, blockEnd: 202706 });
const block44 = (yw) => ({ yw, blockStart: 202644, blockEnd: 202653 });
const geo = (points) => timerChartGeometry(points, 304, 82);
const noNaN = (g) => assert.ok(!/NaN|Infinity/.test(JSON.stringify(g) + monotonePath(g.weight) + monotonePath(g.oneRm)) && !JSON.stringify(g.weight).includes("null"));

let n = 0;
const test = (label, fn) => { fn(); n++; console.log("ok", label); };

const late26 = pts([202640, 30], [202641, 31], [202642, 32], [202643, 33], [202645, 34], [202647, 35], [202649, 36], [202650, 37], [202651, 38]);
// 2026 rows whose week numbers fall inside the 2027 block's 1-6.
const early26 = pts([202601, 10], [202602, 11], [202603, 12], [202604, 13], [202605, 14], [202606, 15]);

test("2027 block with 0 logged weeks: last 8 of 2026", () => {
  assert.deepEqual(yws(timerChartPoints(late26, block27(202701))), [202641, 202642, 202643, 202645, 202647, 202649, 202650, 202651]);
});
test("2027 block with 1 logged week: last 8 incl. 2026, W51 before W1", () => {
  const out = yws(timerChartPoints([...pts([202701, 40]), ...late26], block27(202702)));
  assert.deepEqual(out, [202642, 202643, 202645, 202647, 202649, 202650, 202651, 202701]);
});
test("2027 block with 2 logged weeks: only the 2027 block", () => {
  assert.deepEqual(yws(timerChartPoints([...late26, ...pts([202701, 40], [202702, 41])], block27(202702))), [202701, 202702]);
});
test("2026 weeks 1-6 don't count for the 2027 block", () => {
  // By week number alone the block would have 6 or 7 points here.
  assert.deepEqual(yws(timerChartPoints([...early26, ...late26], block27(202703))), yws(late26.slice(-8)));
  assert.deepEqual(yws(timerChartPoints([...early26, ...late26, ...pts([202701, 40], [202703, 41])], block27(202703))), [202701, 202703]);
});
test("block of the timer's own week, later blocks left out", () => {
  const later = pts([202701, 40], [202702, 41]);
  assert.deepEqual(yws(timerChartPoints([...late26, ...later], block44(202648))), [202645, 202647, 202649, 202650, 202651]);
});
test("fallback stops at the timer's week", () => {
  assert.deepEqual(yws(timerChartPoints(pts([202638, 20], [202640, 21], [202701, 40]), block44(202646))), [202638, 202640]);
});
test("fewer than 8 weeks in total", () => {
  assert.deepEqual(yws(timerChartPoints(pts([202636, 20], [202638, 21], [202639, 22]), block27(202701))), [202636, 202638, 202639]);
});
test("0 or 1 week in total: no chart", () => {
  assert.equal(timerChartPoints([], block27(202701)), null);
  assert.equal(timerChartPoints(pts([202650, 20]), block27(202701)), null);
});
test("weeks without a weight never count", () => {
  assert.equal(timerChartPoints(pts([202701, 20], [202702, null], [202703, null]), block27(202703)), null);
});

test("distance is in calendar weeks, across New Year", () => {
  assert.equal(weeksBetween(202653, 202701), 1);
  assert.equal(weeksBetween(202651, 202701), 3);
  assert.equal(weeksBetween(202647, 202651), 4);
});
test("drawn distance follows calendar weeks across New Year", () => {
  // W51, W53, W1, W2 = 0, 2, 3, 4 weeks from the first point.
  const g = geo(pts([202651, 20], [202653, 21], [202701, 22], [202702, 23]));
  const step = (g.x1 - g.x0) / 4;
  g.weight.forEach((p, i) => assert.ok(Math.abs(p.x - (g.x0 + [0, 2, 3, 4][i] * step)) < 1e-9));
});

test("Dumbbell Reverse Lunge 6, 6, 0: the 0 is a point", () => {
  const p = timerChartPoints(pts([202631, 6], [202632, 6], [202647, 0, 12]), block27(202701));
  assert.deepEqual(p.map(q => q.M), [6, 6, 0]);
  const g = geo(p);
  noNaN(g);
  assert.equal(g.firstLabel.text, "6");
  assert.equal(g.lastLabel.text, "0");
  assert.equal(g.oneRmLabel.text, "0");
  assert.ok(g.weight[2].y > g.weight[1].y);
});
test("Dumbbell Step-Up, all zeros: a flat line at 0", () => {
  const p = timerChartPoints(pts([202634, 0], [202635, 0], [202636, 0], [202638, 0, 12], [202639, 0, 12]), block27(202701));
  assert.equal(p.length, 5);
  const g = geo(p);
  noNaN(g);
  assert.equal(new Set([...g.weight, ...g.oneRm].map(q => q.y)).size, 1);
  assert.equal(g.lastLabel.text, "0");
  assert.ok(g.lastLabel.y - g.oneRmLabel.y >= 13);
});
test("flat non-zero weight without 1RM", () => {
  const g = geo(pts([202645, 16], [202646, 16]));
  noNaN(g);
  assert.equal(g.weight[0].y, g.weight[1].y);
  assert.equal(g.oneRmLabel, null);
  assert.equal(g.oneRm.length, 0);
});
test("right-hand labels never overlap and stay inside", () => {
  for (const reps of [1, 2, 3, 5, 8]) for (const last of [20, 40, 60, 100]) {
    const g = geo(pts([202645, 20, reps], [202646, 100, reps], [202647, last, reps]));
    assert.ok(g.lastLabel.y - g.oneRmLabel.y >= 13 - 1e-9, `${reps} ${last}`);
    assert.ok(g.oneRmLabel.y >= 5 && g.lastLabel.y <= 64);
  }
});
test("weights keep decimals, 1RM is rounded, 3-digit labels fit", () => {
  const g = geo(pts([202645, 115.7, 8], [202646, 125.7, 8]));
  assert.deepEqual([g.firstLabel.text, g.lastLabel.text, g.oneRmLabel.text], ["115.7", "125.7", "159"]);
  assert.ok(g.firstLabel.x >= 28 && g.lastLabel.x <= 304 - 28);
});
test("1RM missing in the last week: label at the last 1RM dot", () => {
  const g = geo(pts([202645, 20, 8], [202646, 22, 8], [202650, 24]));
  assert.equal(g.oneRmLabel.x, g.oneRm.at(-1).x + 7);
  assert.equal(g.oneRmLabel.y, g.oneRm.at(-1).y);
});

console.log(`${n} tests passed`);
