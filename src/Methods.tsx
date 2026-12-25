import { useEffect, useState } from "react";
import "./methods.css";
import Hybrid from "./Hybrid";
import Explainer from "./Explainer";
import spec from "../model-spec.json";

const repo = "https://github.com/ThatOrJohn/austin-311/blob/master/";
const names = ["All days", "Same weekday", "Multinomial"];
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const percent = (n: number) => (100 * n).toFixed(1) + "%";

function Grid({ cells, r, color }) {
  const [selected, pick] = useState<number | null>(null);
  const i =
    selected ??
    r.maps[2]
      .slice(0, cells.length)
      .indexOf(Math.max(...r.maps[2].slice(0, cells.length)));
  const xy = ([lat, lon]) => [lon * 864, -lat * 1000];
  const points = cells.map((c) => c[2].map(xy));
  const all = points.flat(),
    xs = all.map((p) => p[0]),
    ys = all.map((p) => p[1]);
  const x = Math.min(...xs) - 4,
    y = Math.min(...ys) - 4;
  return (
    <div className="hexlab">
      <svg
        viewBox={[x, y, Math.max(...xs) - x + 4, Math.max(...ys) - y + 4].join(
          " ",
        )}
        aria-label="Austin grid shaded by probability of at least one report"
      >
        {points.map((p, j) => (
          <polygon
            key={j}
            points={p.join(" ")}
            onClick={() => pick(j)}
            fill={color(r.maps[2][j])}
          >
            <title>{`Cell ${j + 1} · ${percent(r.maps[2][j])}`}</title>
          </polygon>
        ))}
        <polygon
          points={points[i].join(" ")}
          fill="none"
          stroke="white"
          strokeWidth="6"
          pointerEvents="none"
        />
        <polygon
          points={points[i].join(" ")}
          fill="none"
          stroke="#172e29"
          strokeWidth="3"
          pointerEvents="none"
        />
      </svg>
      <div>
        <div className="label">Chance of a report</div>
        <div className="keyline">
          0%{" "}
          {[0, 0.1, 0.25, 0.5, 0.75, 0.9].map((n) => (
            <i key={n} style={{ background: color(n) }} />
          ))}{" "}
          100%
        </div>
        <select
          aria-label="Austin grid cell"
          value={selected ?? ""}
          onChange={(e) => pick(e.target.value ? Number(e.target.value) : null)}
        >
          <option value="">
            Highest odds · cell{" "}
            {r.maps[2].indexOf(Math.max(...r.maps[2].slice(0, cells.length))) +
              1}
          </option>
          {cells.map(([lat, lon], j) => (
            <option key={j} value={j}>
              Cell {j + 1} · {lat.toFixed(3)}, {lon.toFixed(3)}
            </option>
          ))}
        </select>
        <table>
          <thead>
            <tr>
              <th>Cell {i + 1}</th>
              <th>Any report</th>
              <th>Count</th>
            </tr>
          </thead>
          <tbody>
            {["Weekday", "Learned"].map((s, j) => (
              <tr key={s}>
                <td>{s}</td>
                <td>{percent(r.maps[j * 2][i])}</td>
                <td>{r.maps[j * 2 + 1][i].toFixed(2)}</td>
              </tr>
            ))}
            {r.counts && (
              <tr>
                <td>Observed</td>
                <td>{r.counts[i] ? "Yes" : "No"}</td>
                <td>{r.counts[i]}</td>
              </tr>
            )}
          </tbody>
        </table>
        <p>
          Choose a hexagon to inspect it. The map predicts{" "}
          {sum(r.maps[3].slice(0, -1)).toFixed(1)} reports across the grid
          {r.counts ? " and recorded " + sum(r.counts.slice(0, -1)) : ""}.
          Unmapped reports stay outside this comparison.
        </p>
      </div>
    </div>
  );
}

