"""Offline time-of-year test for the map model against the frozen 311 replay.

Fixed before the first run. The primary candidate adds the yearly sine and
cosine already used by the first-report model to both map fits. The second
harmonic is a sensitivity check. Fall means November and December.
"""

import gzip
import json
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np

import experiments as e
import station as s
from challenger import calendar
from replay import scores

MODELS = {
    "v1": [],
    "season": ["season"],
    "season twice": ["season", "half year"],
    "holiday forecast": ["holiday", "forecast"],
    "holiday forecast season": ["holiday", "forecast", "season"],
}
# Compare each model with v1, except where the question is what season adds.
AGAINST = {"holiday forecast season": "holiday forecast"}


def yearly(n, cycles):
    # Same phase as the first-report features in station.History.
    t = np.arange(n) * 0.0172 * cycles
    return np.column_stack([np.sin(t), np.cos(t)])


def run(name):
    h = s.History(s.seed(), s.day(e.END))
    n = e.END + 1
    make = {
        "season": lambda: yearly(n, 1),
        "half year": lambda: yearly(n, 2),
        "holiday": lambda: np.array(
            [calendar(s.START + i * s.DAY) for i in range(n)], float
        ),
        "forecast": e.forecast,
    }
    blocks = []
    for key in MODELS[name]:
        x = make[key]()
        # Leave the first-report inputs alone. Only the map changes.
        blocks.append(
            (
                np.empty((n, 0)),
                np.broadcast_to(x[:, None, :], (*h.count.shape, x.shape[1])),
            )
        )
    calls = e.evaluate(h, (h.x, h.mx), blocks)
    if name == "v1":
        archive = json.loads(
            gzip.decompress(s.Path("public/forecasts.json.gz").read_bytes())
        )
        for r in calls:
            for key in ("actual", "counts", "next", "maps"):
                assert np.allclose(r[key], archive[r["date"]][key], rtol=0, atol=1e-6)
    s.dump(
        f"state/season-{name.replace(' ', '-')}.json",
        [{k: r[k] for k in ("date", "maps", "counts")} for r in calls],
    )
    return name, scores(calls), citywide(calls)


def citywide(calls):
    return [
        [r["date"], sum(r["maps"][3]) - sum(r["counts"]), sum(r["counts"])]
        for r in calls
    ]


def slices(dates):
    year = np.array([d[:4] for d in dates])
    fall = np.array([d[5:7] in ("11", "12") for d in dates])
    plain = np.array([not any(calendar(s.date.fromisoformat(d))) for d in dates])
    return {
        f"{y} {label}": (year == y) & mask
        for y in ("2025", "2026")
        for label, mask in [
            ("all", fall | True),
            ("fall", fall),
            ("fall, ordinary days", fall & plain),
            ("rest of year", ~fall),
        ]
    }


def interval(gain, draws=4000):
    # Resample seven-day blocks, since neighboring days miss in the same direction.
    weeks = [gain[i : i + 7].sum() for i in range(0, len(gain), 7)]
    sizes = [len(gain[i : i + 7]) for i in range(0, len(gain), 7)]
    pick = np.random.default_rng(311).integers(len(weeks), size=(draws, len(weeks)))
    means = np.array(weeks)[pick].sum(1) / np.array(sizes)[pick].sum(1)
    return np.quantile(means, [0.05, 0.95]).tolist()


def main():
    s.Path("state").mkdir(exist_ok=True)
    with ProcessPoolExecutor(int(sys.argv[1]) if len(sys.argv) > 1 else 4) as pool:
        done = {name: rest for name, *rest in pool.map(run, MODELS)}
    dates = [d for d, _, _ in done["v1"][1]]
    errors = {k: np.array([x for _, x, _ in v[1]]) for k, v in done.items()}
    result = {}
    for name, (score, _) in done.items():
        base = AGAINST.get(name, "v1")
        gain = abs(errors[name]) - abs(errors[base])
        result[name] = {
            "against": base,
            "scores": [{k: r[k] for k in ("period", "n", "maps")} for r in score],
            "citywide": {
                label: {
                    "n": int(mask.sum()),
                    "bias": float(errors[name][mask].mean()),
                    "mae": float(abs(errors[name][mask]).mean()),
                    "change": float(gain[mask].mean()),
                    "interval90": interval(gain[mask]),
                }
                for label, mask in slices(dates).items()
            },
        }
        print("\n" + name + ", change against " + base)
        for r in score:
            for zone in r["maps"]:
                p, m, bins = zone["metrics"][1]
                off = sum(abs(a - b) * n for a, b, n in bins) / zone["n"]
                print(f"  {r['period']} {zone['label']:<5} brier {p:.5f} mae {m:.5f} cal {off:.5f}")
        for label, c in result[name]["citywide"].items():
            lo, hi = c["interval90"]
            print(f"  {label:<25} n {c['n']:>3} bias {c['bias']:+6.1f} mae {c['mae']:5.1f} change {c['change']:+5.1f} [{lo:+.1f}, {hi:+.1f}]")
    s.dump("state/season.json", result)


if __name__ == "__main__":
    main()
