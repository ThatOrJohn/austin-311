import test from "node:test";
import assert from "node:assert/strict";
import { totals, record, recent, filed } from "../src/totals.mjs";

const call = (date, usual, expected, counts) => ({
  date,
  maps: [[], usual, [], expected],
  counts,
});

test("totals include the unmapped bucket and keep pending days null", () => {
  assert.deepEqual(totals(call("2026-01-01", [], [1.2, 2.4], [3, 1])), {
    date: "2026-01-01",
    expected: 4,
    count: 4,
  });
  assert.equal(totals(call("2026-01-02", [], [1, 2])).count, null);
});

test("record averages absolute misses for the model and the usual weekday", () => {
  const calls = [
    call("2026-01-01", [10, 0], [6, 0], [4, 1]),
    call("2026-01-02", [10, 0], [6, 0], [8, 1]),
  ];
  assert.deepEqual(record(calls), { n: 2, average: 7, miss: 2, usual: 3 });
});

test("recent skips pending days and stays full near the start", () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({
    date: "2026-01-" + String(i + 1).padStart(2, "0"),
    expected: i,
    count: i === 19 ? null : i,
  }));
  const last = recent(rows, "2026-01-20");
  assert.equal(last.focus.date, "2026-01-19");
  assert.equal(last.scored, 19);
  assert.deepEqual([last.run[0].date, last.run.length], ["2026-01-06", 14]);
  const first = recent(rows, "2026-01-02");
  assert.equal(first.focus.date, "2026-01-02");
  assert.deepEqual([first.run[0].date, first.run.length], ["2026-01-01", 14]);
  assert.deepEqual(recent([rows[19]], "2026-01-20"), {
    focus: undefined,
    scored: 0,
    run: [],
  });
});

test("filed totals categories across cells, most common first", () => {
  assert.deepEqual(filed({ actualTypes: [[[5, 1]], [], [[3, 2], [5, 4]]] }), [
    [5, 5],
    [3, 2],
  ]);
  assert.deepEqual(filed({}), []);
});
