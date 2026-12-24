import { useEffect, useMemo, useRef } from "react";
import { Icon } from "./Shell";
import { totals } from "./totals.mjs";

const WEEK = 7;
const part = (d: string, options: Intl.DateTimeFormatOptions) =>
  new Date(d + "T12:00:00").toLocaleDateString("en-US", options);

export const austinDate = (offset = 0) =>
  new Date(Date.now() + offset * 86400000).toLocaleDateString("sv-SE", {
    timeZone: "America/Chicago",
  });
// "Today" and "Tomorrow" in Austin, whatever the visitor's own time zone.
export const nearby = (d: string) =>
  d === austinDate() ? "Today" : d === austinDate(1) ? "Tomorrow" : "";

function JumpToDate({ days, date, go }) {
  const input = useRef<HTMLInputElement>(null);
  // Uncontrolled, so a half-typed year is not reset between keystrokes.
  useEffect(() => {
    if (input.current!.value !== date) input.current!.value = date;
  }, [date]);
  return (
    <label className="jump-date">
      <Icon name="date" />
      <span>Jump to</span>
      <input
        ref={input}
        type="date"
        aria-label="Forecast date"
        defaultValue={date}
        min={days[0].date}
        max={days.at(-1).date}
        onClick={(e) => {
          // On phones the input covers an icon, so any tap should open the calendar.
          if (window.matchMedia("(max-width: 720px)").matches)
            e.currentTarget.showPicker?.();
        }}
        onChange={(e) => {
          const i = days.findIndex((r) => r.date === e.target.value);
          if (i >= 0) go(i);
        }}
      />
    </label>
  );
}

export function Days({ days, n, live, setLive, go }) {
  const last = days.length - 1;
  // Fixed weeks counted back from the latest day, so tiles never move under
  // the pointer when one is picked.
  const end = last - Math.floor((last - n) / WEEK) * WEEK;
  const start = Math.max(0, end - WEEK + 1);
  const week = useMemo(
    () => days.slice(start, end + 1).map((r) => (r.maps ? totals(r) : r)),
    [days, start, end],
  );
  return (
    <section className="dates" aria-label="Forecast type and date">
      <div className="switch">
        {([["Live forecasts", true], ["Past simulations", false]] as const).map(
          ([name, value]) => (
            <button
              key={name}
              aria-pressed={live === value}
              onClick={() => live !== value && setLive(value)}
            >
              {name}
            </button>
          ),
        )}
      </div>
      {last >= 0 && (
        <div className="strip">
          <button className="step" aria-label="Previous day" disabled={n === 0} onClick={() => go(n - 1)}>
            <Icon name="back" />
          </button>
          <div className="tiles">
            {week.map((r, k) => (
              <button
                key={r.date}
                data-date={r.date}
                aria-current={start + k === n ? "date" : undefined}
                onClick={() => go(start + k)}
              >
                <span>
                  {(live && nearby(r.date) === "Today" && "Today") ||
                    part(r.date, { weekday: "short" })}
                </span>{" "}
                <span className="day">
                  <i>{part(r.date, { month: "short" })} </i>
                  {part(r.date, { day: "numeric" })}
                </span>
                <span className="sr-only">, forecast </span>
                <b>{r.expected}</b>
                <small>{r.count == null ? "Pending" : "Filed " + r.count}</small>
              </button>
            ))}
          </div>
          <button className="step" aria-label="Next day" disabled={n === last} onClick={() => go(n + 1)}>
            <Icon name="chevron" />
          </button>
        </div>
      )}
      {last >= WEEK && <JumpToDate days={days} date={days[n].date} go={go} />}
      {last >= 0 && (
        <p className="forecast-context">
          {live
            ? "We publish each forecast before the day starts and score it once the city releases the reports."
            : "What the model would have predicted, beside what Austin reported that day."}
        </p>
      )}
    </section>
  );
}
