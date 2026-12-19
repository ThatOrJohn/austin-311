import csv, glob, collections, hashlib
from station import *
import html, re


def classify(s):
    s = re.sub(r"^(ATD|SBO|TPW|PW|PWD|ZZ) (?:- )?", "", html.unescape(s.strip()))
    for pattern, name in [
        ("Parking Violation|Parking Permit Enforcement", "Parking enforcement"),
        ("Traffic Signal|Signal Timing", "Traffic signals"),
        ("Parking Machine|Pay-by", "Parking meters"),
        ("Sign |Sign$|Signs", "Signs"),
        ("Pothole", "Potholes"),
        ("Debris|Spillage", "Street debris"),
        ("Tree|Mowing", "Trees & mowing"),
        ("Sidewalk|Curb", "Sidewalks & curbs"),
        ("Striping", "Road markings"),
        ("Pavement|Resurfacing|Alley", "Road surfaces"),
        ("Bicycle|Pedestrian|Micromobility", "Walking & cycling"),
        ("School", "School zones"),
        ("Work Zone|Construction|Permit|Closure", "Construction & permits"),
        ("Right of Way|Obstruction", "Obstructions"),
        ("Speed|Traffic Engineering", "Traffic engineering"),
    ]:
        if re.search(pattern, s):
            return name
    return "Other"


if __name__ == "__main__":
    rows = {}
    cross = {}
    dup = loc = 0
    path = glob.glob("data/*.csv")[0]
    for r in csv.DictReader(open(path)):
        i = r["Service Request Number"]
        assert i not in rows
        raw = r["Service Request Description"]
        cross[raw] = classify(raw)
        t = datetime.strptime(r["Created Date"], "%Y %b %d %I:%M:%S %p")
        xy = r["Location"]
        loc += bool(xy)
        dup += int(r["Is Duplicate"])
        int(r["Fiscal Year"].replace(",", ""))
        rows[i] = [
            stamp(t),
            raw,
            cell(list(map(float, xy[7:-1].split()))) if xy else "",
        ]
    grid = collections.Counter(
        c for t, s, c in rows.values() if c and t < mid("2025-01-01")
    )
    print(
        len(rows),
        loc,
        dup,
        len(grid),
        sum(grid.values()),
        sum(n < 30 for n in grid.values()),
        sum(c in grid for t, s, c in rows.values()),
    )
    Path("crosswalk.json").write_text(json.dumps(cross, sort_keys=True, indent=2))
    dump("grid.json", sorted(grid))
    Path("api/_seed.gz").write_bytes(pack(rows))
    print(hashlib.sha256(Path("api/_seed.gz").read_bytes()).hexdigest())
