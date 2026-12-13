// Tests for src/snel/timerExercises.js (which exercise(s) the timer card shows).
// Run: npm run test:timerexercises
import assert from "node:assert/strict";
import { timerExercises, supersetGroups } from "../src/snel/timerExercises.js";

const ex = (name, extra = {}) => ({ name, sets: "3x10", note: "", ...extra });
const day = {
  type: "training",
  barbell: ex("Barbell Row", { note: "Superset 1" }),
  spiergroep: [
    ex("Lat Pulldown", { note: "Superset 1" }),
    ex("Cable Row", { note: "Superset 2" }),
    ex("Hammer Curl", { note: "Superset 2" }),
    ex("Face Pull"),
    ex("Reverse Fly"),
  ],
  kettlebell: [ex("KB Swing"), ex("KB Halo")],
  core: [ex("Plank"), ex("Dead Bug")],
  mobility: [ex("Cat Cow"), ex("Hip Opener")],
};
const values = { "Barbell Row": "60kg × 8", "Lat Pulldown": "50kg × 10", "Cable Row": "45kg × 10", "Hammer Curl": "14kg", "Face Pull": "20kg × 12", "KB Snatch": "16kg" };
const run = (key, done, opts = {}) => timerExercises(key, day, {
  superset: true,
  isDone: (n) => done.includes(n),
  valueOf: (n) => values[n] ?? null,
  ...opts,
});
const names = (rows) => rows.map(r => r.name);

let n = 0;
const test = (label, fn) => { fn(); n++; console.log("ok", label); };

test("supersetGroups splits the day", () => {
  const g = supersetGroups(day);
  assert.deepEqual(names(g.superset1), ["Barbell Row", "Lat Pulldown"]);
  assert.deepEqual(names(g.superset2), ["Cable Row", "Hammer Curl"]);
  assert.deepEqual(names(g.los), ["Face Pull", "Reverse Fly"]);
});

test("Superset 1 fully done, Superset 2 in progress -> Superset 2 pair", () => {
  const rows = run("spiergroep", ["Barbell Row", "Lat Pulldown"]);
  assert.deepEqual(rows, [
    { num: 1, name: "Cable Row", value: "45kg × 10" },
    { num: 2, name: "Hammer Curl", value: "14kg" },
  ]);
});

test("nothing done -> Superset 1 pair", () => {
  assert.deepEqual(names(run("spiergroep", [])), ["Barbell Row", "Lat Pulldown"]);
});

test("one partner of Superset 1 logged, the other not -> still Superset 1", () => {
  assert.deepEqual(names(run("spiergroep", ["Lat Pulldown"])), ["Barbell Row", "Lat Pulldown"]);
});

test("both supersets done -> []", () => {
  assert.deepEqual(run("spiergroep", ["Barbell Row", "Lat Pulldown", "Cable Row", "Hammer Curl"]), []);
});

test("losse: first exercise not done", () => {
  assert.deepEqual(run("losse", []), [{ num: 1, name: "Face Pull", value: "20kg × 12" }]);
  assert.deepEqual(run("losse", ["Face Pull"]), [{ num: 2, name: "Reverse Fly", value: null }]);
});

test("KB with a swap: display name, value of the swapped-in exercise", () => {
  const displayName = (e) => (e.name === "KB Swing" ? "KB Snatch" : e.name);
  assert.deepEqual(run("kettlebell", [], { displayName }), [{ num: 1, name: "KB Snatch", value: "16kg" }]);
  // Done is checked on the display name too.
  assert.deepEqual(run("kettlebell", ["KB Snatch"], { displayName }), [{ num: 2, name: "KB Halo", value: null }]);
});

test("all done -> []", () => {
  assert.deepEqual(run("kettlebell", ["KB Swing", "KB Halo"]), []);
  assert.deepEqual(run("losse", ["Face Pull", "Reverse Fly"]), []);
});

test("core and mobility: name only, never a value", () => {
  const valueOf = () => "99kg";
  assert.deepEqual(run("core", [], { valueOf }), [{ num: 1, name: "Plank", value: null }]);
  assert.deepEqual(run("mobility", ["Cat Cow"], { valueOf }), [{ num: 2, name: "Hip Opener", value: null }]);
});

test("schema 1 (no superset layout): spiergroep is a plain section, barbell its own", () => {
  assert.deepEqual(names(run("spiergroep", ["Lat Pulldown"], { superset: false })), ["Cable Row"]);
  assert.deepEqual(run("barbell", [], { superset: false }), [{ num: 1, name: "Barbell Row", value: "60kg × 8" }]);
});

test("non-training day -> []", () => {
  assert.deepEqual(timerExercises("core", { type: "rust" }, { superset: true, isDone: () => false, valueOf: () => null }), []);
});

console.log(`${n} tests passed`);
