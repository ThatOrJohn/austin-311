import { useEffect, useState } from "react";
import Explainer from "./Explainer";

const metrics = [
  ["cellMAE", "All map cells", 5],
  ["quietMAE", "Quiet cells", 5],
  ["busyMAE", "Busy cells", 5],
  ["cityMAE", "Citywide", 2],
  ["cityBias", "Citywide bias", 2],
] as const;

type Scores = Record<(typeof metrics)[number][0], number | null>;
type Report = {
  first: string;
  last: string;
  asOf: number | null;
  settled: number;
  pending?: string[];
  missed?: string[];
  v1?: Scores;
  hybrid?: Scores;
  daily?: {
    date: string;
    cellMAE: number[];
    cityMAE: number[];
    quietCells?: number;
    quietAbsError?: number[];
  }[];
};

const endpoint = "/api/live?hybrid";
const dateLabel = (day: string) =>
  new Date(day).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });

function change(base: number, hybrid: number) {
  if (base == null || hybrid == null || !base) return "—";
  const delta = (100 * (hybrid - base)) / base;
  return (delta > 0 ? "+" : "") + delta.toFixed(2) + "%";
}

const views = {
  cellMAE: ["All cells", "Average absolute error per mapped cell."],
  quietAbsError: [
    "Quiet cells",
    "Average absolute error per cell with a weekday forecast below one report. Each quiet cell counts equally each day.",
  ],
  cityMAE: [
    "Citywide totals",
    "Average absolute error in the daily Austin total, including unmapped reports.",
  ],
} as const;
type View = keyof typeof views;

