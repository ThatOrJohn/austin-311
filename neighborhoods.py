"""Build neighborhoods.json: how City of Austin neighborhood planning areas
overlap the forecast's resolution 7 H3 grid.

Each planning area is filled with resolution 10 cells (about 0.015 km² each)
and counted by resolution 7 parent. Run again when the City revises
boundaries or grid.json changes, then rebuild. Only names and overlap shares
are stored; pages.mjs turns them into static area pages.
"""

import json, re, requests, h3

URL = (
    "https://services.arcgis.com/0L95CJ0VTaxqcmED/ArcGIS/rest/services/"
    "PLANNINGCADASTRE_neighborhood_planning_areas/FeatureServer/0/query"
)
FINE = 10
# Official names are upper case. Fix the ones title case gets wrong.
NAMES = {
    "UT": "University of Texas",
    "RMMA": "Mueller (RMMA)",
    "MLK": "MLK",
    "MLK-183": "MLK-183",
    "MCKINNEY": "McKinney",
    "ST. EDWARDS": "St. Edward's",
    "ST. JOHN": "St. John",
}


def name(raw):
    raw = raw.strip()
    return NAMES.get(raw) or re.sub(
        r"[A-Za-z]+", lambda m: m[0].capitalize(), raw.lower()
    )


def main():
    res = requests.get(
        URL,
        params={"where": "1=1", "outFields": "PLANNING_AREA_NAME", "outSR": 4326, "f": "geojson"},
        timeout=60,
    )
    res.raise_for_status()
    grid = set(json.load(open("grid.json")))
    fine = {}
    for feature in res.json()["features"]:
        label = name(feature["properties"]["PLANNING_AREA_NAME"])
        # Several planning areas come in more than one piece.
        fine.setdefault(label, set()).update(h3.geo_to_cells(feature["geometry"], FINE))
    area = h3.average_hexagon_area(FINE, "km^2")
    out = {}
    for label, cells in sorted(fine.items()):
        parents = {}
        for c in cells:
            p = h3.cell_to_parent(c, 7)
            parents[p] = parents.get(p, 0) + 1
        total = sum(parents.values())
        out[label] = {
            "km2": round(total * area, 2),
            # Share of the neighborhood in each forecast hexagon, outside-grid pieces omitted.
            "cells": {
                p: round(n / total, 4)
                for p, n in sorted(parents.items(), key=lambda kv: -kv[1])
                if p in grid
            },
        }
    json.dump(
        {
            "source": "City of Austin, Geospatial Services – Data Development: Neighborhood Planning Areas",
            "url": URL.rsplit("/query", 1)[0],
            "neighborhoods": out,
        },
        open("neighborhoods.json", "w"),
        indent=1,
    )
    print(len(out), "neighborhoods")


if __name__ == "__main__":
    main()
