import { useEffect, useState } from "react";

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
  daily?: { date: string; cellMAE: number[]; cityMAE: number[] }[];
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
      {settled && v1 && hybrid ? (
        <>
          <p>
            Mean absolute error (MAE) measures how many reports each forecast
            missed by on average. Lower is better. Change is relative to v1.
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

export default function Hybrid({ time }) {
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
