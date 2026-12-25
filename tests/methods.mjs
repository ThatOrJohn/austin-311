// Run after npm run build. Exercise the actual page without a network or browser.
import { createServer } from "vite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { FieldNotes } = await server.ssrLoadModule("/src/Methods.tsx");
  const read = (name) =>
    JSON.parse(readFileSync("public/replay/" + name + ".json"));
  const data = {
    ...read("dashboard"),
    ...read("methods"),
    live: [],
    options: [],
  };
  const rank = (p) => p.map((_, i) => i).sort((i, j) => p[j] - p[i]);
  function render(record, view = "replay") {
    const { date } = record;
    return renderToStaticMarkup(
      createElement(FieldNotes, {
        record,
        view,
        date,
        rank,
        data: { ...data, options: [view + ":" + date] },
        choose: () => {},
        time: String,
        color: () => "green",
      }),
    );
  }
  for (const period of data.scores) {
    const last = read(period.last);
    const html = render(last);
    assert.ok(
      html.includes(
        Math.round(period.n * period.next[0][0]) + "/" + period.n + " correct",
      ),
    );
    assert.equal(html.match(/<polygon/g).length, data.cells.length + 2);
    assert.ok(html.includes(data.cats[last.actual]));
    assert.equal(html.match(/aria-controls="stageInfo"/g).length, 5);
    assert.equal(html.match(/class="mixPair"/g).length, 5);
    assert.equal(
      html.match(/class="calRow"/g).length,
      data.scores.at(-1).maps[0].metrics[1][2].length,
    );
    const wins = data.cats.map(
      (_, i) => data.days.filter((d) => d.actual === i).length,
    );
    assert.ok(
      html.includes(
        Math.max(...wins) + " of " + data.days.length + " simulation days",
      ),
    );
  }
  const settled = read(data.days[0].date);
  data.live = [settled];
  assert.match(render(settled, "live"), /settled live calls/);
  const { counts, actual, at, ...pending } = settled;
  assert.match(render(pending, "live"), /Outcome pending/);
  assert.doesNotMatch(render(pending, "live"), /Observed/);
  // The animations describe one archived day in fixed words. A new export has
  // to match the archive and keep every sentence true.
  const day = JSON.parse(readFileSync("src/explainer.json"));
  const call = read(day.date);
  const { cells } = data;
  for (const [values, map] of [[day.usual, 1], [day.chance, 2], [day.v1, 3]]) {
    assert.equal(values.length, cells.length);
    values.forEach((v, i) => assert.ok(Math.abs(v - call.maps[map][i]) < 0.001));
  }
  const page = render(call);
  assert.equal(page.match(/<canvas/g).length, 2);
  const busy = day.usual.map((v) => v >= 1);
  const tallCount = busy.filter(Boolean).length;
  assert.ok(
    page.includes(
      tallCount + " hexagons usually get at least one report. The other " +
        (cells.length - tallCount) + " are quiet.",
    ),
  );
  // v1 trims the usual, then adds back for recent reports here and next door.
  const [, usual, , week, month, nearby] = day.weights;
  assert.ok(usual < 0 && week > 0 && month > 0 && nearby > 0);
  // The network fades the outskirts and lifts many quiet cells beside busy ones.
  const beside = (a, b) =>
    Math.hypot((a[1] - b[1]) * 864, (a[0] - b[0]) * 1000) < 30;
  const lifted = [[], []];
  cells.forEach((cell, i) => {
    if (busy[i]) return;
    const edge = cells.some((other, j) => busy[j] && beside(cell, other));
    lifted[Number(edge)].push(day.network[i] > day.usual[i]);
  });
  const [outskirts, edges] = lifted.map(
    (v) => v.filter(Boolean).length / v.length,
  );
  assert.ok(outskirts < 0.2 && edges > 0.5, `${outskirts} ${edges}`);
  console.log("Archive, grid, animation and live state render checks passed");
} finally {
  await server.close();
}
