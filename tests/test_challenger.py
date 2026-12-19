from copy import deepcopy
from unittest.mock import Mock

import numpy as np
import pytest

import challenger as c
import pipeline
import station as s


def test_paired_scores():
    row = {
        "version": "v1",
        "date": "2026-12-20",
        "live": True,
        "next": [[1]],
        "maps": [[0, 0, 0], [2, 0, 0], [0.25, 0, 0], [0.5, 0, 0]],
        "challenger": {"version": c.VERSION, "maps": [[1, 0, 0], [1, 0, 0]]},
    }
    assert c.comparison([row])["pending"] == [row["date"]]
    row["results"] = [{"truth": {"actual": 0, "counts": [1, 0, 99]}}]
    state = {"calls": [row]}
    record = pipeline.public(state)["comparison"]
    busy = record["overall"]["maps"][1]
    assert busy["n"] == 1
    assert busy["metrics"][0][:2] == [0.5625, 0.5]
    assert busy["metrics"][1][:2] == [0, 0]
    row["results"].append({"truth": {"actual": 0, "counts": [0, 0, 99]}})
    record = pipeline.public(state)["comparison"]
    assert record["overall"]["n"] == 1
    assert record["daily"][0]["maps"][0]["metrics"][1][:2] == [0.5, 0.5]
    state["calls"] = [dict(row, date=s.day(1910 + i)) for i in range(31)]
    state["calls"].append(dict(row, date="2027-04-01", challenger=None))
    record = pipeline.public(state)["comparison"]
    assert record["overall"]["n"] == 31
    assert record["recent"]["n"] == 30
    assert record["unpaired"] == ["2027-04-01"]


@pytest.mark.parametrize("d,hours", [("2026-03-08", 23), ("2026-11-01", 25)])
def test_forecast_leads(d, hours):
    start = s.mid(d)
    hourly = {start + 3600 * i: [1, 20, 10, 2, 40, 10] for i in range(1, hours + 1)}
    v = c.weather_day(hourly, d)
    assert v[0] == pytest.approx(np.log1p((12 + 2 * (hours - 12)) / 10))
    assert v[1] == pytest.approx(np.log1p(0.6))
    hourly.pop(start + 3600)
    assert c.weather_day(hourly, d) == c.MISSING


def test_attach_and_recover(monkeypatch):
    d = "2026-12-20"
    now = s.mid(d) - 3600
    monkeypatch.setattr(c.time, "time", lambda: now)
    cache = {d: {"values": [0, 0, 0, 0, 0, 0], "received": now - 100}}
    storage = {c.CACHE: cache}
    rows = {"one": [s.mid("2025-01-01"), "raw", ""]}
    monkeypatch.setattr(s, "seed", dict)
    h = pipeline.fit(rows, d)
    base = h.predict(s.index(d), now, now, h.snapshot)
    original = deepcopy(base)
    revisions = {"one": [[now, None, rows["one"]], [now + 1, None, [now, "raw", ""]]]}
    assert c.attach({"revisions": revisions}, base, storage.get, storage.__setitem__)
    assert base["maps"] == original["maps"]
    assert base["challenger"]["trained"] == base["trained"]
    assert len(base["challenger"]["maps"][0]) == 315
    now += 4000
    assert c.attach({}, original, storage.get, None)
    assert original == base
    assert not c.attach({}, base, {}.get, None)


def test_missing_weather_never_freezes(monkeypatch):
    r = Mock()
    r.json.return_value = {"hourly": {"time": []}}
    monkeypatch.setattr(c.requests, "get", lambda *a, **kw: r)
    with pytest.raises(ValueError, match="Incomplete"):
        c.prepare("2026-12-20", {}.get, None)
