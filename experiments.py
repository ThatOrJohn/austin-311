"""Offline feature comparisons against the frozen 311 replay."""

import csv
import gzip
import json

import numpy as np

import station as s
import weather
from challenger import calendar, hourly_values, weather_day
from replay import scores

END = s.index("2026-12-19")
FIRST = s.index("2025-01-01")


def trailing(values, width):
    total = np.vstack([np.zeros(values.shape[1]), values.cumsum(0)])
    stop = np.maximum(0, np.arange(len(values)) - 1)
    return (total[stop] - total[np.maximum(0, stop - width)]) / width


def overnight(h, rows):
    n = len(h.y)
    lo, hi = s.mid(s.START), s.mid(s.day(n))
    times = np.array(sorted(t for t, _, _ in rows.values() if lo <= t < hi))
    blocks = []
    hours = np.array([s.datetime.fromtimestamp(int(t), s.CT).hour for t in times])
    for hour in [2, 6]:
        mask = hours < hour
        mix = np.zeros_like(h.common)
        np.add.at(mix, (h.d[mask], h.a[mask]), 1)
        blocks.extend([trailing(mix, w) for w in (7, 28)])
    winners = np.zeros_like(h.common)
    valid = (h.y >= 0) & (h.at < np.array([s.mid(s.day(i + 1)) for i in range(n)]))
    winners[np.where(valid)[0], h.y[valid]] = 1
    blocks.extend([trailing(winners, w) for w in (28, 90)])
    cells = np.zeros_like(h.count)
    mask = hours < 6
    np.add.at(cells, (h.d[mask], h.b[mask]), 1)
    return np.column_stack(blocks), np.stack(
        [np.log1p(trailing(cells, w)) for w in (7, 28)], axis=2
    )


def observations():
    with (weather.ROOT / "ATT.csv").open() as f:
        rows = list(csv.DictReader(f))
    times = np.array(
        [
            s.datetime.fromisoformat(r["valid"]).replace(tzinfo=s.UTC).timestamp()
            for r in rows
        ]
    )

    def number(x):
        return float(x) if x != "M" else np.nan

    vals = np.array(
        [
            [number(r["p01i"]), number(r["tmpf"]), number(r["sknt"]), number(r["gust"])]
            for r in rows
        ]
    )
    assert np.all(np.diff(times) >= 0)
    features = []
    for i in range(END + 1):
        end = s.stamp(s.datetime.fromisoformat(s.day(i - 1)).replace(hour=18))
        a, b, c = times.searchsorted(end - np.array([72, 24, 0]) * 3600)
        rain, temp, wind, gust = vals[b:c].T
        if min(np.isfinite(x).sum() for x in (temp, wind, rain)) < 18:
            features.append([0] * 5 + [1])
            continue
        features.append(
            [
                np.log1p(np.nansum(rain)),
                np.log1p(np.nansum(vals[a:b, 0])),
                max(0, np.nanmax([wind, gust]) - 15) / 20,
                np.nanmin(temp) <= 32,
                np.nanmax(temp) >= 100,
                0,
            ]
        )
    return np.array(features)


def forecast():
    hourly = {}
    for path in weather.ROOT.glob("gfs-*.json"):
        hourly.update(hourly_values(s.read(path)))
    return np.array([weather_day(hourly, s.day(i)) for i in range(END + 1)])


def evaluate(h, original, blocks):
    h.x = np.column_stack([original[0]] + [x for x, _ in blocks])
    h.mx = np.concatenate([original[1]] + [m for _, m in blocks], axis=2)
    calls = []
    for i in range(FIRST, END):
        if (i - FIRST) % 7 == 0:
            h.fit(i)
        r = h.predict(i, s.mid(s.day(i)) - 4 * 3600, None, "offline")
        r.update(h.truth(i))
        calls.append(r)
    return calls


def main():
    s.Path("state").mkdir(exist_ok=True)
    rows = s.seed()
    h = s.History(rows, s.day(END))
    original = h.x, h.mx

    def city(x):
        return x, np.broadcast_to(x[:, None, :], (*h.count.shape, x.shape[1]))

    obs, fc = observations(), forecast()
    for name, x in [("obs", obs), ("forecast", fc)]:
        print(
            name,
            "first",
            s.day(np.argmax(x[:, -1] == 0)),
            "missing training, test",
            x[:FIRST, -1].sum(),
            x[FIRST:END, -1].sum(),
            flush=True,
        )
    features = {
        "holiday": city(
            np.array([calendar(s.START + i * s.DAY) for i in range(END + 1)])
        ),
        "overnight": overnight(h, rows),
        "observed": city(obs),
        "forecast": city(fc),
    }
    archive = json.loads(
        gzip.decompress(s.Path("public/forecasts.json.gz").read_bytes())
    )
    result = {}
    for name in [
        "v1",
        *features,
        "observed forecast",
        "holiday forecast",
        "holiday overnight observed forecast",
    ]:
        calls = evaluate(
            h, original, [] if name == "v1" else [features[k] for k in name.split()]
        )
        for r in calls:
            base = archive[r["date"]]
            for key in ["actual", "counts"] + (
                ["next", "maps"] if name == "v1" else []
            ):
                assert np.allclose(r[key], base[key], rtol=0, atol=1e-6), (
                    r["date"],
                    key,
                )
        result[name] = scores(calls)
        for row in result[name]:
            print(
                name,
                row["period"],
                row["next"][2],
                row["maps"][0]["metrics"][1][:2],
                flush=True,
            )
        s.dump("state/experiments.json", result)


if __name__ == "__main__":
    main()
