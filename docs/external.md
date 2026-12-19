# External data experiment

Run `.venv/bin/python external_replay.py` from the project root with the project dependencies installed. It uses the checked-in aggregate replay and [covariate snapshot](external.json.gz). It needs no Austin portal access, private rows or API keys. No live code reads these features.

## Results through December 18, 2026

Fit fixed adjustments on January 1 through December 30, 2025. December 31 is unavailable at the first 2026 issue. Score all 352 replay days of 2026 across 314 mapped cells. These are exploratory comparisons. The UT pattern was already examined in both years, and the external data choices were explored on these dates.

| Map adjustment | Brier | Count MAE | Calibration error | Mean predicted daily total |
|---|---:|---:|---:|---:|
| Published map | .07869 | .48794 | .00725 | 219.43 |
| Constant only | .07868 | .48288 | .00731 | 211.74 |
| GFS forecast | .07864 | .48156 | .00705 | 211.83 |
| Recent observations | .07867 | .48512 | .00717 | 211.68 |
| Road inventory | .07865 | .48340 | .00697 | 211.84 |
| UT home game only | .07869 | .48802 | .00725 | 219.37 |
| Roads and GFS | .07860 | .48210 | .00695 | 211.93 |
| All four | .07860 | .48401 | .00694 | 212.09 |

**Keep the current count model.** Observed mapped volume averaged 221.60. Much of the apparent count improvement comes from scaling predictions down across the board. The constant adjustment alone reduces MAE but makes the total underestimate worse. The local UT adjustment raised MAE from 4.624 to 4.889 over the 35 stadium-area cell-days in 2026. Six training games offer little evidence for a stable correction.

**Test roads and GFS for occurrence prospectively.** Busy Brier fell from .13923 to .13891 and quiet Brier from .06705 to .06701. Ten-band weighted absolute calibration error fell in both groups. The all-cell paired Brier change was −.000086, with an exploratory 95% interval of [−.000171, −.000011]. The script resamples 5,000 sets of consecutive, nonoverlapping seven-day blocks, retaining the short last block and pairing all cells by day. This measures variation across dates, without accounting for model selection or refitting uncertainty.

**Keep the global first-category forecast.** No adjustment beat 26.7% top-one accuracy. Recent observations tied it and improved log loss from 2.396 to 2.391, while top-three accuracy fell from 49.4% to 48.0%.

## Method and provenance

The map uses the published learned log odds and log means as offsets for penalized logistic and Poisson fits. The weather and road models include a fitted constant. The isolated game adjustment applies only to game cells. Category models adjust the published global log probabilities with penalized softmax regression. Static roads have no day-to-day variation for the citywide category task. Weather scaling uses training dates only, road scaling uses the frozen grid, and standardized values are clipped to ±4. Rain and road measures use log(1 + value). The script reports the existing [replay metrics](models.md#judge-a-change).

Rebuild with `.venv/bin/python external_data.py`. Raw responses stay in ignored `data/external/`. Use an empty cache to refetch. Providers may revise archives. The snapshot contains derived features only.

- [Open-Meteo Previous Runs](https://open-meteo.com/en/docs/previous-runs-api) supplies NOAA GFS global forecasts at one Austin point (30.3, −97.7), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Each UTC valid hour uses the 48-hour lead series. Group by local target day, including 23/25-hour days. Store mean temperature (°C), summed hourly precipitation (mm) and peak gust (km/h). These are older forecasts than the freshest run available at 8 PM.
- [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/request/download.phtml?network=TX_ASOS) supplies ATT routine reports. Store temperature range (°F), hourly precipitation sum (inches, trace as zero) and peak gust or sustained wind (knots) across 24 hourly bins ending one hour before issue. Three days with fewer than 18 complete bins use training means. Historical receipt times and later corrections are unknown.
- [Texas AADT 2](https://services9.arcgis.com/eNX73FDxjlKFtCtH/ArcGIS/rest/services/Texas_AADT_2/FeatureServer) is a third-party copy of 2022 TxDOT roadway inventory last edited in October 2024. Some traffic counts are older. Split lines into pieces up to 100 m, assign midpoints to H3 cells and sum approximate segment km and km times daily traffic. Only 156 cells intersect listed segments. Zeros indicate no measured exposure in this layer and do not imply an absence of roads. Parallel segments may overlap.
- UT Athletics [2025](https://texaslonghorns.com/sports/football/schedule/2025) and [2026](https://texaslonghorns.com/sports/football/schedule/2026) regular-season home dates are transcribed in the script. Use cells centered within approximately 3 km of DKR. No attendance, outcomes or kickoff times enter the fit. Schedules are retrospective and lack revision histories.

## Prospective tracking

[Private live report](https://github.com/ThatOrJohn/austin-311-shadow/blob/main/REPORT.md) · [Workflow runs](https://github.com/ThatOrJohn/austin-311-shadow/actions/workflows/observe.yml)

The independent [observer](../shadow/README.md) reads published forecasts and writes paired records only in the separate private repository. The public site and its existing comparisons are untouched. Only the roads and GFS occurrence adjustment is under prospective evaluation. Run `.venv/bin/python fit_shadow.py` to reproduce the fixed model artifact locally. Changes here do not update the scheduled copy. Keep a new experiment separate if the baseline, grid or coefficients change.
