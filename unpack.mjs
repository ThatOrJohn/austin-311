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
  date,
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
    recentDays: Object.fromEntries(
      days.slice(-8, -1).map(({ date }) => {
        const { counts, maps } = archive[date];
        return [date, { date, counts, maps: { 3: maps[3] } }];
      }),
    ),
  }),
);
