import React, { useState } from "react";
import spec from "../model-spec.json";
import { totals, record, recent, filed } from "./totals.mjs";

// Chart live days once there are enough of them to show a pattern.
const RUN = 7;
const TOP = 5;

const noon = (d: string) => new Date(d + "T12:00:00");
const span = (a: string, b: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).formatRange(noon(a), noon(b));
const reports = (n: number) => n + (n === 1 ? " report" : " reports");
const gap = (r) => Math.abs(r.expected - r.count);
const quip = (r) =>
  gap(r) <= r.count * 0.1
    ? "Practically psychic."
    : gap(r) <= r.count * 0.25
      ? "Close enough for a cloud."
      : "That one went over my head.";

function Chart({ run, fmt, start }) {
  const [active, setActive] = useState(start);
  const hundreds = Math.ceil(
    Math.max(1, ...run.flatMap((r) => [r.expected, r.count])) / 100,
  );
  const top = hundreds * 100;
  const row = run[active];
  function move(event: React.KeyboardEvent<HTMLDivElement>) {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const next = active + by;
    if (!by || !run[next]) return;
    event.preventDefault();
    setActive(next);
    (event.currentTarget.children[next] as HTMLElement).focus();
  }
  return (
    <figure>
      <figcaption>
        <span><i className="filed-key" /> Austin filed</span>
        <span><i className="said-key" /> We predicted</span>
      </figcaption>
      <div className="plot">
        <div className="grid" aria-hidden="true">
          {Array.from({ length: hundreds + 1 }, (_, i) => (
            <span key={i}>{top - i * 100}</span>
          ))}
        </div>
        <div className="days" role="group" aria-label="Reports each day. Use the arrow keys to move between days." onKeyDown={move}>
          {run.map((r, i) => (
            <button
              key={r.date}
              tabIndex={i === active ? 0 : -1}
              aria-pressed={i === active}
              aria-label={`${fmt(r.date)}: we predicted ${r.expected}, Austin filed ${r.count}`}
              onPointerEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onClick={() => setActive(i)}
            >
              <span>
                <i className="filed" style={{ height: (r.count / top) * 100 + "%" }} />
                <i className="said" style={{ bottom: (r.expected / top) * 100 + "%" }} />
              </span>
              {noon(r.date).getDate()}
            </button>
          ))}
        </div>
      </div>
      <p className="readout">
        <strong>{fmt(row.date)}</strong> We predicted <b>{row.expected}</b>. Austin
        filed <b>{row.count}</b>. Off by <b>{gap(row)}</b>.
      </p>
    </figure>
  );
}

export function Scorecard({ call, days, live, replay, cats, fmt, allowHours }) {
  const rows = live ? days.map(totals) : days;
  const { focus, run, scored } = recent(rows, call.date);
  const practice = live && scored < RUN;
  const shown = practice ? recent(replay.days, replay.days.at(-1).date).run : run;

  // Too few live results say little about a typical day, so quote the simulation until then.
  const settled = live ? days.filter((d) => d.counts) : [];
  const year = (live ? replay.days.at(-1) : call).date.slice(0, 4);
  const lived = settled.length >= spec.interval.minimum;
  const tally = lived ? record(settled) : replay.record[year];

  const types = focus
    ? filed(live ? days.find((d) => d.date === focus.date) : call)
    : [];
  const rest = types.slice(TOP);
  return (
    <section className="scorecard" id="scorecard" aria-labelledby="scorecardTitle">
      <div>
        <div className="label">Report card</div>
        <h2 id="scorecardTitle">How close did we get?</h2>
        {focus?.date !== call.date && (
          <p>
            {fmt(call.date)} isn’t scored yet. We wait at least {allowHours || 72}{" "}
            hours after the day ends for the city’s records.
            {focus && " Here’s the latest day with results."}
          </p>
        )}
        {focus && (
          <>
            <p className="when">
              <b>{fmt(focus.date)}</b> · {live ? "Live" : "Simulated"} forecast
            </p>
            <div className="verdict">
              <div><b>{focus.expected}</b> We predicted</div>
              <div><b>{focus.count}</b> Austin filed</div>
              <div><b>{gap(focus)}</b> Off by</div>
            </div>
            <div className="cloud-line">
              <img src="/cloud.svg" width="140" height="104" alt="" />
              <span>“{quip(focus)}”</span>
            </div>
          </>
        )}
        {types.length > 0 && (
          <>
            <h3>What Austin filed that day</h3>
            <ul className="types">
              {types.slice(0, TOP).map(([type, n]) => (
                <li key={type}>
                  <span>{cats[type]}</span>
                  <b>{n}</b>
                  <i style={{ width: (n / types[0][1]) * 100 + "%" }} />
                </li>
              ))}
              {rest.length > 0 && (
                <li className="rest">
                  <span>Everything else</span>
                  <b>{rest.reduce((a, [, n]) => a + n, 0)}</b>
                </li>
              )}
            </ul>
          </>
        )}
      </div>
      <div>
        <h3>
          {practice ? "Practice run" : live ? "Live forecasts" : "Simulated forecasts"},{" "}
          {span(shown[0].date, shown.at(-1).date)}
        </h3>
        <p>
          Each bar is a day of reports. The closer the orange line sits to the top
          of the bar, the better we did.
          {practice &&
            ` These are simulations of what the model would have predicted before each day. Live days take over once ${RUN} have results.`}
        </p>
        <Chart
          key={shown[0].date + shown.length}
          run={shown}
          fmt={fmt}
          start={Math.max(0, practice ? shown.length - 1 : shown.findIndex((r) => r.date === focus?.date))}
        />
        <details>
          <summary>See these numbers in a table</summary>
          <table>
            <caption>Citywide reports, predicted and filed</caption>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">Predicted</th>
                <th scope="col">Filed</th>
                <th scope="col">Off by</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.date}>
                  <th scope="row">{fmt(r.date)}</th>
                  <td>{r.expected}</td>
                  <td>{r.count}</td>
                  <td>{gap(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
        <h3>And over the long haul?</h3>
        <p>
          Across {tally.n} days {lived ? "of live forecasts" : `of ${year} simulations`},
          we missed by <b>{reports(Math.round(tally.miss))}</b> a day on average.
          Austin filed about {Math.round(tally.average)} a day. Guessing the usual
          number for each weekday missed by {Math.round(tally.usual)}.
          {!lived && " We looked at these dates while building the model, so live forecasts are the real test."}
        </p>
        <a href="#record">All the scores, for stats nerds ↓</a>
      </div>
    </section>
  );
}
