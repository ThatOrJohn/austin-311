import test from "node:test";
import assert from "node:assert/strict";
import { holidayBets, RIVAL } from "../src/holidays.mjs";

const at = (iso) => Date.parse(iso) / 1000;
const call = (date, extra = {}) => ({
  date,
  version: "v1",
  maps: [[], [], [1, 1], [200, 8]],
  challenger: { version: RIVAL, maps: [[1, 1], [55, 3]] },
  ...extra,
});

test("shows only in season, by Austin date", () => {
  assert.equal(holidayBets([], at("2026-12-23T05:59:00Z")), null);
  assert.equal(holidayBets([], at("2026-12-23T06:00:00Z")).length, 4);
  assert.equal(holidayBets([], at("2027-01-16T05:59:00Z")).length, 4);
  assert.equal(holidayBets([], at("2027-01-16T06:00:00Z")), null);
});

test("an absent forecast is due until its day starts, then missed", () => {
  const status = (now) => holidayBets([], at(now)).map((r) => r.status);
  assert.deepEqual(status("2026-12-25T05:59:00Z"), ["missed", "due", "due", "due"]);
  assert.deepEqual(status("2026-12-25T06:00:00Z"), ["missed", "missed", "due", "due"]);
});

test("totals include unmapped reports and the closer total wins once settled", () => {
  const now = at("2026-12-30T18:00:00Z");
  const [eve, day] = holidayBets(
    [call("2026-12-24"), call("2026-12-25", { counts: [40, 6] })],
    now,
  );
  assert.deepEqual([eve.current, eve.rival, eve.status], [208, 58, "pending"]);
  assert.equal(eve.closer, undefined);
  assert.deepEqual([day.actual, day.closer, day.status], [46, "rival", "settled"]);
  const winner = (counts) =>
    holidayBets([call("2026-12-25", { counts })], now)[1].closer;
  assert.equal(winner([190, 0]), "current");
  assert.equal(winner([133, 0]), "tie");
});

test("a missing or different challenger leaves no winner", () => {
  const now = at("2026-12-30T18:00:00Z");
  for (const challenger of [undefined, null, { version: "other", maps: [[], [1]] }]) {
    const row = holidayBets([call("2026-12-25", { challenger, counts: [40, 6] })], now)[1];
    assert.equal(row.rival, undefined);
    assert.equal(row.closer, undefined);
    assert.equal(row.actual, 46);
  }
});
