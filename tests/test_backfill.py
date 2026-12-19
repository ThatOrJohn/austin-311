from copy import deepcopy

import pytest

import station as s
from backfill import backfill


def test_backfill_preserves_archive_and_checks_source():
    s.setup()
    date = "2025-01-01"
    rows = {str(i): [s.mid("2024-12-20"), "raw", s.grid[0]] for i in range(30)}
    rows["a"] = [s.mid(date), "TPW - Pothole Repair", s.grid[0]]
    rows["b"] = [s.mid("2025-01-02") - 1, "TPW - Pothole Repair", s.grid[0]]
    rows["c"] = [s.mid("2025-01-02"), "raw", s.grid[0]]
    history = s.History(rows, "2026-12-19")
    archive = {
        "index": {"days": [{"date": date}], "cats": s.cats,
                  "cells": [[None, None, None, c] for c in s.grid]},
        date: {"snapshot": history.snapshot + "-sim-2024-12-31",
               "cutoff": s.mid("2024-12-31"),
               "counts": [2] + [0] * len(s.grid),
               "likely": history.area_types(s.index(date))["likely"]},
    }
    before = deepcopy(archive)
    assert backfill(archive, rows) == 1
    assert archive[date].pop("typeShares")[0] == [[s.cats.index("Other"), 1]]
    actual = archive[date].pop("actualTypes")
    assert actual[0] == [[s.cats.index("Potholes"), 2]]
    assert not any(actual[1:])
    assert archive == before
    rows.pop("1")
    with pytest.raises(ValueError, match="Seed"):
        backfill(archive, rows)
    assert archive == before
