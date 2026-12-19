# Austin 311 private observer

[Comparison report](REPORT.md) · [Daily scores](scores.json) · [Scheduled checks](../../actions/workflows/observe.yml)

This independent job reads the public Mostly Complainty API. It has no permissions on the public deployment. It compares the published v1 occurrence probabilities with roads-gfs-v1 for the same 314 mapped cells. Counts and first-report categories are unchanged.

The fixed model adds road exposure and weather terms to the published log odds. The offsets come from a [Texas traffic inventory](https://services9.arcgis.com/eNX73FDxjlKFtCtH/ArcGIS/rest/services/Texas_AADT_2/FeatureServer) and a fit through December 30, 2025. They describe historical exposure, not live congestion. [Open-Meteo](https://open-meteo.com/en/docs/previous-runs-api) supplies NOAA GFS data under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Each hourly forecast uses the 48-hour lead. The saved weather vector contains target-day mean temperature in °C, total rain in mm and maximum gust in km/h.

GitHub Actions checks at 01:52, 02:52, 03:52, 04:52 and 15:27 UTC. Schedules can run late. Both predictions must be recorded before the target day with a two-minute buffer. A failed weather request can retry until then. Never reconstruct missed dates. An absent public forecast produces no pair. The job fails on changed frozen inputs or a new baseline version so they cannot silently mix with this experiment.

The job commits dated snapshots once and refreshes the report from the latest public settlements, including corrections. Each date counts once. The Brier score averages squared probability errors across mapped cell-days. Calibration error weights absolute prediction-frequency gaps across ten probability bands. Busy cells have a weekday baseline mean of at least one. Results are descriptive and never trigger promotion.

Use Run workflow on main for a manual refresh. To stop, disable the workflow. Retain existing calls and model.json for audit.
