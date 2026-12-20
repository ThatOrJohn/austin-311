from copy import deepcopy

import numpy as np
import pytest

import hybrid as h
import pipeline
import station as s


def test_window_freeze_recovery_and_revisions(monkeypatch):
    assert h.LAST == "2027-03-20"
    now = s.mid(h.FIRST) - 3600
    monkeypatch.setattr(h.time, "time", lambda: now)
    call = dict(date=h.FIRST, version="v1", start=s.mid(h.FIRST), issued=now,
                snapshot="abc", trained="2026-12-14", maps=[[], [.99, 1, 0], [], [1, 2, 3]])
    state = dict(calls=[call])
    original = deepcopy(state)
    blobs = {}

    def put(key, data, overwrite=False):
        assert overwrite or key not in blobs
        blobs[key] = deepcopy(data)

    def predict(state, row):
        return h.combine(row["maps"][1], row["maps"][3], np.array([0, 9, 8])).tolist()

    monkeypatch.setattr(h, "predict", predict)
    h.update(state, blobs.get, put)
    assert state == original
    assert blobs[h.REPORT]["pending"] == [h.FIRST]
    assert blobs.pop(h.INDEX)[h.FIRST]["counts"] == [0, 2, 3]
    now = s.mid("2026-12-22")
    state["calls"].append(dict(call, date="2026-12-22", start=now))
    call["results"] = [{"truth": {"counts": [0, 2, 4]}}]
    h.update(state, blobs.get, put)
    report = blobs[h.REPORT]
    assert report["missed"] == ["2026-12-22"]
    assert report["hybrid"]["cellMAE"] == 0
    assert report["hybrid"]["cityMAE"] == 1
    assert report["v1"]["cellMAE"] == .5
    call["results"].append({"truth": {"counts": [1, 2, 3]}})
    h.update(state, blobs.get, put)
    assert blobs[h.REPORT]["settled"] == 1
    assert blobs[h.REPORT]["v1"]["cellMAE"] == 0


def test_real_fit_and_snapshot_guard(monkeypatch):
    rows = {"one": [s.mid("2025-01-01"), "raw", ""]}
    monkeypatch.setattr(s, "seed", lambda: rows.copy())
    model = pipeline.fit(rows, h.FIRST)
    now = s.mid(h.FIRST) - 3600
    call = model.predict(s.index(h.FIRST), now, now, model.snapshot)
    counts = h.predict({}, call)
    assert len(counts) == 315
    assert counts[-1] == call["maps"][3][-1]
    with pytest.raises(ValueError):
        h.predict({}, dict(call, snapshot="changed"))
