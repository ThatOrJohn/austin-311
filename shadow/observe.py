"""Read-only observer. Uses only the Python standard library."""
import hashlib
import json
import math
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen
from zoneinfo import ZoneInfo

SITE = "https://mostly-complainty.vercel.app"
GFS = "https://previous-runs-api.open-meteo.com/v1/forecast"
FIELDS = ["temperature_2m_previous_day2", "precipitation_previous_day2", "wind_gusts_10m_previous_day2"]
CT = ZoneInfo("America/Chicago")
UTC = timezone.utc
MODEL = json.loads(Path(__file__).with_name("model.json").read_text())


def get(url):
    with urlopen(url, timeout=25) as response:
        return json.load(response)


def digest(value):
    return hashlib.sha256(json.dumps(value, separators=(",", ":")).encode()).hexdigest()[:16]


def iso(ts):
    return datetime.fromtimestamp(ts, UTC).isoformat()


def weather(call):
    start, end = call["start"], call["end"]
    if end - start not in (82800, 86400, 90000) or end - 48*3600 >= call["issued"]:
        raise ValueError("Unexpected forecast lead or duration")
    params = dict(latitude=30.3, longitude=-97.7, start_date=iso(start)[:10],
                  end_date=iso(end)[:10], hourly=",".join(FIELDS), models="gfs_global")
    hourly = get(GFS + "?" + urlencode(params))["hourly"]
    rows = dict(zip(hourly["time"], zip(*(hourly[k] for k in FIELDS), strict=True), strict=True))
    temp, rain, gust = zip(*(rows[iso(t)[:16]] for t in range(start, end, 3600)))
    if not all(map(math.isfinite, temp + rain + gust)):
        raise ValueError("Missing weather")
    return [round(sum(temp)/len(temp), 2), round(sum(rain), 2), max(gust)]


def predict(base, values):
    temp, rain, gust = values
    z = sum(b * min(4, max(-4, (x-m)/s))
            for b, x, m, s in zip(MODEL["beta"], [temp, math.log1p(rain), gust],
                                  MODEL["center"], MODEL["scale"], strict=True))
    result = []
    for p, offset in zip(base, MODEL["offsets"], strict=True):
        if not 0 <= p <= 1:
            raise ValueError("Invalid baseline probability")
        p = min(1-1e-7, max(1e-7, p))
        result.append(round(1 / (1 + (1-p)/p * math.exp(-offset-z)), 8))
    return result


def identity(call):
    return digest([call[k] for k in ("date", "issued", "start", "end", "version", "maps")])


def freeze(call, path):
    if path.exists() or time.time() >= call["start"] - 120:
        return
    if (call["version"] != MODEL["baseline"] or call["issued"] > time.time()
            or datetime.fromtimestamp(call["start"], CT).isoformat()[:19] != call["date"]+"T00:00:00"):
        raise ValueError("Unexpected baseline or timestamp")
    if digest([c[3] for c in get(SITE + "/replay/index.json")["cells"]]) != MODEL["grid"]:
        raise ValueError("Grid mismatch")
    values = weather(call)
    base = call["maps"][2][:-1]
    shadow = predict(base, values)
    busy = [m >= 1 for m in call["maps"][1][:-1]]
    if len(busy) != len(base):
        raise ValueError("Invalid grid length")
    now = int(time.time())
    if now >= call["start"] - 120:
        return
    row = dict(date=call["date"], issued=call["issued"], frozen=now, start=call["start"],
               source=identity(call), model=MODEL["version"], modelHash=digest(MODEL),
               weather=values, current=base, challenger=shadow, busy=busy)
    with path.open("x") as f:
        json.dump(row, f, allow_nan=False)


def metrics(pairs):
    if not pairs:
        return None
    result = {}
    for label, selection in [("All", None), ("Busy", True), ("Quiet", False)]:
        samples = [(a, b, int(y > 0)) for row, truth in pairs
                   for a, b, y, busy in zip(row["current"], row["challenger"], truth,
                                            row["busy"], strict=True)
                   if selection is None or busy == selection]
        if not samples:
            continue
        group = {"cells": len(samples)}
        for i, model in enumerate(["current", "challenger"]):
            errors = [0.] * 10
            squared = 0.
            for sample in samples:
                p, y = sample[i], sample[2]
                errors[min(9, int(p*10))] += p-y
                squared += (p-y)**2
            group[model] = dict(brier=squared/len(samples),
                                calibration=sum(map(abs, errors))/len(samples))
        group["delta"] = group["challenger"]["brier"] - group["current"]["brier"]
        result[label] = group
    return result


def observe(days, root):
    root.mkdir(exist_ok=True)
    pending, missed, pairs, daily = [], [], [], []
    calls = {c["date"]: c for c in days}
    if set(p.stem for p in root.glob("*.json")) - calls.keys():
        raise ValueError("Feed missing previously tracked dates")
    for d, call in sorted(calls.items()):
        if datetime.strptime(d, "%Y-%m-%d").date().isoformat() != d:
            raise ValueError("Invalid date")
        path = root / (d + ".json")
        if "counts" not in call:
            freeze(call, path)
        if not path.exists():
            missed.append(d)
            continue
        row = json.loads(path.read_text())
        if row["source"] != identity(call) or row["modelHash"] != digest(MODEL):
            raise ValueError("Frozen comparison mismatch for " + d)
        if "counts" not in call:
            pending.append(d)
            continue
        if time.time() < row["start"] or time.time() < call["end"]:
            raise ValueError("Early outcome")
        # Recompute using the latest published settlement, including corrections.
        pairs.append((row, call["counts"][:-1]))
        daily.append(dict(date=d, revision=len(call.get("results", [])),
                          scores=metrics(pairs[-1:])))
    return dict(checked=iso(time.time()), model=MODEL["version"], pending=pending,
                unpaired=missed, settled=len(pairs), overall=metrics(pairs),
                recent30=metrics(pairs[-30:]), daily=daily)


def report(data):
    lines = ["# Austin 311 private occurrence comparison", "",
             f"Checked {data['checked']} · {data['model']} · {data['settled']} settled pairs",
             "", "Pending dates — " + (", ".join(data["pending"]) or "none"),
             "","Unpaired dates — " + (", ".join(data["unpaired"]) or "none"), ""]
    if not data["settled"]:
        lines.append("Waiting for paired settlements. No accuracy estimate yet.")
    for key, title in [("overall", "All dates"), ("recent30", "Latest 30 settled dates")]:
        if data[key]:
            lines += ["## " + title, "", "Lower is better. Negative change favors weather and traffic.", "",
                      "| Cells | Current Brier | Challenger Brier | Change | Current calibration error | Challenger calibration error |",
                      "|---|---:|---:|---:|---:|---:|"]
            for group, row in data[key].items():
                a, b = row["current"], row["challenger"]
                lines.append(f"| {group} | {a['brier']:.6f} | {b['brier']:.6f} | {row['delta']:+.6f} | {a['calibration']:.6f} | {b['calibration']:.6f} |")
            lines.append("")
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    data = observe(get(SITE + "/api/live")["days"], Path("calls"))
    Path("scores.json").write_text(json.dumps(data, indent=2) + "\n")
    Path("REPORT.md").write_text(report(data))
    print(report(data))
