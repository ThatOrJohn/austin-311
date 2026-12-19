"""Prospective map comparison. Only the challenger uses weather."""

import time

import numpy as np
import requests

import station as s
from replay import scores
from weather import FIELDS

VERSION = "holiday-gfs-v1"
MISSING = [0, 0, 0, 0, 0, 1]
CACHE = "weather/gfs-v1.gz"


def calendar(d):
    # Major holidays, observed closures, and days adjacent to major holidays.
    def flags(t):
        m, n, w = t.month, t.day, t.weekday()
        thanksgiving = m == 11 and w == 3 and 22 <= n <= 28
        major = thanksgiving or (m, n) in [(12, 25), (1, 1), (7, 4)]
        observed = any(
            (t + offset * s.DAY).strftime("%m-%d")
            in ("01-01", "07-04", "12-25", "06-19", "11-11")
            for offset in ([0, 1] if w == 4 else [-1, 0] if w == 0 else [0])
        )
        other = w == 0 and (
            (m in (1, 2) and 15 <= n <= 21)
            or (m == 5 and n >= 25)
            or (m == 9 and n <= 7)
        )
        return major, observed or other or thanksgiving

    major, holiday = flags(d)
    return [major, holiday, flags(d - s.DAY)[0], flags(d + s.DAY)[0]]


def hourly_values(data):
    return {
        int(s.datetime.fromisoformat(t).replace(tzinfo=s.UTC).timestamp()): [
            data[f"{k}_previous_day{d}"][j] for d in (1, 2) for k in FIELDS
        ]
        for j, t in enumerate(data["time"])
    }


def weather_day(hourly, d):
    start, stop = s.mid(d), s.mid(s.date.fromisoformat(d) + s.DAY)
    issue = start - 4 * 3600  # Keep the replay's 8 PM Austin lead selection.
    values = []
    for ts in range(start + 3600, stop + 1, 3600):
        pair = hourly.get(ts, [None] * 6)
        values.append(pair[:3] if ts - 24 * 3600 <= issue - 8 * 3600 else pair[3:])
    if any(None in row for row in values) or not np.isfinite(values).all():
        return MISSING
    rain, gust, temp = np.array(values).T
    return [
        float(np.log1p(rain.sum() / 10)),
        float(np.log1p(rain[:6].sum() / 10)),
        float(max(0, gust.max() - 30) / 30),
        int(temp.min() <= 0),
        int(temp.max() >= 38),
        0,
    ]


def prepare(d, get, put):
    cache = get(CACHE) or {}
    if d in cache:
        return cache
    start = max(cache, default="2026-12-18")
    if start >= d:
        raise ValueError("Weather gap")
    r = requests.get(
        "https://previous-runs-api.open-meteo.com/v1/forecast",
        params={
            "latitude": 30.27,
            "longitude": -97.74,
            "models": "gfs_global",
            "start_date": s.day(s.index(start) + 1),
            "end_date": s.day(s.index(d) + 1),
            "hourly": ",".join(
                f"{k}_previous_day{lead}" for lead in (1, 2) for k in FIELDS
            ),
        },
        timeout=(4, 12),
    )
    r.raise_for_status()
    hourly = hourly_values(r.json()["hourly"])
    received = int(time.time())
    for i in range(s.index(start) + 1, s.index(d) + 1):
        day = s.day(i)
        cache[day] = {"values": weather_day(hourly, day), "received": received}
    if cache[d]["values"][-1]:
        raise ValueError("Incomplete target weather")
    put(CACHE, cache, True)
    return cache


def predict(rows, d, cache, snapshot=None):
    h = s.History(rows, d)
    if snapshot is not None and h.snapshot != snapshot:
        raise ValueError("311 inputs differ from production")
    i = s.index(d)
    history = s.read("gfs-history.json")
    history.update({k: v["values"] for k, v in cache.items()})
    if history.get(d, MISSING)[-1]:
        raise ValueError("Missing target weather")
    extra = np.array(
        [
            calendar(s.START + j * s.DAY) + history.get(s.day(j), MISSING)
            for j in range(i + 1)
        ]
    )
    h.mx = np.concatenate(
        [h.mx, np.broadcast_to(extra[:, None, :], (*h.count.shape, extra.shape[1]))],
        axis=2,
    )
    h.fit(i - i % 7)
    maps = h.predict(i, 0, None, h.snapshot)["maps"][2:]
    return {
        "date": d,
        "version": VERSION,
        "snapshot": h.snapshot,
        "trained": h.trained,
        "weather": cache[d],
        "maps": maps,
        "issued": int(time.time()),
    }


def attach(state, base, get, put):
    """Recover the same inputs even if the next evening sync added reports."""
    key = f"challengers/{VERSION}/{base['date']}.gz"
    candidate = get(key)
    if candidate is None:
        if time.time() + 120 >= base["start"]:
            return False
        cache = prepare(base["date"], get, put)
        rows = s.seed()
        for k, changes in state.get("revisions", {}).items():
            for ts, _, item in reversed(changes):
                if ts <= base["sync"]:
                    rows[k] = item
                    break
        candidate = predict(rows, base["date"], cache, base["snapshot"])
        if candidate["issued"] + 120 >= base["start"]:
            return False
        put(key, candidate)
    if (
        candidate["snapshot"] != base["snapshot"]
        or candidate["trained"] != base["trained"]
        or candidate["date"] != base["date"]
        or candidate["version"] != VERSION
        or not candidate["weather"]["received"] <= candidate["issued"] < base["start"]
    ):
        raise ValueError("Invalid challenger pair")
    base["challenger"] = candidate
    return True


def comparison(calls):
    paired = []
    pending = []
    skipped = []
    for r in calls:
        if not r.get("live") or r["version"] != "v1":
            continue
        other = r.get("challenger")
        if not other or other["version"] != VERSION:
            skipped.append(r["date"])
        elif "counts" not in r:
            pending.append(r["date"])
        else:
            paired.append(r)

    def summary(rows):
        if not rows:
            return None
        score = scores(rows, challenger=True)[0]
        return {k: score[k] for k in ("first", "last", "n", "maps")}

    return {
        "version": VERSION,
        "pending": pending,
        "unpaired": skipped,
        "overall": summary(paired),
        "recent": summary(paired[-30:]),
        "daily": [summary([r]) for r in paired],
    }