function Pipeline({ feed, cats, cells, time }) {
  const [step, select] = useState(0);
  const hour = feed?.issueHour;
  const stages = [
    [
      "Collect",
      "311 feed",
      "M4 5h24v22H4z M4 12h24M4 19h24M9 8h2M9 15h2M9 23h2",
      "Vercel Cron runs a Python job that reads Austin’s public API in batches. It checks recent requests again and rotates through older dates for corrections. Each distinct ID counts once, even when the city flags a duplicate.",
      feed?.sync
        ? "Last sync " +
          time(feed.sync) +
          (feed.run?.new != null ? " · " + feed.run.new + " new records" : "")
        : "Live sync time unavailable",
    ],
    [
      "Group",
      "H3 grid",
      "M16 2l12 7v14l-12 7-12-7V9z M4 9l12 7 12-7M16 16v14",
      "We read creation times in Austin time, group service descriptions into categories and assign locations to hexagons. Reports without a usable grid location still count toward the citywide race. We exclude closure status and response times.",
      cats.length + " categories · " + cells.length + " cells + unmapped",
    ],
    [
      "Fit",
      "Python",
      "M4 4v24h24M8 23l6-9 6 3 8-12M8 16h1M19 10h1M24 20h1",
      "The station rebuilds the weekly fit from eligible history. Daily features use completed days through two days before the target. One model ranks the first report types. Separate models estimate the odds and count in each cell.",
      "Model " +
        spec.version +
        " · " +
        spec.calibrationDays +
        " days reserved for map calibration",
    ],
    [
      "Publish",
      "Vercel Blob",
      "M5 18v10h22V18M16 22V3M8 11l8-8 8 8",
      "The station freezes the call in a private ledger before midnight. The dashboard reads a public snapshot of aggregate forecasts. Opening this page never triggers training.",
      hour == null
        ? "Before midnight in Austin"
        : "Issue window opens at " +
          String(hour).padStart(2, "0") +
          ":00 Austin time",
    ],
    [
      "Score",
      "Outcomes",
      "M4 5h24v22H4z M9 16l5 5 10-11",
      "After the forecast day ends, we allow time for late reports. A successful sync must include a report beyond the window. Corrections add a new outcome while the original forecast stays frozen.",
      feed?.allowHours != null
        ? "Minimum wait · " + feed.allowHours + " hours after day-end"
        : "Waiting period set by the live station",
    ],
  ];
  return (
    <div className="flow311" id="pipeline">
      <div className="label">Live pipeline · Explore each stage</div>
      <div className="flowSteps" role="group" aria-label="Live pipeline">
        {stages.map(([title, source, path], i) => (
          <button
            key={title}
            aria-pressed={step === i}
            aria-controls="stageInfo"
            onClick={() => select(i)}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 32 32"
              width="32"
              height="32"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={path} />
            </svg>
            {title}
            <small>{source}</small>
          </button>
        ))}
      </div>
      <div id="stageInfo" aria-live="polite">
        <div key={step}>
          <strong>{stages[step][4]}</strong>
          <p>{stages[step][3]}</p>
        </div>
      </div>
    </div>
  );
}

function Calibration({ score }) {
  const [model, setModel] = useState(1);
  const bins = score.maps[0].metrics[model][2];
  if (!bins.length) return null;
  const gap =
    sum(bins.map(([p, q, n]) => Math.abs(p - q) * n)) /
    sum(bins.map((b) => b[2]));
  return (
    <div className="chart311">
      <h3>Can you trust a 70% forecast?</h3>
      <p>
        Each row groups similar odds of at least one report in a cell. The
        closer the two markers, the better the odds matched reality.
      </p>
      <div className="labrow">
        <select
          aria-label="Calibration model"
          value={model}
          onChange={(e) => setModel(Number(e.target.value))}
        >
          <option value="1">Learned map</option>
          <option value="0">Weekday baseline</option>
        </select>
        <strong>{(gap * 100).toFixed(2)} points · weighted average gap</strong>
      </div>
      <div className="pairLegend">
        <b>Forecast</b>
        <b>Actual rate</b>
      </div>
      <div key={model} className="calRows">
        {bins.map(([p, q, n], i) => (
          <div className="calRow" key={i}>
            <span>{percent(p)}</span>
            <div className="dotTrack" aria-hidden="true">
              <i style={{ left: percent(p) }} />
              <b style={{ left: percent(q) }} />
            </div>
            <span>{percent(q)}</span>
            <small>{n.toLocaleString("en-US")} cell-days</small>
          </div>
        ))}
      </div>
      <small>
        Scale runs from 0% to 100%. Each ten-point band contributes to the
        average absolute gap in proportion to its number of cell-days.
      </small>
    </div>
  );
}

