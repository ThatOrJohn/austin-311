import { holidayBets } from "./holidays.mjs";

const day = (d: string, offset = 0) => {
  const t = new Date(d + "T12:00:00Z");
  t.setUTCDate(t.getUTCDate() + offset);
  return t.toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  });
};

export function HolidayBet({ feed, open }) {
  const rows = holidayBets(feed.days, Date.now() / 1000);
  if (!rows) return null;
  const decided = rows.filter((r) => r.closer);
  const wins = (side: string) => decided.filter((r) => r.closer === side).length;
  const total = (r, side: "current" | "rival") =>
    r[side] == null ? (
      r.status === "due" ? "—" : "Missed"
    ) : r.closer === side ? (
      <strong>{Math.round(r[side])} <small>Closer</small></strong>
    ) : (
      Math.round(r[side])
    );
  return (
    <section className="holiday-bet" aria-labelledby="holidayBet">
      <div className="label">The holiday bet</div>
      <h2 id="holidayBet">Will Austin take Christmas off?</h2>
      <p>
        Our current map doesn’t know it’s a holiday. Its challenger checks the
        calendar and the weather. Last Christmas, the current model’s simulated
        forecast was 208 reports citywide. Austin filed 46. Rerun on the data
        available then, the challenger would have said 58.
      </p>
      <table>
        <thead>
          <tr>
            <th scope="col">Reports citywide</th>
            <th scope="col">Current map</th>
            <th scope="col">Holidays + weather</th>
            <th scope="col">Actual</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.date}>
              <th scope="row">
                {r.current == null ? r.name : (
                  <button onClick={() => open(r.date)}>{r.name}</button>
                )}
                <small>
                  {r.status === "due"
                    ? `Forecast due ${day(r.date, -1)}, ${(feed.issueHour || 20) - 12} PM hour`
                    : day(r.date)}
                </small>
              </th>
              <td>{total(r, "current")}</td>
              <td>{total(r, "rival")}</td>
              <td>{r.actual ?? (r.status === "pending" ? "Pending" : "—")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {decided.length > 0 && (
          <b>
            Closer so far: current map {wins("current")}, holidays + weather{" "}
            {wins("rival")}.{" "}
          </b>
        )}
        Both forecasts lock before midnight. Results wait at least{" "}
        {feed.allowHours || 72} hours after the day ends, and later corrections
        can change them. We chose the challenger after studying past holidays,
        so these are its first live ones. This tally alone won’t decide which map
        we use. That also depends on ordinary days and accuracy across the city.{" "}
        <a href="#record">See the full comparison</a>.
      </p>
    </section>
  );
}
