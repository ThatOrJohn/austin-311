// Run after npm run build.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { cardFor, headline, inPeriod, percent, review, versus } from "../wrapped.mjs";

const read = (f) => JSON.parse(readFileSync(f));

test("small 2025 counts never become percentages", () => {
  assert.equal(percent(99, 300), null);
  assert.equal(percent(100, 150), 50);
  assert.equal(headline({ name: "Obstructions", was: 27, now: 150 }), "Obstruction reports up from 27 to 150");
  assert.equal(headline({ name: "Parking meters", was: 386, now: 74 }), "Parking meter reports down 81%");
  assert.equal(versus(1000, 1001), "about level with 2025");
  assert.equal(versus(500, 500), "same as 2025");
});

test("relabeled and catch-all categories do not lead", () => {
  const cats = ["Construction & permits", "Other", "Potholes"];
  const day = (date, types) => ({ date, counts: [types.reduce((s, [, n]) => s + n, 0)], actualTypes: [types] });
  const r = review([[day("2025-01-01", [[0, 900], [1, 5], [2, 10]])], [day("2026-01-01", [[1, 800], [2, 12]]), day("2026-01-02", [[1, 812]])]], [0], cats);
  assert.equal(r.mover.name, "Potholes");
  assert.deepEqual(r.total, [915, 1624]);
  assert.deepEqual(r.busiest[1], { n: 812, dates: ["2026-01-01", "2026-01-02"] });
  assert.equal(cardFor("X", r, "").facts[2][1], "Jan 1 and Jan 2");
});

test("citywide figures match the archive for equal periods", () => {
  const { cats, cells, days } = read("public/replay/dashboard.json");
  const archive = days.map(({ date }) => ({ date, ...read(`public/replay/${date}.json`) }));
  const years = [2025, 2026].map((y) => inPeriod(archive, y));
  const r = review(years, [...cells.keys(), cells.length], cats);
  assert.deepEqual(r.total, [72141, 78343]);
  assert.deepEqual(r.rows.reduce((s, x) => [s[0] + x.was, s[1] + x.now], [0, 0]), r.total);
  assert.deepEqual(r.rows.find((x) => x.name === "Parking meters"), { name: "Parking meters", was: 1636, now: 749 });
  assert.throws(() => inPeriod(archive.slice(1), 2025));
});

test("share images match the current figures", () => {
  const cards = read("public/replay/wrapped.json"), slugs = Object.keys(cards);
  assert.equal(slugs.length, 66);
  assert.deepEqual(read("public/wrapped/cards/cards.json"), cards, "Rerun wrapped_cards.py");
  assert.deepEqual(readdirSync("public/wrapped/cards").filter((f) => f.endsWith(".png")).sort(), slugs.map((s) => s + ".png").sort());
  const sitemap = readFileSync("public/sitemap.xml", "utf8");
  for (const s of slugs) {
    const path = s === "austin" ? "/wrapped/" : `/wrapped/${s}/`;
    assert.ok(existsSync(`public${path}index.html`) && sitemap.includes(path + "</loc>"), path);
  }
});
