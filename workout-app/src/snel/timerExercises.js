// Which exercise(s) the "Snel" timer card shows under "LAATSTE KEER".
// Pure (no React, no JSX), so scripts/test-timer-exercises.mjs can import it.
//
// Rule (decision 13 Dec 2026): an exercise counts as done when it is checked
// off OR has a weight logged for the timer's week. "Most recently used" was
// rejected: logging/checking off happens after all rounds of a superset, so
// recency would point at the previous superset during the next one's rounds.
//   - Superset timer (superset layout): the first superset in display order
//     with at least one member not done; all its members are shown.
//   - Every other timer: the first exercise in its section that is not done.
//   - Everything done: [] (the card then shows only the section name).

// The Superset 1 / Superset 2 / losse split of a training day in the
// superset layout. The day screen renders from this same function.
export function supersetGroups(day) {
  const superset1 = [
    { ...day.barbell, categorie: "barbell" },
    ...day.spiergroep.filter(ex => ex.note === "Superset 1"),
  ];
  const superset2 = day.spiergroep.filter(ex => ex.note === "Superset 2");
  const los = day.spiergroep.filter(ex => !ex.note || (ex.note !== "Superset 1" && ex.note !== "Superset 2"));
  return { superset1, superset2, los };
}

// key        the timer key (handleTimerClick): mobility | spiergroep | losse |
//            kettlebell | core | barbell
// day        the training day the timer was started on
// superset   usesSupersetLayout(week) for that day's week
// displayName(ex)  the name shown on the day screen (after a KB/core swap)
// isDone(name)     checked off or weight logged, for that week and day
// valueOf(name)    the "Laatste keer" text, or null
// Returns [{ num, name, value }]; num is the row's number on the day screen.
export function timerExercises(key, day, { superset, displayName = ex => ex.name, isDone, valueOf }) {
  if (!day || day.type !== "training") return [];
  const row = (ex, i, withValue) => {
    const name = displayName(ex);
    return { num: i + 1, name, value: withValue ? (valueOf(name) ?? null) : null };
  };
  const firstOpen = (list, withValue) => {
    const i = list.findIndex(ex => !isDone(displayName(ex)));
    return i === -1 ? [] : [row(list[i], i, withValue)];
  };
  switch (key) {
    case "spiergroep": {
      if (!superset) return firstOpen(day.spiergroep, true);
      const { superset1, superset2 } = supersetGroups(day);
      const group = [superset1, superset2].find(g => g.some(ex => !isDone(displayName(ex))));
      return group ? group.map((ex, i) => row(ex, i, true)) : [];
    }
    case "losse": return firstOpen(supersetGroups(day).los, true);
    case "kettlebell": return firstOpen(day.kettlebell, true);
    case "barbell": return firstOpen([day.barbell], true);
    // No weights in these sections: name only.
    case "core": return firstOpen(day.core, false);
    case "mobility": return firstOpen(day.mobility, false);
    default: return [];
  }
}
