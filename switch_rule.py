"""Apply the switching rule in docs/feature-replay.md. Reports only. Changes nothing.

Run with no arguments to check the live trial. Add --simulate after season_replay.py
to see how the rule behaves on past 12-day windows.
"""

import sys

import numpy as np

import station as s
from challenger import VERSION, calendar

FIRST, LAST = "2026-12-21", "2027-01-01"
NEEDED = {"2026-12-25", "2027-01-01"}
LEAST = 10
LIMITS = {
    "citywide miss, reports": 0,
    "ordinary-day citywide miss, reports": 5,
    "count error per hexagon, %": 0,
    "busy count error, %": 1,
    "quiet count error, %": 1,
    "Brier score": 0,
    "calibration error": 0.003,
}


def calibration(p, hit):
    band = np.minimum(9, (p * 10).astype(int))
    gaps = [abs(p[band == j].sum() - hit[band == j].sum()) for j in range(10)]
    return sum(gaps) / len(p)


def changes(rows):
    """Challenger minus v1 for (date, counts, v1 maps, challenger maps) rows."""
    y = np.array([r[1] for r in rows])
    usual = np.array([r[2][1] for r in rows])[:, :-1]
    old, new = (np.array([m[-2:] for m in [r[k] for r in rows]]) for k in (2, 3))
    city = [abs(m[:, 1].sum(1) - y.sum(1)) for m in (old, new)]
    plain = np.array([not any(calendar(s.date.fromisoformat(r[0]))) for r in rows])
    y = y[:, :-1]
    miss = [abs(m[:, 1, :-1] - y) for m in (old, new)]
    chance = [m[:, 0, :-1] for m in (old, new)]
    hit = y > 0
    gap = lambda pair, mask: pair[1][mask].mean() - pair[0][mask].mean()
    percent = lambda mask: 100 * gap(miss, mask) / miss[0][mask].mean()
    values = [
        gap(city, plain | True),
        gap(city, plain) if plain.any() else 0,
        percent(usual >= 0),
        percent(usual >= 1),
        percent(usual < 1),
        gap([(p - hit) ** 2 for p in chance], usual >= 0),
        calibration(chance[1].ravel(), hit.ravel())
        - calibration(chance[0].ravel(), hit.ravel()),
    ]
    return dict(zip(LIMITS, map(float, values)))


def passes(change):
    # The first measure must improve. The rest must stay within their limits.
    first, *rest = LIMITS
    return change[first] < 0 and all(change[k] <= LIMITS[k] for k in rest)


def decide(days):
    rows = [
        (r["date"], r["counts"], r["maps"], r["challenger"]["maps"])
        for r in days
        if FIRST <= r["date"] <= LAST
        and r["version"] == "v1"
        and "counts" in r
        and (r.get("challenger") or {}).get("version") == VERSION
    ]
    dates = {r[0] for r in rows}
    last = next((r for r in days if r["date"] == LAST), None)
    if s.day(s.index(LAST) + 4) > str(s.datetime.now(s.CT).date()) or (
        last and "counts" not in last
    ):
        return f"Wait. {len(rows)} of 12 days have results.", None
    if len(rows) < LEAST or not NEEDED <= dates:
        return "Keep v1. Too few paired days.", None
    change = changes(rows)
    return ("Switch." if passes(change) else "Keep v1."), change


def simulate():
    old, new = (
        s.read(f"state/season-{n}.json") for n in ("v1", "holiday-forecast")
    )
    rows = [(a["date"], a["counts"], a["maps"], b["maps"]) for a, b in zip(old, new)]
    windows = [rows[i : i + 12] for i in range(0, len(rows) - 12, 3)]
    result = [changes(w) for w in windows]
    print("Percentiles across", len(windows), "windows: 50, 75, 90, 95")
    for k in LIMITS:
        q = np.percentile([r[k] for r in result], [50, 75, 90, 95])
        print(f"  {k:<36}", np.round(q, 4))
    flagged = np.array(
        [any(any(calendar(s.date.fromisoformat(r[0]))) for r in w) for w in windows]
    )
    good = np.array([passes(r) for r in result])
    for label, mask in [("without", ~flagged), ("with", flagged)]:
        print(f"  {label} a holiday: {good[mask].sum()} of {mask.sum()} pass")
    start = next(i for i, r in enumerate(rows) if r[0] == "2025-12-21")
    show(changes(rows[start : start + 12]), "December 21, 2025 to January 1, 2026")


def show(change, title):
    print(title, "passes" if passes(change) else "fails")
    for k, v in change.items():
        print(f"  {k:<36} {v:+.4f}")


def main():
    if "--simulate" in sys.argv:
        return simulate()
    import requests

    r = requests.get("https://mostly-complainty.vercel.app/api/live", timeout=20)
    r.raise_for_status()
    answer, change = decide(r.json()["days"])
    print(answer)
    if change:
        show(change, "Challenger minus v1")


if __name__ == "__main__":
    main()
