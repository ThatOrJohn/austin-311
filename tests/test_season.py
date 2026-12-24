import numpy as np
import pytest

import season_replay as r
import station as s
import switch_rule as w


def test_yearly_matches_first_report_features():
    h = s.History({"1": [s.mid("2025-03-09") + 7200, "raw", ""]}, "2025-03-11")
    assert np.allclose(r.yearly(len(h.x), 1), h.x[:, 8:10])


def test_slices_and_interval():
    dates = [s.day(s.index("2025-10-31") + i) for i in range(30)]
    cut = r.slices(dates)
    assert cut["2025 fall"].sum() == 29
    assert cut["2025 rest of year"].sum() == 1
    # Veterans Day, Thanksgiving, the days beside it, and nothing else.
    skipped = cut["2025 fall"] & ~cut["2025 fall, ordinary days"]
    assert [d for d, k in zip(dates, skipped) if k] == [
        "2025-11-11", "2025-11-26", "2025-11-27", "2025-11-28",
    ]
    assert r.interval(np.full(20, -3.0)) == [-3, -3]


def live(change=0.0, skip=(), pending=()):
    days = []
    for i in range(s.index("2026-12-20"), s.index("2027-01-02")):
        d = s.day(i)
        old = [[0.5, 0.5, 0.5], [2, 0.5, 0], [0.9, 0.1, 0.1], [3, 1, 0]]
        row = dict(date=d, version="v1", maps=old, counts=[2, 0, 0])
        row["challenger"] = dict(
            version=w.VERSION, maps=[[0.95, 0.05, 0.1], [3 + change, 0.9, 0]]
        )
        if d in skip:
            del row["challenger"]
        if d in pending:
            del row["counts"]
        days.append(row)
    return days


@pytest.fixture
def after(monkeypatch):
    class Clock(s.datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2027, 1, 5, 5, tzinfo=tz)

    monkeypatch.setattr(s, "datetime", Clock)


def test_rule_outcomes(after):
    answer, change = w.decide(live(-0.5))
    assert answer == "Switch."
    assert change["citywide miss, reports"] == pytest.approx(-0.6)
    assert w.decide(live(0.5))[0] == "Keep v1."
    # December 20 was scored before the rule, so it never counts.
    days = live(-0.5)
    days[0]["counts"] = [500, 0, 0]
    assert w.decide(days)[1] == change


def test_rule_needs_enough_pairs(after):
    few = "Keep v1. Too few paired days."
    assert w.decide(live(-0.5, skip={"2026-12-25"}))[0] == few
    assert w.decide(live(-0.5, skip={"2026-12-21", "2026-12-22", "2026-12-23"}))[0] == few
    assert w.decide(live(-0.5, skip={"2026-12-21"}))[0] == "Switch."
    assert w.decide(live(-0.5, pending={"2027-01-01"}))[0].startswith("Wait.")


def test_rule_waits_for_the_last_day_to_settle(monkeypatch):
    class Clock(s.datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2027, 1, 4, 23, tzinfo=tz)

    monkeypatch.setattr(s, "datetime", Clock)
    assert w.decide(live(-0.5))[0].startswith("Wait.")
