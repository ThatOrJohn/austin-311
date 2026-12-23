# Austin 311 feature replay

The best count model added holidays and archived forecasts. The lowest overall occurrence error came from adding holidays alone. Keep the existing first-report pick. No tested feature set beat its 194 correct picks in 717 days. These are exploratory results, including a holiday and forecast combination tried after seeing the individual results. The live model remains v1.

## Results

January 1, 2025 through December 18, 2026, with 225,138 mapped cell-days. Lower Brier and mean absolute error (MAE) are better. Each row adds features to the same learned v1 models. The displayed first-report baseline uses global frequency and also got 194 right.

| Features | Brier | Count MAE | First correct |
|---|---:|---:|---:|
| v1 | .078049 | .481444 | 194 |
| Holidays | .077732 | .479065 | 194 |
| Overnight | .078049 | .481872 | 192 |
| Observations | .078034 | .481356 | 192 |
| Forecasts | .078058 | .474517 | 194 |
| Both weather sources | .078057 | .474879 | 192 |
| Holidays and forecasts | .077738 | .471730 | 194 |
| All | .077751 | .472511 | 189 |

| Period | Model | Brier | MAE | Busy MAE | Quiet MAE | Calibration error |
|---|---|---:|---:|---:|---:|---:|
| 2025 | v1 | .077435 | .475183 | 1.87566 | .217615 | .007781 |
| 2025 | Holidays and forecasts | .077068 | .462560 | 1.81727 | .213411 | .007409 |
| 2026 | v1 | .078686 | .487936 | 1.85414 | .225452 | .007253 |
| 2026 | Holidays and forecasts | .078433 | .481238 | 1.82318 | .223415 | .007138 |

Busy and quiet Brier scores also improved in both periods. Calibration uses ten bins weighted by cell-days. Quiet-cell calibration error rose slightly in 2026 from .005403 to .005507. [All scores and calibration bins](feature-scores.json) follow the [existing scoring format](models.md).

## Inputs and reproduction

Use the frozen seed and Python environment in the README. Run `python weather.py` then `OPENBLAS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 python experiments.py`. The script checks v1 against the frozen archive and writes state/experiments.json. No production job depends on these scripts. All candidates reuse the weekly replay fits, random seeds, dates, calibration and scoring functions.

- Calendar flags cover major holidays, their adjacent days and selected recurring US holidays with weekend observance rules. This approximates Austin closures.
- Midnight to 2 and 6 AM category averages use 7 and 28 days. First-category frequencies use 28 and 90 days. The map gets midnight to 6 AM cell averages. All end at D−2.
- [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/request/download.phtml) station ATT provides rain, wind and temperature before 6 PM Austin time on D−1. Three evaluation days lacked sufficient observations. Missing inputs use zeros and a missingness flag.
- [Open-Meteo Previous Runs](https://open-meteo.com/en/docs/previous-runs-api) supplies GFS Global predictions near downtown. Hourly precipitation, gusts and temperature use 24-hour lead when that leaves at least eight hours before simulated issuance, otherwise 48-hour lead. Forecast features begin January 20, 2024, with 841 earlier training days flagged missing. All evaluation days had coverage. These are citywide features. Actual publication times and retrospective corrections are unknown.

## Live comparison

The [Live calls scorecard](https://mostly-complainty.vercel.app/?view=live#record) tracks v1 against holiday-gfs-v1. The visible map and first-report pick still use the existing production models. There is no automatic promotion.

The authenticated 00 UTC weather job prepares tomorrow's GFS features and runs a test fit. Only weather is cached at this step. The evening station freezes production first, then fits the challenger from the same 311 snapshot, weekly anchor, calibration split and grid. If necessary, a later evening run restores 311 revisions as of the original sync. Snapshot and training date must match. A missing target forecast skips the pair. No new challenger can be issued in the final two minutes or after midnight.

The private Blob store holds weather/gfs-v1.gz and immutable challengers/holiday-gfs-v1/YYYY-MM-DD.gz. The repository's gfs-history.json contains the derived historical inputs through December 18, 2026 from [Open-Meteo](https://open-meteo.com/en/docs/previous-runs-api). Values in order are log-scaled daily and first-six-hour precipitation, scaled peak gust above 30 km/h, freeze and heat indicators, and a missingness flag. Forecast hours follow the same lead selection as replay. Missing training dates use the flagged vector.

The live archive embeds challenger maps in probability and count order. The comparison object in /api/live contains overall, recent (30 most recent settled pairs), daily, pending and unpaired. A missed production day appears separately in missed. Metrics use the latest settled counts for both maps. Revisions replace the scored outcome for a date without double counting. For each all/busy/quiet slice, metrics list production then challenger. Each contains Brier score, count MAE and calibration bins. The usual weekday mean defines busy at one or more. The unmapped bucket is excluded.

To verify the hosted fit without issuing, run `vercel crons run '/api/live?weather=prepare'` before the normal evening issuance and check for Challenger preflight in the production logs. A successful production comparison logs Challenger frozen. Weather errors leave the current map available.

## Holiday bet

From December 23, 2026 through January 15, 2027, the live page compares citywide totals from v1 and holiday-gfs-v1 for December 24, 25 and 31 and January 1. [The card](../src/HolidayBet.tsx) reads the forecasts already in /api/live and sums the count maps including the unmapped bucket. Before a target day starts, an absent call is shown as due. After that it is shown as missed and never filled in. Once a day settles, the smaller absolute error in the unrounded citywide total is marked closer. Corrections can change the result. This tally is descriptive. It is not one of the trial metrics above and does not affect promotion.

Historical simulation, not live results. These are citywide totals for every Thanksgiving, Christmas, New Year's Day and July 4 in the replay, plus both December eves.

| Date | v1 archive | v1 refit | Holidays + weather | Actual |
|---|---:|---:|---:|---:|
| 2025-01-01 | 172 | 191 | 88 | 57 |
| 2025-07-04 | 237 | 233 | 82 | 151 |
| 2025-11-27 | 228 | 229 | 97 | 36 |
| 2025-12-24 | 218 | 214 | 182 | 66 |
| 2025-12-25 | 208 | 205 | 58 | 46 |
| 2025-12-31 | 181 | 184 | 115 | 137 |
| 2026-01-01 | 176 | 179 | 72 | 81 |
| 2026-07-04 | 202 | 200 | 79 | 105 |
| 2026-11-26 | 226 | 223 | 88 | 26 |

The archive column holds the published replay calls. The other two columns call station.py and challenger.predict on the frozen seed with gfs-history.json, using the live weekly anchor and only reports available under the replay's timing convention. Weekday inputs matched the archive on all nine dates. The holiday features were chosen after exploring this period, so the table cannot show how well they work on new holidays.
