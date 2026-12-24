import { monitor } from "./src/monitor.mjs";
import { totals as citywide, record } from "./src/totals.mjs";
// The Git checkout needs only this public, aggregate archive.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
mkdirSync("public/replay", { recursive: true });
const archive = JSON.parse(
  gunzipSync(readFileSync("public/forecasts.json.gz")),
);
for (const [key, value] of Object.entries(archive)) {
  if (!/^(index|scores|\d{4}-\d\d-\d\d)$/.test(key)) throw Error(key);
  writeFileSync("public/replay/" + key + ".json", JSON.stringify(value));
}

// Small citywide game deck, derived only from published replay aggregates.
const sum = (values) => values.reduce((a, b) => a + b, 0);
const deck = archive.index.days.map(({ date }) => {
  const { counts, maps, actualTypes } = archive[date];
  const totals = archive.index.cats.map(() => 0);
  for (const [type, count] of actualTypes.flat()) totals[type] += count;
  const high = Math.max(...totals);
  return {
    date,
    count: sum(counts),
    expected: Math.round(sum(maps[3])),
    lead: archive.index.cats[totals.indexOf(high)],
    high,
  };
});
writeFileSync("public/replay/deck.json", JSON.stringify(deck));

// Keep full distributions in index.json for downloads and analysis. The UI
// needs only the winning prediction for each archive row.
const days = archive.index.days.map(({ date, actual, next }) => ({
  ...citywide(archive[date]),
  actual,
  top: next[0].indexOf(Math.max(...next[0])),
}));
writeFileSync(
  "public/replay/dashboard.json",
  JSON.stringify({
    cats: archive.index.cats,
    cells: archive.index.cells,
    days,
    scores: archive.scores,
    record: Object.fromEntries(
      archive.scores.map(({ period }) => [
        period,
        record(
          days
            .filter(({ date }) => date.startsWith(period))
            .map(({ date }) => archive[date]),
        ),
      ]),
    ),
    diagnostics: monitor(days.map(({date}) => archive[date]), false),
    recentDays: Object.fromEntries(
      days.slice(-8, -1).map(({ date }) => {
        const { counts, maps } = archive[date];
        return [date, { date, counts, maps: { 3: maps[3] } }];
      }),
    ),
  }),
);

// Public methodology summary. Keep raw requests and the private ledger out of builds.
const totals = archive.index.cats.map(() => 0);
let unmapped = 0;
for (const { date } of days) {
  const { counts, actualTypes, next, maps } = archive[date];
  if (
    counts.length !== archive.index.cells.length + 1 ||
    next.length !== 3 ||
    maps.length !== 4 ||
    next.some((p) => p.length !== totals.length)
  )
    throw Error("Review Behind the Cloud for changed forecast schema: " + date);
  unmapped += counts.at(-1);
  for (const [type, count] of actualTypes.flat()) totals[type] += count;
}
if (sum(totals) !== sum(deck.map((d) => d.count)))
  throw Error("Incomplete archive category counts");
writeFileSync(
  "public/replay/methods.json",
  JSON.stringify({ totals, unmapped }),
);
