# Mostly Complainty

[Austin 311 Forecast](https://mostly-complainty.vercel.app) · [Live calls](https://mostly-complainty.vercel.app/?view=live) · [Source](https://data.austintexas.gov/d/38mr-dwji)

Two daily bets on incoming Transportation and Public Works reports. Forecasts describe reporting activity. They cannot establish a violation, the state of infrastructure, a neighborhood's temperament or a repair. Map cells are H3 resolution 7. No addresses appear in public outputs.

## Daily game and radar

Open `/?game=rumble` to play Grumble Rumble. Each Austin calendar day seeds five pairs from the historical replay. The goal is to pick the day with more citywide reports. Each card shows the rounded forecast and the most reported category with its observed count as a clue. The cloud always picks the higher forecast. The deck excludes ties in either measure and uses each date at most once per game. The build generates `public/replay/deck.json` from the same aggregate archive as the dashboard.

"Find your neighborhood" lists the 65 planning areas and a few landmarks. A planning area selects the hexagon that holds the most of it, and a landmark selects the closest grid center. "Near me" selects the closest grid center to the visitor, whose location stays in the browser. Counts and probabilities apply to the entire hexagon. The recent chart uses up to seven earlier settled dates in the selected live or replay series. Game answers, streak history and named pins stay in browser storage. A shared forecast identifies a hexagon without sharing its nickname.

## Site layout

`src/site.mjs` and `src/shell.css` hold the navigation, footer, colors and type for every page. `src/Shell.tsx` renders them in the app and `pages.mjs` writes them into the static pages, so change them there once. The build copies the fonts the static pages use to `public/fonts/`. `public/og.png` is the default share image, a committed file that nothing regenerates.

`public/austin.svg` is the skyline. It shows a sunset, and `austin.svg#night` shows the same scene under a full moon for the dark theme.

`src/Days.tsx` shows one week of forecasts at a time, counted back from the latest day. The map draws its hexagons once and recolors them when the day changes. The current forecast stays on screen until the next one loads.

## Homepage scorecard

Below the map, `src/Scorecard.tsx` compares the citywide forecast with what Austin filed on the latest scored day, lists that day's most common categories and charts 14 scored days. Live view charts simulated days, labeled as a practice run, until seven live days have results. The long-run average quotes the latest simulated year until 30 live days have results. See [how the totals are calculated](docs/models.md#homepage-scorecard).

## Neighborhood pages

The build writes static pages to `public/n/` and `public/sitemap.xml` with `pages.mjs`, after `unpack.mjs`. Each City of Austin neighborhood planning area gets a page for the hexagons that hold at least 10% of it. Pages show settled report counts and historical replay accuracy from the public archive, and link to the map for tomorrow's odds. They carry no live forecast. `neighborhoods.json` records each planning area's share of every grid hexagon. To refresh it after the City revises boundaries or grid.json changes, run `.venv/bin/python neighborhoods.py`. The index at `/n/` can be filtered by name and sorted by reports. `public/replay/places.json` lists each area's hexagons for the homepage menu. Planning areas cover the central city and a few outer areas, so most hexagons have no page.

## 311 Wrapped

The same build writes `public/wrapped/` from `wrapped.mjs`: a citywide page at `/wrapped/` and one page for each neighborhood. Every page compares January 1 – December 18 in 2025 and 2026 and leads with the category whose count changed most. Categories with fewer than 100 reports in 2025 show counts without a percentage. Other never leads a card. Neither does Construction & permits, because the City replaced its lane closure request type with work zone activations in late 2025.

The share images in `public/wrapped/cards/` are committed, since the Vercel build has no browser. After changing the figures or the card design, build, start the preview and run `.venv/bin/python wrapped_cards.py http://127.0.0.1:4173`. Then build again. `node --test tests/wrapped.test.mjs` fails if the images no longer match the figures. It does not detect design changes.

## Dashboard performance

The build derives `public/replay/dashboard.json` from the public archive. It combines the map grid, scores, top predictions and outcomes, citywide totals, and seven days of counts and expected values for the default replay chart. The full archive and per-date downloads remain available. The archive initially renders 40 dates and adds up to 100 at a time.

To measure the production build, run the preview below and use Chrome Lighthouse on the root URL. Compare the median of three mobile Performance runs with the same live snapshot and throttling. Map tile latency can vary. If the initial Leaflet center or zoom changes, update the two visible tile preloads in `index.html`.

## Walkthroughs

- [Architecture and data flow](docs/architecture.md) follows a request from the City feed through replay, live publication, settlement and the dashboard.
- [Models and evaluation](docs/models.md) traces a forecast date, explains training and scoring, and includes a runnable example using the public archive.
- [Roadmap](docs/roadmap.md) lists what we plan to build next.

## Run locally

Use Python 3.12, Node 24 and npm. The aggregate archive in public/forecasts.json.gz contains daily calls, an index with grid boundaries and categories, and scores. The build expands it automatically. No export or credentials are needed to preview the replay.

```sh
npm ci
npm run build
npm run preview -- --host 127.0.0.1
```

For analysis, keep the original City CSV in data/ alongside no other CSV. The import requires the December 19, 2026 snapshot. Do not regenerate the frozen grid from newer data. From the repo root on macOS or Linux, run

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt pytest playwright
.venv/bin/python seed.py
mkdir -p public/replay
OPENBLAS_NUM_THREADS=1 .venv/bin/python replay.py
.venv/bin/python -m pytest -q
.venv/bin/python -m playwright install chromium
.venv/bin/python tests/browser.py http://127.0.0.1:4173
.venv/bin/python tests/rumble.py http://127.0.0.1:4173
.venv/bin/python tests/holiday_browser.py http://127.0.0.1:4173
.venv/bin/python tests/wrapped_browser.py http://127.0.0.1:4173
.venv/bin/python tests/scorecard_browser.py http://127.0.0.1:4173
.venv/bin/python tests/site_browser.py http://127.0.0.1:4173
```

Run the last six lines while the preview is running. Rebuild the preview after regenerating the replay. For development use `npm run dev`. Local debug commands use state/ledger.json, exclusive locking, immutable dated JSON files and state/public.json. Local runs never update the deployed record. Leave STATE_DIR unset for Vite to read the local public snapshot.

```sh
.venv/bin/python pipeline.py run
.venv/bin/python pipeline.py sync
.venv/bin/python pipeline.py forecast
.venv/bin/python pipeline.py settle
.venv/bin/python pipeline.py evaluate
.venv/bin/python pipeline.py retrain
```

Run combines sync, settlement, due forecasts and export. Forecast checks freshness and the local clock. Retrain fits and checks the current week's model in memory. Each scheduled prediction fits that week's specification with fresh inputs. No model pickle is needed. The seed has no known publication times.

## Hosting and recovery

The Vercel Hobby project mostly-complainty has a private Vercel Blob store and production CRON_SECRET. Vercel invokes /api/live with a slot query and bearer authorization. GET /api/live with no query returns only public aggregates. There are no GitHub Actions. The repository connection is for builds. The initial production deployment came from the local workspace. Keep public/forecasts.json.gz in Git. Keep data/, .env*, state/ and api/_seed.gz private. The seed is a minimal gzip projection of the CSV. The first authenticated run after a direct CLI deployment stores it as seed/20261219.gz for later Git builds.

[Hobby scheduling](https://vercel.com/docs/cron-jobs/usage-and-pricing) permits one run per job per day within the scheduled UTC hour. Four entries in vercel.json wake the station at 10 UTC for morning coverage and 01, 02 and 03 UTC for summer, winter and retry windows. Only the first eligible run at or after 8 PM America/Chicago issues for the following midnight. An early invocation can sync without issuing. Allow two minutes before midnight for publication. To change the evening hour and corresponding UTC schedules together, run `.venv/bin/python schedule.py 19` for 7 PM, then redeploy. The default is 20. ALLOW_HOURS controls the settlement delay on new calls. Watch function, Blob and bandwidth usage against the free allowances.

Every deployment stores its own copy of both Python functions, which counts toward Vercel's Function Storage. The Python builder bundles the whole checkout by default, including the built site and a second copy of the dependencies, so `excludeFiles` in vercel.json leaves those out. Add any new large directory that the functions do not read.

```sh
npx vercel link --project mostly-complainty
npx vercel deploy --prod
npx vercel crons list
npx vercel logs --environment production --since 1h
npx vercel crons run '/api/live?slot=retry'
curl -fsS https://mostly-complainty.vercel.app/api/live
```

Inspect production logs on failure. The private locks/ prefix reserves one attempt per UTC hour. Retry in the next hour. The public endpoint can lag writes by several minutes. Inspect sync and water (newest creation) before trusting results. If a target was missed, the next run records the gap and waits for the next eligible future window. Never fabricate an earlier issue time.

Blob ledger.gz holds sync checkpoints, run summaries, row changes, calls and settlement versions. calls/YYYY-MM-DD.gz preserves original payloads separately and truth/ holds successive outcomes. public.gz is replaceable. Back up the private ledger before manual repair. If export fails, rerun after the lock interval. If the ledger is lost, restore a known-good backup and merge any later dated calls and truth versions from private storage before re-enabling cron. Do not reissue lost calls. To bootstrap a new project, create a private Blob store, connect BLOB_READ_WRITE_TOKEN and set a random CRON_SECRET in production, run seed.py and temporarily remove api/_seed.gz from .vercelignore for the first CLI deployment and authenticated run.

## Data dictionary

- Service Request Number is a string key. Every distinct ID counts once including duplicate-flagged reports. Created Date is Austin wall time stored as Unix UTC seconds. For the repeated fall hour choose the later fold. Reject nonexistent wall times. API row 22-00105470 matched March 29, 2022 at 3:48:47 PM in both sources.
- Service Request Description retains its raw label. crosswalk.json is the v1 mapping for ATD, TPW, SBO, ZZ and other labels. Unseen labels enter Other and are logged in unknown. No outcome, closure, response, status, age or duplicate indicator enters a feature.
- Location is POINT (longitude latitude) or GeoJSON coordinates. Apply an Austin bounding box, then the 314 cells observed through 2024. Missing, outlying and unseen cells enter a separate unmapped bucket. Of 383,528 distinct seed rows, 382,164 have locations, 381,162 enter the grid and 25,467 are marked duplicate. The partial December 19 day is excluded from scoring. Of 314 cells, 159 had fewer than 30 training reports.
- The source describes batches around 2:36 AM and 1:36 PM Central. Socrata :updated_at is a revision marker, not the original availability time. Fetch a seven-day overlap by creation date and rotate through older two-week slices, ordered by creation and ID. Check page counts and max update before and after. A failure leaves checkpoints unchanged. Capture changed ID, creation, raw label, cell, first observation and source revision timestamp. No addresses or raw coordinate history are retained. Pure source deletions are not inferred. Observed lag includes polling delay. Revisit 72 hours after collecting enough arrivals.
- In daily JSON, next contains full distributions for global frequencies, weekday frequencies and multinomial logistic regression, ordered by index.cats. The first report at or after midnight wins, ties by ID. No eventual location is given. maps contains weekday occurrence, weekday mean, calibrated occurrence and Poisson mean ordered by index.cells with unmapped last. counts uses that order. likely gives prior-year common categories for context. config holds Central issue hour, allowance hours and H3 resolution. issued, start, end, cutoff, sync and at use UTC seconds. The target is half-open. Settlement requires a creation at or beyond the end and a successful sync after the allowance. Late revisions append new truth while retaining prior versions.

## Replay and model selection

For day D, simulate next-day noon publication and use complete local days through D−2. Refresh features daily. Fit weekly with expanding history, initially October 2021 through 2024. Validate over 365 days in 2025, then compare on 352 complete 2026 days. Original availability and correction timing are unknown. Prior exploration touched 2026. Only future published calls are prospective.

The category model uses calendar, lagged mix, volumes and recency. The only target hour is midnight. The map uses weekday estimates shrunk toward the city, 1/7/28-day activity, deviations and neighbors. Fit penalized Poisson and logistic adjustments to baseline offsets, calibrating occurrence on the latest 90 training days. Include zero cell-days. Busy means a usual weekday mean of at least one.

| Year | Most common top 1 / top 3 | Logistic top 1 / top 3 | Weekday → learned Brier | Weekday → learned count MAE |
|---|---|---|---|---|
| 2025 | 27.4% / 49.0% | 27.4% / 48.2% | .07875 → .07744 | .4782 → .4752 |
| 2026 | 26.7% / 49.4% | 26.7% / 50.9% | .08084 → .07869 | .4940 → .4879 |

Display the global baseline for next request because top-one tied. Display the learned map because both errors fell in both windows. Weighted absolute calibration error in ten bands fell from .022 to .007 in 2026. For a promotion, document gains on the same dates, check busy and quiet slices and require no material calibration regression. Change VERSION and preserve old calls. There is no automatic promotion.

## Traffic collection and feature experiments

[Feature replay results](docs/feature-replay.md) compare holiday, overnight and weather inputs against v1. Traffic collection runs independently of model issuance. Four authenticated Vercel jobs call /api/traffic?traffic=preissue, overnight, morning and afternoon during the 00, 06, 12 and 18 UTC hours respectively. The 00 UTC collection precedes the default 8 PM Central issue.

Private Blob paths traffic/signals/YYYY-MM/ and traffic/incidents/YYYY-MM/ hold gzip JSON snapshots named by receipt time in Unix nanoseconds. Each records a query, field order and rows with resolution 7 H3 cells. Use only snapshots received before issue. [Signal status](https://data.austintexas.gov/d/5zpr-dehc) shows reported states, including communication problems. Codes 2 and 7 indicate unscheduled flash. Missing signals have unknown state. [Traffic incidents](https://data.austintexas.gov/d/dx9v-zd7x) cover a rolling 24 hours by publication time. Deduplicate by report ID across snapshots. Use the latest version available at issue.

A failure on either feed logs an error, records a separate private traffic/failures/ entry when storage is available, and retains successful writes. Check both Stored messages in Vercel logs after a manual trigger with `vercel crons run '/api/traffic?traffic=preissue'`. The trigger acknowledgement alone does not confirm persistence.

[External data backtest](docs/external.md) compares weather, road traffic and UT home games against the published replay.

## Behind the Cloud

Open /behind-the-cloud or follow the link from a dated forecast. The page loads separately from the dashboard. The build checks the forecast array dimensions and reconciles category totals with all daily counts before writing public/replay/methods.json. Live calls, ingestion times and paired comparisons come from /api/live on page load. The current fit settings come from model-spec.json, shared by station.py and the page. Issued calls retain their own version and timestamps.

Two short animations show how v1 and the hybrid make the map. `src/scenes.ts` draws them and `src/Explainer.tsx` plays them. Both use one simulated day in `src/explainer.json`, the last date in the archive. After regenerating the archive, run `.venv/bin/python explainer.py` to refresh it. The script refits that week and stops if v1 no longer matches the archive. See [what the animations show](docs/models.md#animations).

After npm run build, run `node tests/methods.mjs` for rendering checks and `.venv/bin/python tests/methods_browser.py http://127.0.0.1:4173` against the preview for desktop and mobile checks.

## Forecast diagnostics and offline count comparisons

The dashboard shows citywide 80% prediction intervals and rolling drift metrics. See [interval coverage](docs/models.md#citywide-intervals-and-drift) and [historical model comparisons](docs/models.md#count-experiments). Run the monitor tests with the methodology suite. To repeat the offline comparison after seed.py, install the analysis-only dependency in the local environment.

```sh
node --test tests/monitor.test.mjs tests/holidays.test.mjs tests/wrapped.test.mjs tests/totals.test.mjs
.venv/bin/python -m pip install scikit-learn==1.10.0
OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 .venv/bin/python count_replay.py
```

The [time-of-year test](docs/feature-replay.md#time-of-year-test) needs seed.py and weather.py first. `switch_rule.py` applies the [switching rule](docs/feature-replay.md#switching-rule) to the live trial and only prints the answer.

```sh
OPENBLAS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 .venv/bin/python season_replay.py
.venv/bin/python switch_rule.py
```

### Hybrid count shadow

[Paired scores](https://mostly-complainty.vercel.app/api/live?hybrid) · [Protocol](docs/models.md#prospective-hybrid-comparison)

The existing station runs refresh this report after v1 publication. Private Blob keys under hybrid/quiet-neural-v1/ hold immutable dated forecasts, a recoverable pairs.gz index and report.gz. The public report shows aggregates and daily errors in v1, hybrid order. Check asOf (Unix seconds), pending and missed for gaps. The fixed 90-day window closes March 20, 2027. Later runs reconcile settlements only. Keep hybrid.py and the neural settings in production for the duration.
