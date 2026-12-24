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

The [Live calls scorecard](https://mostly-complainty.vercel.app/?view=live#record) tracks v1 against holiday-gfs-v1. The visible map and first-report pick still use the existing production models. There is no automatic promotion. The [switching rule](#switching-rule) sets when we would change maps.

The authenticated 00 UTC weather job prepares tomorrow's GFS features and runs a test fit. Only weather is cached at this step. The evening station freezes production first, then fits the challenger from the same 311 snapshot, weekly anchor, calibration split and grid. If necessary, a later evening run restores 311 revisions as of the original sync. Snapshot and training date must match. A missing target forecast skips the pair. No new challenger can be issued in the final two minutes or after midnight.

The private Blob store holds weather/gfs-v1.gz and immutable challengers/holiday-gfs-v1/YYYY-MM-DD.gz. The repository's gfs-history.json contains the derived historical inputs through December 18, 2026 from [Open-Meteo](https://open-meteo.com/en/docs/previous-runs-api). Values in order are log-scaled daily and first-six-hour precipitation, scaled peak gust above 30 km/h, freeze and heat indicators, and a missingness flag. Forecast hours follow the same lead selection as replay. Missing training dates use the flagged vector.

The live archive embeds challenger maps in probability and count order. The comparison object in /api/live contains overall, recent (30 most recent settled pairs), daily, pending and unpaired. A missed production day appears separately in missed. Metrics use the latest settled counts for both maps. Revisions replace the scored outcome for a date without double counting. For each all/busy/quiet slice, metrics list production then challenger. Each contains Brier score, count MAE and calibration bins. The usual weekday mean defines busy at one or more. The unmapped bucket is excluded.

To verify the hosted fit without issuing, run `vercel crons run '/api/live?weather=prepare'` before the normal evening issuance and check for Challenger preflight in the production logs. A successful production comparison logs Challenger frozen. Weather errors leave the current map available.

## Switching rule

Written December 24, 2026, before any day in the window had a result. December 20 was already scored, so it does not count.

The candidate is holiday-gfs-v1. It would replace v1's report chances and counts on the map. The first-report pick would stay the same.

The window is the 12 target dates from December 21, 2026 through January 1, 2027. December 24, 25, 26 and 31 and January 1 carry a holiday flag. The other seven are ordinary days. Decide on the first station run after January 1 settles, normally the morning of January 5, using the counts available then. Later corrections do not reopen the decision.

Switch only if every line holds for the candidate against v1 on the same days:

| Measure | Requirement |
|---|---|
| Citywide MAE, all days | Lower |
| Citywide MAE, ordinary days | No more than 5 reports higher |
| Cell count MAE | No higher |
| Busy and quiet cell count MAE | Neither more than 1% higher |
| Brier score | No higher |
| Calibration error in ten bands | No more than .003 higher |

Citywide totals are unrounded and include unmapped reports. The other measures cover the 314 mapped cells. At least 10 of the 12 days need a frozen forecast from both models and a result, including Christmas Day and New Year's Day. Otherwise keep v1.

If any line fails, keep v1. The challenger can keep running, but another attempt needs a new rule and a window that has not started. If all pass, a person makes the change. Bump `VERSION`, preserve issued calls and keep freezing v1 privately through March 20, 2027 for the [hybrid comparison](models.md#prospective-hybrid-comparison). The holiday card and the live comparison read v1 calls, so update both first.

[The script](../switch_rule.py) applies the rule to the public feed and changes nothing:

```sh
.venv/bin/python switch_rule.py
```

The limits come from 235 simulated 12-day windows between January 2025 and December 2026. The ordinary-day limit is near the 90th percentile of the change (+4.9 reports) and the calibration limit is near the 95th (+.0027). The rule passed in 45 of 161 windows without a holiday, 41 of 74 with one, and in the window from December 21, 2025 through January 1, 2026. The candidate's inputs were chosen after seeing those dates, so these rates may flatter it. To repeat them, run `season_replay.py` and then `switch_rule.py --simulate`.

## Holiday bet

From December 23, 2026 through January 15, 2027, the live page compares citywide totals from v1 and holiday-gfs-v1 for December 24, 25 and 31 and January 1. [The card](../src/HolidayBet.tsx) reads the forecasts already in /api/live and sums the count maps including the unmapped bucket. Before a target day starts, an absent call is shown as due. After that it is shown as missed and never filled in. Once a day settles, the smaller absolute error in the unrounded citywide total is marked closer. Corrections can change the result. This tally is descriptive and does not decide promotion. The same four days do count toward the [switching rule](#switching-rule), alongside eight others.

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

## Time-of-year test

The map model has no input for the time of year. In both replay years it guessed too high in November and December. [This test](../season_replay.py) adds the yearly sine and cosine that the first-report model already uses to the count and occurrence fits. We fixed the candidates, dates and slices in the script before running it. Two yearly waves are a sensitivity check. The weekly fits, seeds and calibration match v1, and the v1 run reproduces the published archive.

Historical simulation, not live results. Bias is forecast minus actual, in reports a day. Fall means November and December, ending December 18 in 2026. Ordinary days carry no holiday flag.

| Period | Model | Cell MAE | Brier | Citywide MAE | Fall bias | Fall MAE | Fall MAE, ordinary days |
|---|---|---:|---:|---:|---:|---:|---:|
| 2025 (365 days) | v1 | 0.47518 | 0.07744 | 33.4 | +29.9 | 37.9 | 28.0 |
|  | v1 + time of year | 0.47616 | 0.07736 | 32.5 | +15.6 | 31.6 | 23.0 |
|  | v1 + two yearly waves | 0.47514 | 0.07729 | 32.7 | +5.7 | 31.0 | 23.8 |
|  | Holidays + weather | 0.46256 | 0.07707 | 30.5 | +16.0 | 29.4 | 27.4 |
|  | Holidays + weather + time of year | 0.46128 | 0.07702 | 29.1 | +3.0 | 24.8 | 22.6 |
| Jan 1 – Dec 18, 2026 (352 days) | v1 | 0.48794 | 0.07869 | 29.4 | +31.8 | 36.8 | 27.6 |
|  | v1 + time of year | 0.48795 | 0.07857 | 28.3 | +16.7 | 31.0 | 23.2 |
|  | v1 + two yearly waves | 0.48753 | 0.07851 | 27.7 | +11.4 | 29.7 | 22.6 |
|  | Holidays + weather | 0.48124 | 0.07843 | 29.0 | +24.5 | 31.2 | 27.5 |
|  | Holidays + weather + time of year | 0.48006 | 0.07837 | 27.9 | +11.0 | 25.9 | 22.6 |

Change in citywide MAE from adding time of year, with a 90% interval from resampling seven-day blocks:

| Period | Added to | All days | Fall | Fall, ordinary days | Rest of year |
|---|---|---:|---:|---:|---:|
| 2025 | v1 | -0.9 (-2.1 to +0.4) | -6.3 (-10.0 to -3.0) | -5.0 (-8.7 to -1.7) | +0.2 (-1.0 to +1.4) |
| 2025 | Holidays + weather | -1.4 (-2.5 to -0.3) | -4.6 (-8.0 to -1.4) | -4.9 (-8.8 to -1.1) | -0.8 (-1.8 to +0.3) |
| 2026 | v1 | -1.1 (-2.1 to -0.2) | -5.8 (-11.5 to -0.8) | -4.4 (-7.6 to -1.6) | -0.4 (-1.3 to +0.6) |
| 2026 | Holidays + weather | -1.2 (-2.2 to -0.1) | -5.3 (-9.7 to -1.0) | -4.8 (-8.2 to -1.6) | -0.5 (-1.5 to +0.5) |

Time of year cut the fall overshoot by about half in both years and helped on ordinary fall days, where holidays and weather made almost no difference. The two fix different problems, and the combination had the lowest cell MAE of the five models in both years. Its citywide MAE was lowest in 2025. In 2026 v1 with two yearly waves was slightly lower (27.7 against 27.9). Added to v1 alone, time of year slightly raised cell MAE in 2025 (.47518 to .47616) and left 2026 unchanged. The combination still guessed low outside fall, by 7.1 reports a day in 2025 and 13.4 in 2026.

We looked for this effect because we had already seen the misses on these dates, and the replay holds only two falls. A live trial over the winter could show that the input does no harm. The next real test is November 2027. The live model is unchanged. [All scores and calibration bins](season-scores.json).
