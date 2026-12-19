"""Append private, coarse Austin traffic observations, independent of 311 issuance."""

import time
import traceback
from datetime import UTC, datetime, timedelta

import requests

from station import cell

FEEDS = {
    "signals": (
        "5zpr-dehc",
        "signal_id,operation_state,operation_state_datetime,processed_datetime",
    ),
    "incidents": (
        "dx9v-zd7x",
        "traffic_report_id,published_date,issue_reported,traffic_report_status,traffic_report_status_date_time",
    ),
}


def capture(name):
    dataset, fields = FEEDS[name]
    start = datetime.now(UTC)
    params = {
        "$select": fields + ",location",
        "$limit": 50000,
        "$order": fields.split(",")[0],
    }
    if name == "incidents":
        since = (start - timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%SZ")
        params["$where"] = f"published_date >= '{since}'"
    for delay in (0, 3, 12):
        if delay:
            time.sleep(delay)
        try:
            response = requests.get(
                f"https://data.austintexas.gov/resource/{dataset}.json",
                params=params,
                headers={
                    "User-Agent": "MostlyComplainty/1.0 (+https://mostly-complainty.vercel.app)"
                },
                timeout=(5, 20),
            )
        except (requests.Timeout, requests.ConnectionError):
            if delay == 12:
                raise
            continue
        if response.status_code not in (500, 502, 503, 504):
            break
    response.raise_for_status()
    rows = response.json()
    observed = time.time_ns()
    if len(rows) >= 50000 or (not rows and name == "signals"):
        raise ValueError("Suspicious feed size")
    keys = fields.split(",")
    values = [
        [
            row[keys[0]],
            *(row.get(k) for k in keys[1:]),
            cell((row.get("location") or {}).get("coordinates", (0, 0))),
        ]
        for row in rows
    ]
    key = f"traffic/{name}/{start:%Y-%m}/{observed}.json.gz"
    return key, {
        "dataset": dataset,
        "requested": start.isoformat(),
        "observed_ns": observed,
        "query": params,
        "fields": keys + ["h3"],
        "rows": values,
    }


def collect(put):
    results = {}
    failures = {}
    for name in FEEDS:
        try:
            key, data = capture(name)
            put(key, data)
            results[name] = len(data["rows"])
            print("Stored", key, results[name], flush=True)
        except Exception as exc:  # noqa: BLE001 - keep the other feed on storage errors
            traceback.print_exc()
            failures[name] = {
                "type": type(exc).__name__,
                "status": getattr(getattr(exc, "response", None), "status_code", None),
            }
    if failures:
        put(
            f"traffic/failures/{time.time_ns()}.json.gz",
            {"saved": results, "failed": failures},
        )
        raise RuntimeError("Incomplete traffic snapshot")
    return results