function ReportMix({ totals, cats, days, rank }) {
  const [all, expand] = useState(false);
  const [order, sort] = useState("reports");
  const first = cats.map(() => 0);
  for (const d of days) first[d.actual]++;
  const counts = [totals, first],
    sizes = [sum(totals), days.length];
  const busiest = rank(totals)[0],
    earliest = rank(first)[0];
  const ceiling =
    Math.ceil(
      10 *
        Math.max(...counts.flatMap((row, j) => row.map((n) => n / sizes[j]))),
    ) / 10;
  return (
    <div className="chart311">
      <h3>Who gets there first?</h3>
      <p>
        <strong>{cats[busiest]}</strong> led overall with{" "}
        {percent(totals[busiest] / sizes[0])} of reports.{" "}
        <strong>{cats[earliest]}</strong> was the most frequent first arrival
        after midnight, leading on {first[earliest]} of {days.length} simulation
        days ({percent(first[earliest] / days.length)}).
      </p>
      <select
        aria-label="Order categories by"
        value={order}
        onChange={(e) => sort(e.target.value)}
      >
        <option value="reports">Most reports</option>
        <option value="first">Most first arrivals</option>
      </select>
      <div className="pairLegend">
        <b>All reports</b>
        <b>First after midnight</b>
      </div>
      <div className="mixScale">
        0% <span>{Math.round(ceiling * 100)}%</span>
      </div>
      {rank(order === "reports" ? totals : first)
        .slice(0, all ? cats.length : 5)
        .map((i) => (
          <div className="mixPair" key={i}>
            <strong>{cats[i]}</strong>
            {counts.map((row, j) => (
              <div key={j}>
                <div>
                  <i style={{ width: percent(row[i] / sizes[j] / ceiling) }} />
                </div>
                <span>{percent(row[i] / sizes[j])}</span>
                <small>
                  {row[i].toLocaleString("en-US")} {j ? "first" : "total"}
                </small>
              </div>
            ))}
          </div>
        ))}
      <button aria-expanded={all} onClick={() => expand(!all)}>
        {all ? "Show top five" : "Show all " + cats.length + " categories"}
      </button>
    </div>
  );
}