function MaeTrend({
  daily,
  first,
  days,
}: {
  daily: Report["daily"];
  first: string;
  days: number;
}) {
  const [selected, select] = useState<string | null>(null);
  const [view, setView] = useState<View>("cellMAE");
  const [rolling, setRolling] = useState(false);
  const mode = rolling ? "7-day rolling" : "Cumulative";
  const digits = view === "cityMAE" ? 2 : 5;
  const missing = daily.some(
    (row) => !row[view] || (view === "quietAbsError" && row.quietCells == null),
  );
  const rows = (missing ? [] : [...daily]).sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  const points = rows.flatMap(({ date }, i) => {
    // Date-only strings parse at UTC midnight, so DST cannot shorten a window.
    const end = Date.parse(date);
    const start = rolling ? end - 6 * 86400000 : Date.parse(first);
    const windowRows = rows
      .slice(0, i + 1)
      .filter((row) => Date.parse(row.date) >= start);
    let base = 0,
      candidate = 0,
      weight = 0;
    for (const row of windowRows) {
      const [v1, hybrid] = row[view];
      weight += view === "quietAbsError" ? row.quietCells : 1;
      base += v1;
      candidate += hybrid;
    }
    return weight
      ? [
          {
            date,
            count: windowRows.length,
            x: ((end - Date.parse(first)) / 86400000 / (days - 1)) * 100,
            v1: base / weight,
            hybrid: candidate / weight,
          },
        ]
      : [];
  });
  const empty = missing
    ? "Awaiting updated scores"
    : daily.length
      ? "No quiet cells yet"
      : "Waiting for the first settled day";
  const current = points.find((p) => p.date === selected) ?? points.at(-1);
  const values = points.flatMap((p) => [p.v1, p.hybrid]);
  const low = Math.min(...values),
    high = Math.max(...values);
  const step = current
    ? Math.max(0.001, Math.ceil((high - low) * 300) / 1000)
    : 0;
  const bottom = current
    ? Math.max(0, Math.floor(((high + low) / 2 - 2 * step) * 1000) / 1000)
    : 0;
  const y = (value: number) => 100 - ((value - bottom) / step) * 25;
  const series = ["v1", "hybrid"] as const;
  return (
    <figure className="maeTrend">
      <figcaption>
        <h3>{mode} MAE</h3>
        <div className="maeControls">
          <div className="maeViews" role="group" aria-label="MAE time window">
            <button
              type="button"
              aria-pressed={!rolling}
              onClick={() => setRolling(false)}
            >
              Cumulative
            </button>
            <button
              type="button"
              aria-pressed={rolling}
              onClick={() => setRolling(true)}
            >
              7-day rolling
            </button>
          </div>
          <div className="maeViews" role="group" aria-label="MAE measure">
            {(Object.keys(views) as View[]).map((key) => (
              <button
                type="button"
                key={key}
                aria-pressed={view === key}
                onClick={() => setView(key)}
              >
                {views[key][0]}
              </button>
            ))}
          </div>
        </div>
        <p>
          {views[view][1]}{" "}
          {rolling
            ? "Each point includes settled pairs from that date and the six preceding calendar days."
            : "Each point includes all settled pairs through that date."}{" "}
          Lower is better.
        </p>
      </figcaption>
      {current && (
        <div className="maeReadout">
          <label>
            Through{" "}
            <select
              aria-label="MAE through"
              value={current.date}
              onChange={(e) =>
                select(
                  e.target.value === points.at(-1).date ? null : e.target.value,
                )
              }
            >
              {points.map((p) => (
                <option key={p.date} value={p.date}>
                  {dateLabel(p.date)}
                </option>
              ))}
            </select>
          </label>
          {rolling && <span>{current.count} of 7 days settled</span>}
          <strong className="baseScore">v1 {current.v1.toFixed(digits)}</strong>
          <strong className="hybridScore">
            Hybrid {current.hybrid.toFixed(digits)}
          </strong>
          <span>{change(current.v1, current.hybrid)} vs v1</span>
        </div>
      )}
      <div
        className="maePlot"
        role="img"
        aria-label={
          current
            ? views[view][0] +
              " " +
              mode +
              " MAE by Austin date. Inspect each point with the date selector above."
            : empty
        }
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <div className="maeGrid" key={i} style={{ bottom: i * 25 + "%" }}>
            {current && <span>{(bottom + i * step).toFixed(3)}</span>}
          </div>
        ))}
        {current ? (
          <>
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
              onPointerDown={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const x = ((e.clientX - rect.left) / rect.width) * 100;
                const nearest = points.reduce((a, b) =>
                  Math.abs(a.x - x) < Math.abs(b.x - x) ? a : b,
                );
                select(nearest === points.at(-1) ? null : nearest.date);
              }}
            >
              <line
                x1={current.x}
                x2={current.x}
                y1="0"
                y2="100"
                stroke="var(--muted)"
                vectorEffect="non-scaling-stroke"
              />
              {series.map((key) => (
                <polyline
                  key={key}
                  points={points.map((p) => p.x + "," + y(p[key])).join(" ")}
                  fill="none"
                  stroke={key === "v1" ? "var(--accent)" : "var(--forest)"}
                  strokeWidth="2.5"
                  strokeDasharray={key === "v1" ? "6 4" : undefined}
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
            {series.map((key) => (
              <i
                key={key}
                className={key}
                style={{ left: current.x + "%", top: y(current[key]) + "%" }}
              />
            ))}
          </>
        ) : (
          <span className="maeEmpty">{empty}</span>
        )}
        {[0, Math.floor(days / 2), days - 1].map((i) => (
          <span
            key={i}
            className="maeTick"
            style={{ left: (i / (days - 1)) * 100 + "%" }}
          >
            {new Date(Date.parse(first) + i * 86400000).toLocaleDateString(
              "en-US",
              { timeZone: "UTC", month: "short", day: "numeric" },
            )}
          </span>
        ))}
      </div>
    </figure>
  );
}

