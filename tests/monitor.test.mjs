import test from "node:test";
import assert from "node:assert/strict";
import { monitor, drift } from "../src/monitor.mjs";

const calls = Array.from({ length: 100 }, (_, i) => ({
  version: "v1",
  end: i + 1,
  cutoff: i - 1,
  issued: i,
  maps: [[], [], [1, 0], [40, 10]],
  counts: [40, 10 + i],
  results: [
    { time: i + 1, truth: { counts: [40, 10 + i] } },
    { time: 99, truth: { counts: [0, 500] } },
  ],
}));

test("replay excludes yesterday, caps history and skips warmup", () => {
  const rows = monitor(calls, false);
  assert.equal(rows[30].range, undefined);
  assert.deepEqual(rows[31].range, [26, 74]);
  assert.equal(rows.at(-1).n, 90);
  assert.equal(rows.at(-1).brier, 0);
});

test("live revision at issue excluded, earlier revisions included, versions isolated", () => {
  const pending = { ...calls.at(-1), counts: undefined };
  const rows = monitor(
    [
      ...calls,
      pending,
      { ...pending, issued: 100 },
      { ...pending, version: "v2" },
    ],
    true,
  );
  assert.deepEqual(rows.at(-3).range, [0, 130]);
  assert.equal(rows.at(-3).hit, undefined);
  assert.deepEqual(rows.at(-2).range, [0, 500]);
  assert.equal(rows.at(-1).n, 0);
  const [week, , quarter] = drift(rows, "v1");
  assert.equal(week.change, 7);
  assert.equal(week.bias, -96);
  assert.equal(quarter.change, null);
  assert.equal(quarter.evaluated, 69);
});
