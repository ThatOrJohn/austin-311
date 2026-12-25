# How the forecasts work

[Project and results](../README.md#replay-and-model-selection) · [Architecture and JSON fields](architecture.md)

Start with [`History` in station.py](../station.py). Its constructor builds daily features and labels, `fit` estimates coefficients, `predict` emits all candidates and `truth` supplies replay outcomes. The models predict **reports submitted to Austin 311**. A high forecast can reflect reporting habits as well as conditions on the ground.

## Follow one target date

For Friday, December 18, 2026, the replay uses this timeline in Austin time.

| When | What happens |
| --- | --- |
| December 14 | Last training day for the weekly fit anchored on December 16. |
| December 16 | Last day of activity used in the target's rolling features. |
| December 17 at noon | Assumed availability of December 16 reports under the replay's next-day publication convention. |
| December 17 at 8 PM | Simulated issuance. The current partial day is excluded. |
| December 18 at midnight | Start looking for the first report and counting reports per cell. |
| December 19 at midnight | Stop counting reports for the map. |

For target day D, the exclusive feature cutoff is midnight starting D−1. The one-day lag therefore describes D−2. Rolling windows use daily averages over 1, 7 and 28 days ending there. Weekly coefficients and daily features have different dates.

[`replay.py`](../replay.py) refits every seven dates starting January 1, 2025, a Wednesday. [`pipeline.fit`](../pipeline.py) recomputes coefficients for each live issue using the preceding or same Friday as its anchor, counting weeks from October 1, 2021. Both use an expanding history through two days before the anchor. Even with identical rows, the two schedules can produce different predictions.

The seed records creation times but lacks original publication and revision history. The noon assumption is implemented by shifting the feature windows. It cannot reproduce exactly what a forecaster saw. Earlier exploration also touched 2026. Treat replay scores as retrospective evidence and evaluate prospective performance on frozen live calls.

## First report after midnight

The label is the category of the earliest request at or after the start, breaking ties by string ID. If Austin has a day with no reports, the search can extend into the next day while every map count for the empty day stays zero. The classifier's training mask requires the winning event itself to precede the training cutoff.

Each candidate emits 16 probabilities in category order.

| Candidate | Calculation |
| --- | --- |
| Global, `next[0]` | Count historical midnight winners through D−2, add one per category and normalize. Each eligible date contributes one winner regardless of daily volume. |
| Weekday, `next[1]` | Apply the same smoothing to winners on prior occurrences of the target weekday. |
| Multinomial, `next[2]` | Fit a linear score per category and use softmax to turn the scores into a probability distribution. |

The multinomial inputs are an intercept, weekday indicators, annual sine and cosine, hours since the last report at cutoff capped at six and divided by six, and rolling daily counts per category divided by 100. Those counts include **all** reports, whereas the labels describe only the first. `category_fit` runs 100 full-batch gradient steps with learning rate 0.45 and L2 coefficient 0.012.

The dashboard shows the global model because the learned candidate tied its top-one accuracy in both replay periods. A better top-three result in 2026 alone did not justify switching.

## Daily map

For each of 314 cells and one unmapped bucket, the model asks two separate questions over the local interval `[start, end)`.

- **Occurrence** estimates the probability of at least one report. A 70% chance means roughly seven positive days among ten comparable predictions.
- **Count** estimates the average number of reports, including zero days. A mean of 2.5 is possible even though every observation is an integer.

### Predicted report types in a selected cell

The dashboard uses the prior 365 eligible days through D−2 to predict the local mix of reports. With at least 30 reports, each report gets one vote and reports on the target weekday get one extra vote. Divide each category’s votes by all votes in the cell and display the top three. These shares can sum to less than 100% because other categories are omitted. They estimate the type of a report given that one arrives. They do not measure the chance of at least one report of each type.

Older calls and sparse cells use a simpler forecast that carries forward the top two local categories from the same window, without percentages. Cells with no history show no prediction. The weekday weighting and minimum sample size are heuristics. The citywide first-report scores do not evaluate these local rankings.

### Start with the usual weekday

For one weekday, let `n` be the number of previous matching days. For each cell, `total` is either the sum of its daily counts or the number of days with a report. Compute each baseline separately.

```text
prior    = (mean of totals across all buckets + 0.3) / (n + 1)
baseline = (total + 5 × prior) / (n + 5)
```

This gives each cell five days of shared information. With little history, a quiet cell avoids a hard zero. With many observations, its own weekday record dominates.

### Learn adjustments and calibrate probabilities

`History.mx` holds seven inputs per cell-day. They are an intercept, the weekday count baseline, local 1/7/28-day rates, the average seven-day rate of adjacent in-grid H3 cells, and a short-term trend. Rates and the baseline use `log(1 + value)`. Trend subtracts the transformed 28-day rate from the transformed seven-day rate.

`History.fit` skips the first 180 days for map fitting and reserves the latest 90 eligible days for calibration. It samples 22,000 day and bucket pairs with replacement from the remaining history using fixed seeds 311 and 42. Zero counts stay in the sample. Each regression shares its coefficients across cells.

```text
expected count = weekday mean × exp(features · Poisson coefficients)
raw log odds   = logit(weekday probability) + features · logistic coefficients
final chance   = sigmoid(a + (1 + b) × raw log odds)
```

The weekday estimates enter as fixed starting values called offsets. With zero adjustments the forecasts equal those baselines. The last equation fits an intercept and slope correction on all buckets in the reserved window. Only occurrence gets this calibration step. The shared NumPy solver `glm` runs eight Newton updates with an L2 penalty of 20.

## Inspect a real call

Run this from the repository root with Python 3. It reads the checked-in archive directly and needs no private data or third-party packages.

```python
import gzip
import json

with gzip.open("public/forecasts.json.gz", "rt") as archive:
    data = json.load(archive)

index = data["index"]
call = data["2026-12-18"]
p = call["next"][0]
winner = max(range(len(p)), key=p.__getitem__)
print(index["cats"][winner], index["cats"][call["actual"]])

usual_p, usual_mean, chance, mean = call["maps"]
j = max(range(len(index["cells"])), key=mean.__getitem__)
print(index["cells"][j][3], chance[j], mean[j], call["counts"][j])
```

The global model picked **Traffic signals**. The first report was **Road markings**. The cell with the highest learned mean, `87489e346ffffff`, had a 99.42% chance of activity and an expected count of 25.52. It received 17 reports. The occurrence prediction was close to the observed 1, while the count missed by 8.52.

## Judge a change

[`scores()`](../replay.py) groups settled calls into 2025, 2026 and live. It also supplies the live per-version comparisons in [`pipeline.public`](../pipeline.py).

| Metric | Unit and interpretation |
| --- | --- |
| Top one / top three | Fraction of dates with the winner ranked first or in the first three. Higher is better. Stable sorting breaks probability ties by category order. |
| Log loss | Average negative natural log of the probability assigned to the winner. Lower is better. Confident misses cost more. |
| Brier score | Mean squared difference between chance and the observed zero or one per mapped cell-day. Lower is better. |
| Count MAE | Mean absolute difference between expected and observed reports per mapped cell-day. Lower is better. |
| Calibration | Ten probability bands store mean prediction, observed frequency and sample size. Compare the first two with attention to how many observations support each band. |
| Coverage | Fraction of all reports inside the grid. The unmapped bucket contributes to coverage accounting and is excluded from map errors. |

Compare candidates on identical dates, first across all mapped cell-days and then separately where the weekday mean is at least one (Busy) or below one (Quiet). The same cell can switch groups by weekday. The learned map reduced both headline errors in both replay periods. See the [results table](../README.md#replay-and-model-selection) for the measured differences.

Before changing the displayed model, check calibration and both slices, document the comparison, bump `VERSION` in `station.py` and preserve issued calls. Selection is explicit in `Board` and `MapPanel` in [the frontend](../src/main.tsx). Run [the test suite](../README.md#run-locally), including [time boundaries, corrections and future-row checks](../tests/test_station.py) and [browser checks](../tests/browser.py).

## Citywide intervals and drift

[The monitor](../src/monitor.mjs) sums all count predictions, including unmapped reports. For each version separately, take the last 90 eligible absolute citywide errors, with a minimum of 30. Replay admits targets through D−2. Live uses the last settlement revision timestamped strictly before issuance for each earlier call. No historical simulation fills live gaps. Ranges are reconstructed from the archive at build time or the live response at display time under the current settings. They are derived diagnostics, not separately archived forecasts.

For n errors, the rolling conformal radius is the error at ascending rank ceil(0.8 × (n + 1)), starting at rank one, with a half-report minimum. Keep nonnegative integers within that radius of the unrounded forecast. Serial dependence and changing demand mean actual coverage may differ from 80%.

| Historical simulation | Covered / eligible | Coverage | Mean upper minus lower |
|---|---:|---:|---:|
| 2025 | 264 / 334 | 79.0% | 97.8 reports |
| Jan 1 – Dec 18, 2026 | 284 / 352 | 80.7% | 89.9 reports |

The track record uses the latest version in the chosen feed, independent of the selected date. Windows of 7, 30 and 90 settled calls skip pending or missing dates. Change subtracts the preceding equal window’s citywide MAE when available. Bias averages forecast minus actual. Brier averages mapped cell errors. Coverage excludes warm-up calls. Corrections update these descriptive metrics without changing earlier issue-time inputs. No alert threshold or automatic model change applies.

## Homepage scorecard

[The homepage scorecard](../src/totals.mjs) sums each day's count predictions and reports, including unmapped ones. Daily misses compare the rounded forecast with the count. The long-run averages use unrounded forecasts. The comparison guess is the usual weekday total from the same call.

| Historical simulation | Days | Mean reports | Mean miss | Usual-weekday miss |
|---|---:|---:|---:|---:|
| 2025 | 365 | 201.9 | 33.4 | 36.1 |
| Jan 1 – Dec 18, 2026 | 352 | 222.6 | 29.4 | 40.2 |

We used 2025 for validation and explored 2026 during development, so neither row is a prospective result. Live view shows these simulations, labeled, until enough live days have results: seven for the chart and 30 for the average. Live averages cover all published versions and use the latest corrections.

## Holiday totals

v1 has no holiday input. From December 23, 2026 through January 15, 2027, the live page sets its citywide totals beside the holidays + weather challenger for Christmas and New Year’s. See the [holiday bet](feature-replay.md#holiday-bet) for the rules and the simulated history. Production forecasts are unchanged. The [switching rule](feature-replay.md#switching-rule) sets when the challenger would replace v1 on the map.

v1’s map also has no input for the time of year. An offline [time-of-year test](feature-replay.md#time-of-year-test) reduced its November and December overshoot in both replay years.

## Count experiments

[Offline replay](../count_replay.py) compares count means only. Each weekly fit repeats v1’s seeded sample of 22,000 cell-days with the same 90-day holdout, features and weekday exposure. The script verifies counts and weekday means against the frozen archive. NB2 uses variance μ + αμ² with a nonnegative moment estimate of α updated during penalized Fisher scoring. Histogram gradient boosting fits the count divided by exposure with exposure weights and Poisson loss, then multiplies the predicted rate by exposure. Settings are in model-spec.json. The baseline uses archived v1 predictions.

The neural network adds four learned values per cell (including the unmapped bucket) to v1’s inputs. Two ReLU layers with 64 and 32 units predict a log adjustment to the weekday mean. Each weekly fit starts from zero adjustment and minimizes Poisson loss with Adam for eight epochs (512 examples per batch, learning rate 0.001, seed 311). This comparison uses one initialization seed.

The hybrid uses the network for mapped cells with a forecast weekday mean below one report. It keeps v1 for busy cells and the unmapped bucket. The split uses the archived weekday forecast for each target date, before observing reports.

| Historical period | Model | Cell MAE | Busy | Quiet | Citywide bias | Citywide MAE |
|---|---|---:|---:|---:|---:|---:|
| 2025 (365 days) | v1 | .47518 | 1.87566 | .21762 | +7.10 | 33.41 |
| | NB2 | .47945 | 1.91509 | .21542 | +10.44 | 34.36 |
| | Boosted trees | .48139 | 1.95006 | .21128 | +13.84 | 36.00 |
| | Neural network | .47227 | 1.90843 | .20815 | +11.51 | 35.37 |
| | Hybrid | .46719 | 1.87566 | .20815 | +6.86 | 33.30 |
| Jan 1 – Dec 18, 2026 (352 days) | v1 | .48794 | 1.85414 | .22545 | −2.04 | 29.42 |
| | NB2 | .49163 | 1.88645 | .22364 | +3.19 | 29.68 |
| | Boosted trees | .49309 | 1.91509 | .21989 | +0.29 | 30.58 |
| | Neural network | .48848 | 1.89982 | .21733 | +2.16 | 30.97 |
| | Hybrid | .48112 | 1.85414 | .21733 | −2.00 | 29.47 |

The hybrid reduced overall cell MAE versus v1 by 1.68% in 2025 and 1.40% in 2026. Busy-cell predictions were identical by design. Citywide MAE fell by 0.10 reports per day in 2025 and rose by 0.05 in 2026 (differences before rounding). The three standalone alternatives increased busy-cell and citywide MAE in both periods.

We chose the split after seeing the network’s quiet-cell results on these dates. A prospective comparison on new dates would test whether the gain persists. Live forecasts still use v1. These experiments leave occurrence probabilities and first-report picks unchanged.

### Prospective hybrid comparison

[Live paired scores](https://mostly-complainty.vercel.app/api/live?hybrid) cover 90 Austin target dates from December 21, 2026 through March 20, 2027. Each evening quiet-neural-v1 reconstructs v1’s issue snapshot and uses the same weekly training anchor. The replay split stays fixed. Daily predictions are frozen privately with a two-minute buffer before local midnight. Missed dates are never filled with retrospective predictions.

The primary measure is mean absolute count error across mapped cell-days. We also compare busy and quiet cells separately and track citywide MAE and signed bias including unmapped reports. Only settled pairs count, using the latest correction once per date. Pending and missed dates are listed separately. The final target normally settles on March 24 after the 72-hour allowance. No score triggers promotion.

Cumulative MAE includes all settled pairs through the selected Austin date. The 7-day rolling chart uses that date and the six preceding Austin calendar days. Partial windows show the number of settled days. Pending and missed dates contribute no observations and never extend the window. The score table always covers the full trial to date. All-cell MAE averages daily errors across the same 314 mapped cells. Quiet-cell MAE divides the sum of absolute errors for quiet cells by the total number of quiet cell-days, since the number of qualifying cells varies. Citywide MAE averages the absolute difference between each day's forecast and actual totals, including unmapped reports.

## Animations

[Behind the Cloud](https://mostly-complainty.vercel.app/behind-the-cloud) animates v1 and the hybrid for December 18, 2026, a simulated date fit on reports through December 14. It shows no live forecasts. [explainer.py](../explainer.py) exports the day and [scenes.ts](../src/scenes.ts) draws it.

Column heights are model output on a square-root scale. Color strength is the forecast divided by the usual weekday count. The sliders sit at v1's seven count weights for that week. The network has 4,077 fitted numbers, including four for each cell and for the unmapped bucket. Its drawing has one light per input and unit, but the blinking and the flight paths are decoration.

On that date the network lowered 207 of the 258 quiet cells and raised 51. It raised 33 of the 54 beside a busy cell and lowered 186 of the other 204.
