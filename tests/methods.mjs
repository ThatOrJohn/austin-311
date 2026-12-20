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
  console.log("Archive, grid and live state render checks passed");
} finally {
  await server.close();
}
