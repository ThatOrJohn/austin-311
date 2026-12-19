# How a forecast reaches the dashboard

[Project and setup](../README.md) · [Models and evaluation](models.md)

A **call** is a forecast for one Austin date. It contains a citywide prediction for the first report after midnight and a map of daily reporting activity. The historical replay simulates calls from a fixed export. The live station publishes calls before their target dates, then adds observed outcomes as the City feed catches up.

Both paths use [`History`](../station.py) for features, fitting and prediction, and [`scores()`](../replay.py) for evaluation. The browser renders saved predictions. Opening the dashboard never triggers training.

```mermaid
flowchart TD
    CSV[City CSV] --> Seed[seed.py]
    Seed --> Base[Private seed]
    Seed --> Schema[grid.json and crosswalk.json]
    Schema --> H[station.py / History]
    Base --> Replay[replay.py]
    Base --> Live[pipeline.py]
    API[City API] --> Live
    Ledger[Private ledger] <--> Live
    Replay --> H
    Live --> H
    H --> Sim[Simulated calls plus outcomes]
    H --> Calls[Frozen live calls]
    Sim --> Archive[forecasts.json.gz]
    Archive --> Unpack[unpack.mjs]
    Unpack --> UI[React and Leaflet]
    Calls --> Export[Settlement and public export]
    Export --> Endpoint[GET /api/live]
    Endpoint --> UI
```

## From City rows to model inputs

1. [`seed.py`](../seed.py) reads the December 19, 2026 CSV snapshot. Each distinct service request number maps to `[createdUnixSeconds, rawDescription, h3CellOrEmptyString]` in private `api/_seed.gz`. A duplicate flag does not remove a distinct ID. The projection drops addresses and coordinates.
2. The same script writes [`crosswalk.json`](../crosswalk.json) from ordered description rules and [`grid.json`](../grid.json) from resolution 7 cells seen before 2025. Running it **rewrites both files**. Use the original snapshot to reproduce v1.
3. [`station.py`](../station.py) interprets City wall times in `America/Chicago`, uses the later occurrence of a repeated hour and rejects nonexistent times. It builds day boundaries from consecutive local midnights, so a day can span 23 or 25 hours.
4. `History.__init__` sorts by creation time and then string ID, maps descriptions to sorted category indices and accumulates counts by day and cell. Unrecognized labels become Other. Locations outside the frozen grid and missing locations share a final unmapped column. Even an unmapped report can win the first-report prediction.

## Historical path

[`replay.py`](../replay.py) constructs one history through the partial snapshot day. It walks January 1, 2025 through December 18, 2026, calls `fit` every seven targets and calls `predict` and `truth` for each date. The [model walkthrough](models.md) explains which rows each step can use.

The writer saves daily JSON, a compact date index and period scores under `public/replay/`, then packages **all JSON files in that directory** into the tracked `public/forecasts.json.gz`. Keep unrelated files out of it. To regenerate from the private seed in a fresh checkout, create the directory first with `mkdir -p public/replay`.

The npm prebuild and predev hooks run [`unpack.mjs`](../unpack.mjs). It expands the archive into static files. Changes to Python models only reach the historical dashboard after regenerating the archive and rebuilding.

## Live path

[`api/live.py`](../api/live.py) handles two kinds of GET requests. Without a query it reads the cached public export. A query requires the cron bearer secret and starts a run. The slot names in [`vercel.json`](../vercel.json) identify wake-up times. The Austin clock determines whether a forecast is due.

Follow [`pipeline.execute`](../pipeline.py) with the command `run` in this order.

1. **Restore and sync.** Apply the latest revision per ID to the seed. Fetch a seven-day overlap behind the newest creation plus a rotating older slice of up to 14 days. Check unique IDs, row count and maximum update time across pagination. Both slices are staged before checkpoints advance. A missing ID alone never proves deletion.
2. **Settle earlier calls.** Wait until the newest creation (`water`) reaches the target end and a successful poll (`sync`) reaches the end plus the call's allowance, normally 72 hours. Recompute affected outcomes and append a result only when truth changes. A corrected creation time marks both the old and new timestamps for reconsideration.
3. **Issue if due.** From 8 PM Central by default, consider tomorrow only. Skip dates already issued. Reject a feed more than 36 hours behind, a sync older than six hours or a prediction with 120 seconds or less left before midnight. Fit in memory, freeze the dated payload, then save it to the ledger. Missed dates stay visible as gaps.
4. **Export.** `public()` overlays the latest truth on each settled call and computes overall and per-version scores. Pending calls have no `actual` and do not enter the scores. The production wrapper also archives new settlement versions separately.

| Purpose | Local CLI | Production private Blob |
| --- | --- | --- |
| Prevent overlapping writes | Exclusive file lock in `state/` | One attempt per UTC hour under `locks/` |
| Mutable checkpoints, revisions and calls | `state/ledger.json` | `ledger.gz` |
| Original forecast | `state/YYYY-MM-DD.json` | `calls/YYYY-MM-DD.gz` |
| Outcome history | Ledger entry's `results` | Ledger plus `truth/YYYY-MM-DD-N.gz` |
| Replaceable dashboard data | `state/public.json` | `public.gz` |

The CLI can redirect its state directory with `STATE_DIR`. [Vite](../vite.config.ts) always serves `state/public.json` at `/api/live` and returns empty arrays when it is absent. Local requests never invoke the production scheduler. See [hosting and recovery](../README.md#hosting-and-recovery) for deployment and repair.

## Reading a call in the browser

In [`src/main.tsx`](../src/main.tsx), `App` loads the replay index, replay scores and live export together. With no view specified it prefers live when calls exist. Historical navigation fetches a dated JSON file. Live navigation uses records already in `days`. A failed live request still allows replay.

**Both views decode arrays using the replay index.** Changing label order or grid membership can silently relabel old calls. Preserve the v1 order or provide version-specific decoding before changing either dictionary.

| Daily field | How to read it |
| --- | --- |
| `next[model][k]` | Probability of `index.cats[k]`. Models are global, weekday and multinomial in that order. `Board` ranks the global distribution. |
| `maps[layer][j]` | Weekday probability, weekday mean, calibrated probability and learned mean in that order. `MapPanel` uses layer 2 for chance and layer 3 minus layer 1 for change from usual. |
| `index.cells[j]` | Latitude, longitude, boundary and H3 ID. The extra final map and count entry has no polygon. |
| `likely[j]` | Up to two category indices from the prior 365 eligible days in that cell. The dashboard uses this historical ranking as its baseline forecast when shares are unavailable. |
| `actualTypes[j]` | Replay and settled live calls. The next eligible settlement appends a new result for older calls missing this field. Pairs of category index and observed report count for the selected Austin calendar day. Counts sum to `counts[j]`. An empty list means zero reports. |
| `typeShares[j]` | Optional ranked pairs of category index and projected share of reports in cell j. Up to three pairs, empty below 30 reports. Earlier calls omit this field. |
| `actual`, `at`, `counts[j]` | Winning category index, first creation time and number of reports in cell j during the target day. |
| `issued`, `cutoff`, `start`, `end`, `sync` | Unix seconds for issuance, exclusive feature cutoff, target boundaries and last sync. Replay has a simulated issue time and null sync. |
| `trained`, `version`, `code`, `snapshot`, `config` | Training-through date, model version, code identifier, input identifier and `[issueHourCT, allowanceHours, resolution]`. Replay tags the full history digest with the simulation date. |

For a concrete example, [decode a call from the archive](models.md#inspect-a-real-call).
