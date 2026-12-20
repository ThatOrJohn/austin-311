import json
from pathlib import Path

import numpy as np
import pytest

from external_replay import adjust_map, features, load
from fit_shadow import export
from shadow import observe as o


def same(a, b):
    # Refitting differs in the last digits across BLAS builds (Accelerate vs OpenBLAS).
    if isinstance(a, list):
        return np.allclose(a, b, rtol=1e-9, atol=1e-12)
    return a == b


def test_export_matches_replay():
    fit = export()
    assert fit.keys() == o.MODEL.keys()
    assert all(same(fit[k], o.MODEL[k]) for k in fit), [k for k in fit if not same(fit[k], o.MODEL[k])]
    data = load("public/forecasts.json.gz")
    snapshot = load("docs/external.json.gz")
    dates = sorted(k for k in data if k.startswith("20"))
    calls = [data[k] for k in dates]
    train = np.arange(len(dates)) < 364
    test = np.arange(len(dates)) >= 365
    groups, *_ = features(calls, data["index"]["cells"], snapshot, train)
    p = np.array([c["maps"][2][:-1] for c in calls])
    x = np.concatenate([np.ones((*p.shape, 1)), groups["roads"], groups["forecast"]], axis=2)
    prob, _ = adjust_map(x, np.array([c["counts"][:-1] for c in calls]), p,
                         np.ones_like(p), train, test)
    actual = [o.predict(c["maps"][2][:-1], snapshot["weather"][c["date"]][:3])
              for c in calls[365:]]
    np.testing.assert_allclose(actual, prob, atol=5.1e-9, rtol=0)


def test_private_cycle(tmp_path, monkeypatch):
    data = load("public/forecasts.json.gz")
    row = data["2026-03-08"]
    counts = row.pop("counts")
    now = row["issued"] + 60
    monkeypatch.setattr(o.time, "time", lambda: now)
    monkeypatch.setattr(o, "get", lambda url: data["index"])
    monkeypatch.setattr(o, "weather", lambda call: [15, 0, 25])
    assert o.observe([row], tmp_path)["pending"] == [row["date"]]
    path = tmp_path / (row["date"] + ".json")
    original = path.read_bytes()
    now = row["end"] + 300000
    row["counts"] = counts
    old = o.observe([row], tmp_path)
    row["counts"] = [1] * len(counts)
    new = o.observe([row], tmp_path)
    assert new["settled"] == old["settled"] == 1
    assert old["overall"] != new["overall"]
    assert new["overall"]["All"]["cells"] == 314
    assert path.read_bytes() == original
    assert o.observe([row], tmp_path/"other")["unpaired"] == [row["date"]]
    row.pop("counts")
    assert o.observe([row], tmp_path/"late")["unpaired"] == [row["date"]]
    row["maps"][2][0] = .4
    with pytest.raises(ValueError, match="mismatch"):
        o.observe([row], tmp_path)


def test_grid_and_weather_hours(monkeypatch):
    assert o.digest(json.loads(Path("grid.json").read_text())) == o.MODEL["grid"]
    row = load("public/forecasts.json.gz")["2026-11-01"]
    hours = [o.iso(t)[:16] for t in range(row["start"], row["end"], 3600)]
    payload = {"time": hours, **{k: [1]*len(hours) for k in o.FIELDS}}
    monkeypatch.setattr(o, "get", lambda url: dict(hourly=payload))
    assert o.weather(row) == [1, 25, 1]
