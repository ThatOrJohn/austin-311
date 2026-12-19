"""Set the station's Central issue hour and the corresponding UTC wakeups."""

import argparse
from pathlib import Path
import json

parser = argparse.ArgumentParser()
parser.add_argument(
    "hour", type=int, choices=range(14, 23), help="Local hour in 24-hour notation"
)
args = parser.parse_args()
config = Path("vercel.json")
v = json.loads(config.read_text())
v.setdefault("env", {})["ISSUE_HOUR_CT"] = str(args.hour)
for entry in v["crons"]:
    if not entry["path"].startswith("/api/live?slot="):
        continue
    slot = entry["path"].split("=")[-1]
    if slot != "morning":
        offset = {"summer": 5, "winter": 6, "retry": 7}[slot]
        entry["schedule"] = f"0 {(args.hour + offset) % 24} * * *"
config.write_text(json.dumps(v, indent=2) + "\n")
