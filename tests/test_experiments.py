import numpy as np
import pytest

import experiments as e
import snapshots
import station as s


def test_calendar_and_lag():
    assert e.calendar(s.date(2025, 11, 27))[:2] == [True, True]
    assert e.calendar(s.date(2026, 11, 27))[2]
    assert e.calendar(s.date(2026, 7, 3))[1]
    assert e.trailing(np.array([[1], [2], [4], [8]]), 2).ravel().tolist() == [
        0,
        0,
        0.5,
        1.5,
    ]


def test_overnight_dst_and_cutoff():
    d = "2025-03-09"
    rows = {"1": [s.mid(d) + 7200, "raw", ""]}
    h = s.History(rows, "2025-03-11")
    x, cells = e.overnight(h, rows)
    assert not x[:-1].any()
    assert not x[-1, : 2 * len(s.cats)].any()
    assert cells[-1, -1, 0] == pytest.approx(np.log1p(1 / 7))


def test_private_snapshot(monkeypatch):
    class Response:
        status_code = 200

        def raise_for_status(self):
            pass

        def json(self):
            return [
                {
                    "traffic_report_id": "id",
                    "address": "private",
                    "location": {"coordinates": [-97.74, 30.27]},
                }
            ]

    monkeypatch.setattr(snapshots.requests, "get", lambda *args, **kwargs: Response())
    key, data = snapshots.capture("incidents")
    assert key.startswith("traffic/incidents/")
    assert "published_date" in data["query"]["$where"]
    assert data["rows"][0][-1] == s.cell([-97.74, 30.27])
    assert "private" not in str(data) and "-97.74" not in str(data)


def test_partial_snapshot(monkeypatch):
    def fake(name):
        if name == "signals":
            raise ValueError
        return name, {"rows": []}

    monkeypatch.setattr(snapshots, "capture", fake)
    saved = {}
    with pytest.raises(RuntimeError):
        snapshots.collect(saved.__setitem__)
    assert "incidents" in saved


def test_collector_auth_and_isolation(monkeypatch):
    from unittest.mock import Mock

    from api import traffic

    monkeypatch.setenv("CRON_SECRET", "fixture")
    collect = Mock()
    monkeypatch.setattr(traffic, "collect", collect)
    req = Mock(headers={})
    traffic.handler.do_GET(req)
    req.send_error.assert_called_once_with(401)
    collect.assert_not_called()
    req.headers["Authorization"] = "Bearer fixture"
    traffic.handler.do_GET(req)
    collect.assert_called_once_with(traffic.store)
    req.send_response.assert_called_once_with(204)


def test_feed_retries(monkeypatch):
    from unittest.mock import Mock

    delay = Mock()
    good = Mock(status_code=200)
    good.json.return_value = [{"signal_id": "5"}]
    get = Mock(side_effect=[Mock(status_code=503), good])
    monkeypatch.setattr(snapshots.time, "sleep", delay)
    monkeypatch.setattr(snapshots.requests, "get", get)
    _, snapshot = snapshots.capture("signals")
    delay.assert_called_once_with(3)
    assert snapshot["rows"][0][0] == "5"


def test_outage_record(monkeypatch):
    from unittest.mock import Mock

    error = snapshots.requests.HTTPError(response=Mock(status_code=503))
    monkeypatch.setattr(snapshots, "capture", Mock(side_effect=error))
    saved = {}
    with pytest.raises(RuntimeError):
        snapshots.collect(saved.__setitem__)
    [(path, data)] = saved.items()
    assert path.startswith("traffic/failures/")
    assert not data["saved"]
    assert data["failed"]["signals"]["status"] == 503
    assert data["failed"]["incidents"]["status"] == 503
