"""Cache public hourly inputs for the frozen replay, all times UTC."""

from pathlib import Path

import requests

import station as s

ROOT = Path("data/weather")
FIELDS = ["precipitation", "wind_gusts_10m", "temperature_2m"]


def fetch():
    ROOT.mkdir(exist_ok=True, parents=True)
    obs = ROOT / "ATT.csv"
    if not obs.exists():
        r = requests.get(
            "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py",
            params={
                "station": "ATT",
                "data": ["tmpf", "gust", "sknt", "p01i"],
                "year1": 2021,
                "month1": 9,
                "day1": 27,
                "year2": 2026,
                "month2": 12,
                "day2": 19,
                "tz": "Etc/UTC",
                "format": "onlycomma",
                "report_type": 3,
            },
            timeout=120,
        )
        r.raise_for_status()
        if not r.text.startswith("station,valid") or len(r.content) < 500000:
            raise ValueError(r.text[:200])
        obs.write_bytes(r.content)
    for year in range(2024, 2027):
        for month in range(1, 13, 3):
            path = ROOT / f"gfs-{year}-{month}.json"
            if path.exists():
                continue
            end = (
                s.date(year, month + 3, 1) - s.DAY
                if month < 10
                else s.date(year, 12, 31)
            )
            r = requests.get(
                "https://previous-runs-api.open-meteo.com/v1/forecast",
                params={
                    "latitude": 30.27,
                    "longitude": -97.74,
                    "models": "gfs_global",
                    "start_date": s.date(year, month, 1),
                    "end_date": min(end, s.date(2026, 12, 19)),
                    "hourly": ",".join(
                        f"{k}_previous_day{d}" for d in [1, 2] for k in FIELDS
                    ),
                },
                timeout=60,
            )
            r.raise_for_status()
            hourly = r.json()["hourly"]
            print(
                path,
                sum(v is not None for v in hourly["precipitation_previous_day2"]),
                flush=True,
            )
            s.dump(path, hourly)


if __name__ == "__main__":
    fetch()
