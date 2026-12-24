// Citywide totals for the homepage scorecard. Descriptive only. The official
// metrics are in replay.py and nothing here affects a published forecast.
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const mean = (xs) => sum(xs) / xs.length;

// Totals include unmapped reports. A pending day has a null count.
export const totals = ({ date, maps, counts }) => ({
  date,
  expected: Math.round(sum(maps[3])),
  count: counts ? sum(counts) : null,
});

// Average citywide miss, beside guessing the usual weekday total on the same days.
export function record(calls) {
  const miss = (map) =>
    mean(calls.map((r) => Math.abs(sum(r.maps[map]) - sum(r.counts))));
  return {
    n: calls.length,
    average: mean(calls.map((r) => sum(r.counts))),
    miss: miss(3),
    usual: miss(1),
  };
}

// The latest scored day up to a date, and the run of scored days around it.
// Near the start of a series the run extends forward to stay full.
export function recent(rows, date, size = 14) {
  const scored = rows.filter((r) => r.count != null);
  const at = scored.findLastIndex((r) => r.date <= date);
  const end = Math.min(scored.length, Math.max(at + 1, size));
  return {
    focus: scored[at],
    scored: scored.length,
    run: scored.slice(Math.max(0, end - size), end),
  };
}

// [category index, reports] for one day, most common first.
export function filed(call) {
  const counts = new Map();
  for (const [type, n] of (call?.actualTypes ?? []).flat())
    counts.set(type, (counts.get(type) ?? 0) + n);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
}
