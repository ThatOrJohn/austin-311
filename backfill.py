"""Append only aggregate local category forecasts and outcomes to the frozen replay."""
import gzip
import json
from pathlib import Path

import station as s


def backfill(archive, rows):
    metadata = archive["index"]
    history = s.History(rows, "2026-12-19")
    if metadata["cats"] != s.cats or [c[3] for c in metadata["cells"]] != s.grid:
        raise ValueError("Replay categories or grid changed")
    covered = 0
    for day in metadata["days"]:
        date = day["date"]
        call = archive[date]
        i = s.index(date)
        if (call["snapshot"] != history.snapshot + "-sim-" + s.day(i - 1)
                or call["cutoff"] != s.mid(s.day(i - 1))):
            raise ValueError(f"Seed or cutoff mismatch for {date}")
        result = history.area_types(i)
        if result["likely"] != call["likely"]:
            raise ValueError(f"Historical rankings differ for {date}")
        if "typeShares" in call and call["typeShares"] != result["typeShares"]:
            raise ValueError(f"Predictions differ for {date}")
        actual = history.actual_types(i)
        if [sum(n for _, n in cell) for cell in actual] != call["counts"]:
            raise ValueError(f"Actual totals differ for {date}")
        call["actualTypes"] = actual
        call["typeShares"] = result["typeShares"]
        covered += sum(bool(v) for v in result["typeShares"][:-1])
    return covered


if __name__ == "__main__":
    path = Path("public/forecasts.json.gz")
    archive = json.loads(gzip.decompress(path.read_bytes()))
    covered = backfill(archive, s.seed())
    print("Area-days with estimated shares", covered)
    temp = path.with_suffix(".tmp")
    temp.write_bytes(s.pack(archive))
    temp.replace(path)
