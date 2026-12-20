import spec from "../model-spec.json" with { type: "json" };

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const { minimum, window: limit, level } = spec.interval;

// Use the last revision available before issue for calibration. Evaluate
// against the latest truth, without moving a previously displayed range.
export function monitor(calls, live) {
  const history = new Map();
  return calls.map((r) => {
    const prior = history.get(r.version) ?? [];
    const errors = [];
    for (let j = prior.length - 1; j >= 0 && errors.length < limit; j--) {
      const p = prior[j];
      if (live) {
        const result = p.results?.findLast((v) => v.time < r.issued);
        if (result)
          errors.push(Math.abs(p.expected - sum(result.truth.counts)));
      } else if (p.end <= r.cutoff) errors.push(Math.abs(p.error));
    }
    const expected = sum(r.maps[3]);
    const row = { date: r.date, version: r.version, n: errors.length };
    if (errors.length >= minimum) {
      const radius = Math.max(
        0.5,
        errors.sort((a, b) => a - b)[
          Math.ceil((errors.length + 1) * level) - 1
        ],
      );
      row.range = [
        Math.max(0, Math.ceil(expected - radius - 1e-9)),
        Math.floor(expected + radius + 1e-9),
      ];
    }
    if (r.counts) {
      const actual = sum(r.counts);
      row.error = expected - actual;
      if (row.range) row.hit = actual >= row.range[0] && actual <= row.range[1];
      const cells = r.counts.slice(0, -1);
      row.brier =
        sum(cells.map((v, i) => (r.maps[2][i] - Number(v > 0)) ** 2)) /
        cells.length;
      prior.push({
        expected,
        error: row.error,
        end: r.end,
        results: r.results,
      });
      history.set(r.version, prior);
    }
    return row;
  });
}

export function drift(rows, version) {
  const settled = rows.filter((r) => r.version === version && r.error != null);
  const mean = (xs, f) => sum(xs.map(f)) / xs.length;
  return [7, 30, 90]
    .filter((n) => settled.length >= n)
    .map((n) => {
      const recent = settled.slice(-n),
        before = settled.slice(-2 * n, -n);
      const scored = recent.filter((r) => r.range);
      const mae = mean(recent, (r) => Math.abs(r.error));
      return {
        n,
        mae,
        bias: mean(recent, (r) => r.error),
        brier: mean(recent, (r) => r.brier),
        change:
          before.length === n
            ? mae - mean(before, (r) => Math.abs(r.error))
            : null,
        covered: scored.filter((r) => r.hit).length,
        evaluated: scored.length,
      };
    });
}