function Results({ scores }) {
  const [period, set] = useState(scores.at(-1).period);
  const s = scores.find((x) => x.period === period);
  return (
    <section id="results">
      <div className="label">03 / The competition</div>
      <h2>Can we beat a simple guess?</h2>
      <select
        aria-label="Scoring period"
        value={period}
        onChange={(e) => set(e.target.value)}
      >
        {scores.map((x) => (
          <option key={x.period} value={x.period}>
            {x.period === "live" ? "Live calls" : x.period + " simulation"} ·{" "}
            {x.n} {x.n === 1 ? "day" : "days"}
          </option>
        ))}
      </select>
      <p>
        {s.first} through {s.last} · {percent(s.coverage)} of reports mapped.{" "}
        {period === "live"
          ? "Only settled calls issued ahead of time count here."
          : "These are retrospective scores. We used 2025 for validation and explored 2026 during development. Only published live calls test future performance."}
      </p>
      <table>
        <thead>
          <tr>
            <th>First report</th>
            <th>Top 1 ↑</th>
            <th>Top 3 ↑</th>
            <th>Log loss ↓</th>
          </tr>
        </thead>
        <tbody>
          {s.next.map(([a, b, c], i) => (
            <tr key={i}>
              <td>{names[i]}</td>
              <td>{percent(a)}</td>
              <td>{percent(b)}</td>
              <td>{c.toFixed(3)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Top 3 asks whether the winner made the shortlist. Log loss penalizes
        confident misses by taking the negative natural log of the probability
        assigned to the winner, then averaging across days.
      </p>
      <table>
        <thead>
          <tr>
            <th>Map</th>
            <th>Brier ↓</th>
            <th>Count MAE ↓</th>
          </tr>
        </thead>
        <tbody>
          {s.maps[0].metrics.map(([b, m], i) => (
            <tr key={i}>
              <td>{i ? "Learned" : "Weekday"}</td>
              <td>{b.toFixed(5)}</td>
              <td>{m.toFixed(5)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        For every mapped cell and day, including quiet ones, Brier averages
        squared distance from the outcome (1 or 0). Mean absolute error averages
        the size of count misses. Both favor smaller values.
      </p>
      <Calibration key={period} score={s} />
      <strong>Why these two models?</strong>
      <p>
        In both 2025 and 2026 simulations, multinomial regression tied the
        all-days guess for first place accuracy. We kept the simpler guess. The
        learned map reduced both errors in both years, earning its spot on the
        dashboard.
      </p>
    </section>
  );
}

export default function Methods({ get, time, rank, color, Comparison }) {
  const [data, load] = useState<any>(),
    [record, show] = useState<any>(),
    [error, fail] = useState(false);
  const [key, choose] = useState("");
  useEffect(() => {
    Promise.all([
      get("/replay/dashboard.json"),
      get("/replay/methods.json"),
      get("/api/live").catch(() => null),
    ])
      .then(([a, m, f]) => {
        const live = f?.days ?? [];
        const options = [
          ...live
            .slice()
            .reverse()
            .map((d) => "live:" + d.date),
          ...a.days
            .slice()
            .reverse()
            .map((d) => "replay:" + d.date),
        ];
        const initial = new URLSearchParams(location.search);
        const wanted = initial.get("view") + ":" + initial.get("date");
        choose(
          options.includes(wanted)
            ? wanted
            : (options.find(
                (k) =>
                  k.startsWith("live:") &&
                  live.some((d) => d.date === k.slice(5) && d.counts),
              ) ?? "replay:" + a.days.at(-1).date),
        );
        load({
          ...a,
          ...m,
          f,
          live,
          options,
          missing: initial.has("date") && !options.includes(wanted),
        });
      })
      .catch(() => fail(true));
  }, []);
  const [view, date] = key.split(":");
  useEffect(() => {
    if (!data) return;
    let active = true;
    show(null);
    history.replaceState(
      null,
      "",
      "?view=" + view + "&date=" + date + location.hash,
    );
    const request =
      view === "live"
        ? Promise.resolve(data.live.find((d) => d.date === date))
        : get("/replay/" + date + ".json");
    request
      .then((d) => {
        if (active) show(d);
      })
      .catch(() => {
        if (active) show(false);
      });
    return () => {
      active = false;
    };
  }, [data, key]);
  const ready = !!record;
  useEffect(() => {
    if (ready && location.hash === "#hybrid")
      document.getElementById("hybrid")?.scrollIntoView();
  }, [ready]);
  if (error)
    return (
      <main id="main" tabIndex={-1}>
        Archive unavailable. <a href="/behind-the-cloud">Try again</a>
      </main>
    );
  if (!data) return <main id="main" tabIndex={-1}>Reading the forecast archive…</main>;
  return (
    <FieldNotes
      {...{ data, record, view, date, choose, time, rank, color, Comparison }}
    />
  );
}

export function FieldNotes({
  data,
  record,
  view,
  date,
  choose,
  time,
  rank,
  color,
  Comparison,
}) {
  const key = view + ":" + date;
  const { days, cats, cells, f, totals, unmapped, live } = data;
  const r = record,
    rows =
      view === "live"
        ? live
        : days.filter((d) => d.date.startsWith(date.slice(0, 4)));
  const prior = rows.filter((d) => d.date < date && d.actual != null);
  const hits = prior.filter(
    (d) => (d.top ?? rank(d.next[0])[0]) === d.actual,
  ).length;
  const total = sum(totals);
  return (
    <main className="methods" id="main" tabIndex={-1}>
      <div className="labintro">
        <div>
          <div className="label">Mostly Complainty / Field notes</div>
          <h1>Behind the Cloud</h1>
          <p>
            What will Austin report first after midnight? Which areas will keep
            311 busy? Follow a forecast from the city’s inbox to our scorecard.
          </p>
          <div className="lablinks">
            <a href="#autopsy">Inspect a forecast ↓</a>
            <a href="#models">Model math</a>
            <a href="#results">Results</a>
            <a href="#hybrid">Hybrid vs v1</a>
            <a href="#station">Source data</a>
          </div>
        </div>
        <img src="/cloud.svg" alt="" width="180" />
      </div>
      <Pipeline feed={f} {...{ cats, cells, time }} />
      <section id="autopsy">
        <div className="label">01 / Prediction autopsy</div>
        <div className="labrow">
          <h2>What did we know?</h2>
          <select
            aria-label="Forecast to inspect"
            value={key}
            onChange={(e) => choose(e.target.value)}
          >
            {data.options.map((k) => (
              <option key={k} value={k}>
                {k.startsWith("live:") ? "Live" : "Simulation"} ·{" "}
                {k.split(":")[1]}
              </option>
            ))}
          </select>
        </div>
        {data.missing && (
          <p>Requested forecast unavailable. Showing another date.</p>
        )}
        {r === false ? (
          <p>
            Couldn’t load this date. Choose another forecast or{" "}
            <a href="">retry</a>.
          </p>
        ) : !r ? (
          <p>Reading forecast…</p>
        ) : (
          <>
            <div className="timeline">
              {[
                ["Trained through", r.trained],
                ["Inputs before", time(r.cutoff)],
                [
                  view === "live" ? "Published" : "Simulated issue",
                  time(r.issued),
                ],
                ["First report", r.at ? time(r.at) : "Awaiting results"],
              ].map(([a, b]) => (
                <div key={a}>
                  {a}
                  <strong>{b}</strong>
                </div>
              ))}
            </div>
            <p>
              All times in Austin · Model {r.version}. We leave out the partial
              day before the forecast.{" "}
              {view === "live"
                ? "The station froze these predictions before midnight."
                : "The city archive lacks original publication times. We assume each day’s reports arrived by noon the next day."}
            </p>
            <h3>First report after midnight</h3>
            <div key={key} className="guesses">
              {r.next.map((p, j) => {
                const top = rank(p)[0];
                return (
                  <div key={j}>
                    <span>{names[j]}</span>
                    <strong>{cats[top]}</strong>
                    <div>
                      <i style={{ width: percent(p[top]) }} />
                    </div>
                    <b>{percent(p[top])}</b>
                  </div>
                );
              })}
            </div>
            <div aria-live="polite">
              {r.actual != null ? (
                <p>
                  <strong>First in · {cats[r.actual]}.</strong>{" "}
                  {r.next.filter((p) => rank(p)[0] === r.actual).length} of 3
                  models picked it. The dashboard gave it{" "}
                  {percent(r.next[0][r.actual])} odds. Across{" "}
                  {view === "live"
                    ? "settled live calls"
                    : date.slice(0, 4) + " simulations"}{" "}
                  through this date, the all-days guess went from {hits}/
                  {prior.length} to{" "}
                  {hits + Number(rank(r.next[0])[0] === r.actual)}/
                  {prior.length + 1} correct.
                </p>
              ) : (
                <p>Outcome pending. This call hasn’t entered the scores yet.</p>
              )}
            </div>
            <details>
              <summary>
                Compare all {cats.length} category probabilities
              </summary>
              <table>
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>All days</th>
                    <th>Weekday</th>
                    <th>Learned</th>
                  </tr>
                </thead>
                <tbody>
                  {rank(r.next[0]).map((i) => (
                    <tr key={i}>
                      <td>{cats[i]}</td>
                      {r.next.map((p, j) => (
                        <td key={j}>{percent(p[i])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
            <h3>Where will reports come from?</h3>
            <Grid {...{ r, cells, color }} />
            <div className="lablinks">
              <a href={"/?view=" + view + "&date=" + date}>
                Open this forecast →
              </a>
              <a
                download={date + ".json"}
                href={
                  "data:application/json;charset=utf-8," +
                  encodeURIComponent(JSON.stringify(r))
                }
              >
                Download call JSON ↓
              </a>
            </div>
          </>
        )}
      </section>
      <section id="models">
        <div className="label">
          02 / Model math · Current specification {spec.version}
        </div>
        <h2>One clock, two different bets</h2>
        <h3>The first report after midnight</h3>
        <p>
          Each day gets one vote for the first category reported at or after
          midnight. Ties go to the lowest string ID. If nobody calls all day,
          the search continues into tomorrow. A day with hundreds of reports
          still gets just one vote.
        </p>
        <code>P(type) = (wins + 1) / (days + {cats.length})</code>
        <p>
          Adding one vote per category keeps rare outcomes in play. The weekday
          model counts only matching weekdays. The multinomial model uses
          weekday, annual seasonality, time since the last report and recent
          volumes by category. Softmax turns its scores into probabilities that
          sum to one.
        </p>
        <h3>Hex and the city</h3>
        <p>
          The map freezes {cells.length} H3 resolution {r?.config?.[2] ?? "–"}{" "}
          cells seen through 2024. Hexagons group nearby requests and give us a
          consistent neighborhood for measuring spillover. A smaller grid unit
          would leave more empty histories. We keep zeros because quiet days
          teach the model how often nothing happens.
        </p>
        <Explainer story="v1" cells={cells} color={color} />
        <p>
          For each cell we estimate two weekday baselines, counting days with
          activity for one and individual reports for the other.{" "}
          {spec.priorDays} days of shared evidence pull sparse estimates toward
          the city average.
        </p>
        <code>
          baseline = (local total + {spec.priorDays} × prior) / (matching days +{" "}
          {spec.priorDays})
        </code>
        <p>
          Logistic regression adjusts the odds of any activity. Poisson
          regression adjusts the expected count. Both use local 1, 7 and 28-day
          averages, a seven-day average for neighboring cells and the recent
          trend. The weekly fit reserves its last {spec.calibrationDays}{" "}
          eligible days to recalibrate probabilities.
        </p>
        <details>
          <summary>Inside the fit · coefficients and sampling</summary>
          <p>
            We fit the classifier with {spec.classifierSteps} full-batch
            gradient steps, learning rate {spec.learningRate} and L2 penalty{" "}
            {spec.l2}. Map fitting samples{" "}
            {spec.sampleSize.toLocaleString("en-US")} cell-days with
            replacement. Baselines enter as offsets so a zero adjustment
            preserves the original estimate.
          </p>
          <code>mean = weekday mean × exp(x · β)</code>
          <code>z = logit(weekday probability) + x · γ</code>
          <code>probability = sigmoid(a + (1 + b) × z)</code>
          <p>
            Weekly anchors fall on Wednesdays in simulation and Fridays for live
            calls. Daily features refresh between fits. Only winners observed
            before the training cutoff can become classifier labels.
          </p>
          <a href={repo + "station.py"}>Read the implementation →</a>
        </details>
      </section>
      <Results scores={[...data.scores, ...(f?.scores ?? [])]} />
      {!f?.scores?.length && (
        <p>
          {f
            ? "No settled live scores yet."
            : "Live feed unavailable. Showing simulations only."}
        </p>
      )}
      <Hybrid time={time} cells={cells} color={color} />
      {f?.comparison && <Comparison record={f.comparison} />}
      <section>
        <div className="label">04 / Experiment log</div>
        <h2>How much could the total vary?</h2>
        <p>
          The citywide {spec.interval.level * 100}% prediction interval uses the latest
          {" "}{spec.interval.window} eligible absolute misses for this model version.
          It starts with {spec.interval.minimum} results. Replay uses simulated availability
          through two days before the target. Live ranges use only results known before issue.
          Sudden changes can reduce coverage.
        </p>
        <p>
          Forecast drift compares citywide error across adjacent groups of settled calls.
          The latest corrections update the scores. The range for an earlier call stays fixed.
          A neural network reduced average error per cell in the 2025 replay. In the
          January 1–December 18, 2026 replay, v1 narrowly beat it. In both periods,
          v1 beat the network, negative binomial regression and boosted trees on
          busy cells and citywide totals.
        </p>
        <p>
          We then tried the network only where the weekday forecast was below one
          report, keeping v1 elsewhere. Average error per cell fell by 1.68% in 2025
          and 1.40% in the 2026 replay. Citywide error changed by about a tenth of
          a report per day or less. We chose this split after seeing results for
          those dates. Live forecasts still use v1.
          {" "}<a href={repo + "docs/models.md#count-experiments"}>See the offline comparisons</a>.
        </p>
        <h2>Does football move the needle?</h2>
        <p>
          Adding UT home games alone nudged 2026 simulated count error from
          0.48794 to 0.48802. A weather forecast adjustment did better at
          0.48156, but even a constant correction reached 0.48288. Most of that
          apparent gain was available without a weather feed.
        </p>
        <p>
          Holidays and weather now compete alongside the public map. Only
          paired, advance forecasts count toward that comparison. Before
          switching, we check busy and quiet cells separately and look for worse
          calibration.
        </p>
        <p>
          The current map has no idea when Christmas is. Its simulated forecast for
          December 25, 2025 was 208 reports. Austin filed 46. The holiday bet
          on the live forecast page compares both citywide totals for
          Christmas and New Year’s. The tally is a side bet. We wrote the rule for
          changing maps on December 24, before any of the 12 days it covers had
          results. The challenger needs a smaller citywide miss, and it can’t do
          meaningfully worse on ordinary days, on the map or in calibration.
          {" "}<a href={repo + "docs/feature-replay.md#switching-rule"}>Read the rule</a>.
        </p>
        <p>
          The current map also doesn’t know what time of year it is. In simulations
          it guessed about 30 reports a day too high in November and December,
          in both 2025 and 2026. Adding the time of year cut that roughly in
          half. We tested it after spotting the problem on those same dates, so it
          still needs a live trial.
          {" "}<a href={repo + "docs/feature-replay.md#time-of-year-test"}>See the test</a>.
        </p>
        <div className="lablinks">
          <a href={repo + "docs/external.md"}>External data trials →</a>
          <a href={repo + "docs/feature-replay.md"}>Feature experiments →</a>
        </div>
      </section>
      <section id="station">
        <div className="label">05 / Under the hood</div>
        <h2>What’s in the archive?</h2>
        <p>
          Our{" "}
          <a href="https://data.austintexas.gov/d/38mr-dwji">Austin 311 feed</a>{" "}
          covers Transportation and Public Works. A report measures someone
          contacting the city. It can’t establish a violation or whether a
          repair happened.
        </p>
        <p>
          <strong>{total.toLocaleString("en-US")} reports</strong> across{" "}
          {days.length} simulation days, {days[0].date} through{" "}
          {days.at(-1).date}. {unmapped.toLocaleString("en-US")} fell outside
          the grid or lacked usable locations.
        </p>
        <ReportMix {...{ totals, cats, days, rank }} />
        <p>
          Historical simulations start with a fixed city export. The build
          expands the compressed forecast archive into daily files. The{" "}
          <a href="#pipeline">live pipeline</a> reads new batches separately and
          publishes only aggregates without street addresses.
        </p>
        <div className="lablinks">
          <a href={repo + "docs/architecture.md"}>Architecture →</a>
          <a href={repo + "docs/models.md"}>Model walkthrough →</a>
          <a href="/replay/methods.json">Archive totals ↓</a>
        </div>
      </section>
    </main>
  );
}