function Results({
  report,
  time,
}: {
  report: Report;
  time: (n: number) => string;
}) {
  const {
    first,
    last,
    settled,
    pending = [],
    missed = [],
    daily = [],
    v1,
    hybrid,
    asOf,
  } = report;
  const days =
    Math.round((Date.parse(last) - Date.parse(first)) / 86400000) + 1;
  const done = new Set(daily.map((row) => row.date));
  return (
    <>
      <div className="labrow">
        <strong>
          {settled} of {days} days settled
        </strong>
        <span>
          {dateLabel(first)} – {dateLabel(last)}
        </span>
      </div>
      <div className="trialDays" aria-hidden="true">
        {Array.from({ length: days }, (_, i) => {
          const date = new Date(Date.parse(first) + i * 86400000)
            .toISOString()
            .slice(0, 10);
          const status = done.has(date)
            ? "settled"
            : pending.includes(date)
              ? "pending"
              : missed.includes(date)
                ? "missed"
                : "upcoming";
          return (
            <span
              key={date}
              className={status}
              title={dateLabel(date) + " · " + status}
            />
          );
        })}
      </div>
      <div className="trialKey">
        <span className="settled">{settled} settled</span>
        <span className="pending">{pending.length} pending</span>
        <span className="missed">{missed.length} missed</span>
        <span>{days - settled - pending.length - missed.length} upcoming</span>
      </div>
      <MaeTrend daily={daily} first={first} days={days} />
      {settled && v1 && hybrid ? (
        <>
          <p>
            The table covers all settled pairs. Mean absolute error (MAE)
            measures how many reports each forecast missed by on average. Lower
            is better. Change is relative to v1.
          </p>
          <table aria-label="Live count errors">
            <thead>
              <tr>
                <th>Measure</th>
                <th>v1</th>
                <th>Hybrid</th>
                <th>Change</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map(([key, label, digits]) => (
                <tr key={key}>
                  <th scope="row">{label}</th>
                  <td>{v1[key]?.toFixed(digits) ?? "—"}</td>
                  <td>{hybrid[key]?.toFixed(digits) ?? "—"}</td>
                  <td>
                    {key === "cityBias" ? "—" : change(v1[key], hybrid[key])}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Citywide totals include unmapped reports. Positive bias means
            overprediction, negative bias means underprediction.
          </p>
          <details>
            <summary>Daily cell MAE · latest first</summary>
            <table aria-label="Daily cell MAE">
              <thead>
                <tr>
                  <th>Austin date</th>
                  <th>v1</th>
                  <th>Hybrid</th>
                  <th>Change</th>
                </tr>
              </thead>
              <tbody>
                {daily
                  .slice()
                  .reverse()
                  .map(({ date, cellMAE: [base, candidate] }) => (
                    <tr key={date}>
                      <th scope="row">{date}</th>
                      <td>{base.toFixed(5)}</td>
                      <td>{candidate.toFixed(5)}</td>
                      <td>{change(base, candidate)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </details>
        </>
      ) : (
        <p>
          No settled pairs yet. Scores appear once both forecasts are on file
          and Austin’s counts settle, usually three days after the target day
          ends.
        </p>
      )}
      {pending.length > 0 && (
        <p>Awaiting counts for {pending.map(dateLabel).join(", ")}.</p>
      )}
      {missed.length > 0 && (
        <p>
          Excluded because a pair was missing for{" "}
          {missed.map(dateLabel).join(", ")}.
        </p>
      )}
      <small>
        {asOf ? "Updated " + time(asOf) : "Awaiting the first station update"} ·{" "}
        <a href={endpoint}>Raw scores (JSON)</a>
      </small>
    </>
  );
}

export default function Hybrid({ time, cells, color }) {
  const [report, setReport] = useState<Report>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const res = await fetch(endpoint, { signal: controller.signal });
        if (!res.ok) throw Error();
        const data = await res.json();
        if (
          data.version !== "quiet-neural-v1" ||
          !Number.isInteger(data.settled) ||
          !Number.isFinite(Date.parse(data.last) - Date.parse(data.first)) ||
          (data.settled &&
            (!data.v1 || !data.hybrid || data.daily?.length !== data.settled))
        )
          throw Error();
        setReport(data);
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    refresh();
    const timer = window.setInterval(refresh, 15 * 60 * 1000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [retry]);

  return (
    <section id="hybrid" aria-labelledby="hybridTitle">
      <div className="label">Live experiment · 90 days</div>
      <h2 id="hybridTitle">Hybrid vs v1</h2>
      <p>
        v1 makes the public forecast. The hybrid uses a neural network where the
        weekday average is below one report and keeps v1 everywhere else. Only
        forecasts recorded before midnight count. Each date uses the latest
        corrected counts.
      </p>
      <Explainer story="hybrid" cells={cells} color={color} />
      <div className="trialPanel">
        {failed && (
          <p role="alert">
            Live update unavailable.{" "}
            {report && "Showing the last successful update. "}
            <button onClick={() => setRetry((n) => n + 1)}>Retry</button>
          </p>
        )}
        {report ? (
          <Results report={report} time={time} />
        ) : (
          !failed && <span>Loading paired scores…</span>
        )}
      </div>
    </section>
  );
}
