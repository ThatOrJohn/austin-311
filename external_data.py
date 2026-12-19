"""Rebuild the small offline covariate snapshot. Run from the project root."""
import csv
import gzip
import json
import math
from datetime import datetime
from pathlib import Path

import h3
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from station import UTC, mid, pack, read

CACHE = Path("data/external")
OUTPUT = Path("docs/external.json.gz")
TRAFFIC = "https://services9.arcgis.com/eNX73FDxjlKFtCtH/ArcGIS/rest/services/Texas_AADT_2/FeatureServer/0"
GFS = ["temperature_2m_previous_day2", "precipitation_previous_day2", "wind_gusts_10m_previous_day2"]


def fetch(name, url, **params):
    path = CACHE / name
    if not path.exists():
        with requests.Session() as client:
            client.mount("https://", HTTPAdapter(max_retries=Retry(
                total=3, backoff_factor=1, status_forcelist=(429, 500, 502, 503, 504))))
            response = client.get(url, params=params, timeout=90)
            response.raise_for_status()
            if name.endswith(".json") and "error" in response.json():
                raise ValueError(response.text[:400])
            path.write_bytes(response.content)
    return path


def roads(grid):
    # Reject silently revised inventories and partial pages.
    meta = read(fetch("inventory.json", TRAFFIC, f="json"))
    if meta["editingInfo"]["dataLastEditDate"] >= mid("2025-01-01") * 1000:
        raise ValueError("Need pre-replay road inventory")
    features = {cell: [0., 0.] for cell in grid}
    last = 0
    while True:
        page = read(fetch(f"roads-{last}.json", TRAFFIC + "/query", f="json",
                          geometry="-98.08,30.01,-97.38,30.59", geometryType="esriGeometryEnvelope",
                          inSR=4326, outSR=4326, spatialRel="esriSpatialRelIntersects",
                          where=f"FID > {last}", orderByFields="FID ASC",
                          outFields="FID,ADT_CUR,ADT_YEAR", resultRecordCount=2000))
        for item in page["features"]:
            a = item["attributes"]
            if a["FID"] <= last or int(a["ADT_YEAR"] or 0) > 2022:
                raise ValueError(a)
            last = a["FID"]
            for line in item.get("geometry", {}).get("paths", []):
                for (x, y), (u, v) in zip(line, line[1:]):
                    km = math.hypot(96 * (u-x), 111 * (v-y))
                    n = max(1, math.ceil(km / .1))
                    for j in range(n):
                        t = (j + .5) / n
                        cell = h3.latlng_to_cell(y+t*(v-y), x+t*(u-x), 7)
                        if cell in features:
                            features[cell][0] += km / n
                            features[cell][1] += km / n * max(0, a["ADT_CUR"] or 0)
        print("Last road ID", last, flush=True)
        if not page.get("exceededTransferLimit"):
            break
        if not page["features"]:
            raise ValueError("Incomplete traffic page")
    return {k: [round(x, 3) for x in v] for k, v in features.items()}


def observations():
    path = fetch("att.csv", "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py",
                 station="ATT", data=["tmpf", "p01i", "sknt", "gust"],
                 year1=2024, month1=12, day1=28, year2=2026, month2=12, day2=19,
                 tz="Etc/UTC", format="onlycomma", latlon="no", elev="no",
                 missing="M", trace="T", direct="no", report_type=3)
    hours = {}
    with path.open() as src:
        for row in csv.DictReader(src):
            ts = int(datetime.fromisoformat(row["valid"]).replace(tzinfo=UTC).timestamp())
            if "M" in (row["tmpf"], row["p01i"], row["sknt"]):
                continue
            hours[ts // 3600] = (float(row["tmpf"]), float(row["p01i"].replace("T", "0")),
                                 float(row["sknt"] if row["gust"] == "M" else row["gust"]))
    return hours


def forecast():
    hourly = read(fetch("gfs-utc.json", "https://previous-runs-api.open-meteo.com/v1/forecast",
                        latitude=30.3, longitude=-97.7, start_date="2025-01-01",
                        end_date="2026-12-19", hourly=",".join(GFS), models="gfs_global"))["hourly"]
    return {int(datetime.fromisoformat(t).replace(tzinfo=UTC).timestamp()) // 3600: vals
            for t, *vals in zip(hourly["time"], *(hourly[k] for k in GFS), strict=True)}


def weather(call, obs, gfs):
    # Entire hourly bins ending at least one hour before the evening issue.
    stop = call["issued"] // 3600 - 1
    recent = [obs[i] for i in range(stop-24, stop) if i in obs]
    if len(recent) < 18:
        recent = []
    hours = range(call["start"] // 3600, call["end"] // 3600)
    if (hours[-1] - 48) * 3600 >= call["issued"]:
        raise ValueError("Forecast too recent")
    temp, rain, gust = zip(*(gfs[i] for i in hours))
    result = [round(sum(temp)/len(temp), 2), round(sum(rain), 2), max(gust)]
    if recent:
        f, inches, knots = zip(*recent)
        result += [max(f)-min(f), round(sum(inches), 2), max(knots)]
    return result


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True, parents=True)
    traffic = roads(read("grid.json"))
    obs, gfs = observations(), forecast()
    archive = json.loads(gzip.decompress(Path("public/forecasts.json.gz").read_bytes()))
    days = {d: weather(call, obs, gfs) for d, call in archive.items() if d.startswith("20")}
    print("Days with sparse observations", sum(len(v) == 3 for v in days.values()))
    OUTPUT.write_bytes(pack(dict(roads=traffic, weather=days)))
