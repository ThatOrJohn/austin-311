from datetime import datetime

import numpy as np

from external_data import weather
from external_replay import load, features, standardize, weekly_interval
from station import mid, stamp


def test_weather_cutoff_and_dst():
    for issue, start, end, hours in [
        ("2026-03-07", "2026-03-08", "2026-03-09", 23),
        ("2026-10-31", "2026-11-01", "2026-11-02", 25),
    ]:
        issued = stamp(datetime.fromisoformat(issue + "T20:00"))
        call = dict(issued=issued, start=mid(start), end=mid(end))
        gfs = {h: [12, 1, 25] for h in range(mid(start)//3600, mid(end)//3600)}
        stop = issued//3600 - 1
        obs = {h: [50, 1, 10] for h in range(stop-24, stop)}
        obs[stop] = obs[stop+1] = [100, 999, 999]
        assert weather(call, obs, gfs) == [12, hours, 25, 0, 24, 10]
        assert weather(call, {}, gfs) == [12, hours, 25]


def test_training_only_and_blocks():
    x = np.array([[1.], [3.], [np.nan], [900.]])
    assert standardize(x, slice(2)).ravel().tolist() == [-1, 1, 0, 4]
    np.testing.assert_allclose(weekly_interval(np.full(352, .02)), [.02, .02])


def test_external_archive_alignment():
    archive = load("public/forecasts.json.gz")
    snapshot = load("docs/external.json.gz")
    cells = archive["index"]["cells"]
    assert set(snapshot["roads"]) == {c[3] for c in cells}
    dates = sorted(k for k in archive if k.startswith("20"))
    assert sorted(snapshot["weather"]) == dates
    calls = [archive[d] for d in dates]
    groups, weather_x, games, near = features(calls, cells, snapshot, slice(364))
    assert games.sum() == 13 and near.sum() == 5
    assert groups["games"].sum() == 65
    assert np.isfinite(weather_x).all()
