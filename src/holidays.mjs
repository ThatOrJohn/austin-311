// Citywide totals for the holiday bet. Descriptive only. The official trial
// metrics are in challenger.py and nothing here affects a published forecast.
export const RIVAL = "holiday-gfs-v1";
export const HOLIDAYS = [
  ["2026-12-24", "Christmas Eve"],
  ["2026-12-25", "Christmas Day"],
  ["2026-12-31", "New Year’s Eve"],
  ["2027-01-01", "New Year’s Day"],
];
const FIRST = "2026-12-23",
  LAST = "2027-01-15";

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const austin = (seconds) =>
  new Date(seconds * 1000).toLocaleDateString("en-CA", {
    timeZone: "America/Chicago",
  });

// Null outside the season. Missed forecasts stay visible and are never filled in.
export function holidayBets(calls, now) {
  const today = austin(now);
  if (today < FIRST || today > LAST) return null;
  return HOLIDAYS.map(([date, name]) => {
    const call = calls.find((r) => r.date === date && r.version === "v1");
    const row = { date, name };
    if (!call) return { ...row, status: today < date ? "due" : "missed" };
    row.current = sum(call.maps[3]);
    const other = call.challenger;
    // Challenger maps hold probabilities, then counts, including unmapped reports.
    if (other?.version === RIVAL) row.rival = sum(other.maps[1]);
    if (!call.counts) return { ...row, status: "pending" };
    row.actual = sum(call.counts);
    if (row.rival != null) {
      const gap =
        Math.abs(row.current - row.actual) - Math.abs(row.rival - row.actual);
      row.closer = gap > 0 ? "rival" : gap < 0 ? "current" : "tie";
    }
    return { ...row, status: "settled" };
  });
}
