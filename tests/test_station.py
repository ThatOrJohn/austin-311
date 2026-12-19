import pytest
from pipeline import *
from copy import deepcopy


def test_dst():
    assert mid("2026-03-09") - mid("2026-03-08") == 23 * 3600
    assert mid("2026-11-02") - mid("2026-11-01") == 25 * 3600
    assert stamp(datetime(2026, 11, 1, 1, 30)) == mid("2026-11-01") + 9000
    with pytest.raises(ValueError):
        stamp(datetime(2026, 3, 8, 2, 30))


def test_ties_zero_missing_and_future():
    s.setup()
    d = "2025-01-01"
    i = index(d)
    events = {
        "01": [mid("2022-01-01"), "raw", ""],
        "03": [mid(d), "raw", s.grid[0]],
        "02": [mid(d), "TPW - Parking Violation Enforcement", ""],
    }
    h = History(events, "2025-01-02")
    assert s.cats[h.truth(i)["actual"]] == "Parking enforcement"
    assert h.truth(i)["counts"][-1] == 1
    assert not h.count[i - 1].any()
    h.fit(i)
    r = h.predict(i, 1, None, "test")
    events["04"] = [mid(d) + 40, "raw", s.grid[0]]
    h = History(events, "2025-01-02")
    h.fit(i)
    assert r == h.predict(i, 1, None, "test")
    assert r["maps"][0][-1] > 0


def test_sync_and_corrections():
    s.setup()
    state = {}
    rows = {}
    start = mid("2026-12-20")
    end = mid("2026-12-21")
    state["calls"] = [dict(start=start, end=end, config=[20, 72, 7], next=[[1]])]

    def item(i, t, a="unknown"):
        return {
            ID: i,
            "created_date": iso(t),
            "sr_description": a,
            ":updated_at": "2026-12-24T00:00:00Z",
        }

    fixture = [item("02", start + 500), item("03", end + 600)]

    def source(lo, hi):
        return (r for r in fixture if iso(lo) <= r["created_date"] < iso(hi))

    ts = end + 72 * 3600
    ingest(state, rows, ts - 1, source)
    settle(state, rows, ts - 1)
    assert "results" not in state["calls"][0]
    ingest(state, rows, ts, source)
    settle(state, rows, ts)
    assert state["runs"][-1]["changed"] == 0
    before = deepcopy(state)

    def broken(*args):
        yield fixture[0]
        raise TimeoutError

    with pytest.raises(TimeoutError):
        ingest(state, rows, ts + 10, broken)
    assert state == before
    fixture.append(item("01", start + 30, "TPW - Pothole Repair"))
    fixture[0] = item("02", start + 80, "TPW - Traffic Signal - New")
    ingest(state, rows, ts + 20, source)
    state["affected"] = [start]
    settle(state, rows, ts + 20)
    assert len(rows) == 3 and len(state["revisions"]["02"]) == 2
    r = state["calls"][0]
    assert r["next"] == [[1]]
    assert r["results"][0] == before["calls"][0]["results"][0]
    assert s.cats[r["results"][1]["truth"]["actual"]] == "Potholes"


def test_future_slot():
    assert due(mid("2026-12-20")) is None
    assert due(mid("2026-12-20") + 20 * 3600) == "2026-12-21"


def test_full_cycle_in_memory(monkeypatch):
    import pipeline

    day0 = mid("2026-12-19")
    now = day0 + 20 * 3600
    rows = {"01": [mid("2023-01-02"), "raw", ""]}
    state = {"water": now - 100, "sync": now}
    monkeypatch.setattr(pipeline, "clock", lambda: now)
    monkeypatch.setattr(pipeline, "restore", lambda _: rows)
    frozen = []

    def freeze(row):
        frozen.append(deepcopy(row))
        return row

    def run(command):
        return execute(state, command, lambda _: None, freeze)

    pending = run("forecast")["days"][0]
    assert "actualTypes" not in pending
    run("forecast")
    assert len(frozen) == 1 and frozen[0]["start"] > frozen[0]["issued"]
    now = mid("2026-12-24")
    rows["02"] = [mid("2026-12-20") + 1, "raw", ""]
    rows["03"] = [mid("2026-12-21"), "raw", s.grid[0]]
    rows["04"] = [mid("2026-12-20") + 10, "TPW - Pothole Repair", s.grid[0]]
    state.update(water=now - 5, sync=now)
    result = run("settle")
    assert result["scores"][0]["n"] == 1
    assert result["days"][0]["maps"] == frozen[0]["maps"]
    assert "actual" not in frozen[0]
    settled = result["days"][0]
    assert settled["typeShares"] == frozen[0]["typeShares"]
    assert settled["actualTypes"][0] == [[s.cats.index("Potholes"), 1]]
    assert settled["actualTypes"][-1] == [[s.cats.index("Other"), 1]]
    assert settled["actualTypes"][1] == []
    assert sum(settled["counts"]) == 2
    # Older settlements gain a new result without overwriting the original.
    results = state["calls"][0]["results"]
    del results[0]["truth"]["actualTypes"]
    run("settle")
    run("settle")
    assert len(results) == 2 and "actualTypes" not in results[0]["truth"]
    # A category-only correction must count even when totals are unchanged.
    rows["04"][1] = "TPW - Parking Violation Enforcement"
    state["affected"] = [rows["04"][0]]
    revised = run("settle")["days"][0]
    assert len(results) == 3
    assert revised["counts"] == settled["counts"]
    assert revised["actualTypes"][0] == [[s.cats.index("Parking enforcement"), 1]]
    assert "2026-12-21" in run("forecast")["missed"]
    now += 20 * 3600
    with pytest.raises(RuntimeError, match="stale feed"):
        run("forecast")


def test_local_type_shares_use_only_eligible_cell_history():
    s.setup()
    i = index("2025-01-01")
    pothole = "TPW - Pothole Repair"
    parking = "TPW - Parking Violation Enforcement"
    rows = {}
    for offset, label, count, cell in [
        (7, pothole, 12, 0), (2, parking, 18, 0),
        (1, parking, 50, 0), (367, parking, 50, 0), (7, parking, 3, 1),
    ]:
        for _ in range(count):
            rows[str(len(rows))] = [mid(day(i - offset)), label, s.grid[cell]]
    history = History(rows, day(i))
    history.fit(i)
    call = history.predict(i, 1, None, "test")
    assert call["typeShares"][0] == [
        [s.cats.index("Potholes"), 0.5714],
        [s.cats.index("Parking enforcement"), 0.4286],
    ]
    assert call["typeShares"][1] == []
    assert call["likely"][1] == [s.cats.index("Parking enforcement")]
