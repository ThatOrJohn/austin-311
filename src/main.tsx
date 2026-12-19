import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "@fontsource-variable/dm-sans";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/barlow-condensed/800-italic.css";
import "./style.css";

const pct = (v: number) =>
  v > 0 && v < 0.005
    ? "<1%"
    : v < 1 && v > 0.995
      ? ">99%"
      : Math.round(v * 100) + "%";
const bar = (v: number) => v * 100 + "%";
const fmt = (d: string) =>
  new Date(d + "T12:00:00").toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const time = (v: number) =>
  v
    ? new Date(v * 1000).toLocaleString("en-US", {
        timeZone: "America/Chicago",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      })
    : "Unavailable";
const get = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw Error(url);
  return res.json();
};
const rank = (p: number[]) => p.map((_, i) => i).sort((a, b) => p[b] - p[a]);
const colors = [
  "#b7cedc",
  "#58cec6",
  "#10a4ad",
  "#3364c7",
  "#543ca8",
  "#b22d78",
];
const cuts = [0, 0.1, 0.25, 0.5, 0.75, 0.9];
const color = (p: number) => colors[cuts.filter((t) => p >= t).length - 1];
const title = (s: string) => s[0].toUpperCase() + s.slice(1);
function Logo() {
  return (
    <svg width="74" height="58" viewBox="0 0 85 66" aria-hidden>
      <g stroke="#ffd447" strokeWidth="4">
        <circle cx="55" cy="25" r="14" fill="#ffd447" />
        {Array.from({ length: 8 }, (_, i) => (
          <path
            key={i}
            transform={"rotate(" + 45 * i + " 55 25)"}
            d="M55 0v7"
          />
        ))}
      </g>
      <path
        d="M18 51C-2 51 0 28 15 27C18 6 46 7 49 26C70 21 75 51 58 51Z"
        stroke="#102647"
        strokeWidth="4"
        fill="white"
      />
      <path
        d="M33 37H48L37 48H45L23 66L29 53H19Z"
        fill="#ffd447"
        stroke="#102647"
        strokeWidth="2"
      />
    </svg>
  );
}
function MapPanel({ cells, r, selected, pick, layer }) {
  const node = useRef<HTMLDivElement>(null),
    map = useRef<L.Map>(null);
  useEffect(() => {
    const m = L.map(node.current!, {
      scrollWheelZoom: false,
      zoomSnap: 0.25,
      minZoom: 9,
      maxZoom: 15,
    }).setView([30.28, -97.745], 10.75);
    map.current = m;
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    return () => {
      m.remove();
    };
  }, []);
  useEffect(() => {
    const m = map.current!,
      group = L.layerGroup().addTo(m);
    cells.forEach(([, , bound], i) => {
      let p = r.maps[2][i],
        dif = r.maps[3][i] - r.maps[1][i];
      let poly = L.polygon(bound, {
        color: i === selected ? "#071a35" : "#fff",
        weight: i === selected ? 4 : 1,
        fillOpacity: i === selected ? 0.88 : 0.69,
        fillColor: layer
          ? dif > 0.5
            ? "#b22d78"
            : dif > 0.1
              ? "#ffb52e"
              : dif < -0.1
                ? "#26709e"
                : "#cad7df"
          : color(p),
      })
        .bindTooltip(
          pct(p) + " chance · " + r.maps[3][i].toFixed(1) + " expected",
        )
        .on("click", () => pick(i))
        .addTo(group);
      if (i === selected) poly.bringToFront();
    });
    if (!m.getBounds().contains(cells[selected].slice(0, 2)))
      m.panTo(cells[selected].slice(0, 2));
    return () => {
      group.remove();
    };
  }, [r, selected, layer]);
  return <div className="map" ref={node} />;
}
function Score({ score }) {
  const [slice, set] = useState(0);
  if (!score) return <p>Waiting for settled forecasts.</p>;
  const zone = score.maps[slice];
  return (
    <section className="scores">
      <h2>How wrong were we?</h2>
      <p>
        {score.first} – {score.last} · {score.n} calls ·{" "}
        {(score.coverage * 100).toFixed(2)}% mapped
      </p>
      <table>
        <thead>
          <tr>
            <th>Next request</th>
            <th>Top 1</th>
            <th>Top 3</th>
            <th>Log loss ↓</th>
          </tr>
        </thead>
        <tbody>
          {score.next.map(([a, b, c], i) => (
            <tr key={i}>
              <td>{["Most common", "Weekday", "Logistic"][i]}</td>
              <td>{(a * 100).toFixed(1)}%</td>
              <td>{(b * 100).toFixed(1)}%</td>
              <td>{c.toFixed(3)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Logistic vs. most common ·{" "}
        {((score.next[2][0] - score.next[0][0]) * 100).toFixed(1)} points for
        top 1, {((score.next[2][1] - score.next[0][1]) * 100).toFixed(1)} for
        top 3. Log loss difference{" "}
        {(score.next[2][2] - score.next[0][2]).toFixed(3)}.
      </p>
      <div className="switch">
        {score.maps.map((z, i) => (
          <button key={i} aria-pressed={slice === i} onClick={() => set(i)}>
            {z.label}
          </button>
        ))}
      </div>{" "}
      {zone.n.toLocaleString()} cell-days
      <table>
        <thead>
          <tr>
            <th>Daily map</th>
            <th>Brier ↓</th>
            <th>Count MAE ↓</th>
          </tr>
        </thead>
        <tbody>
          {zone.metrics.map(([b, m], i) => (
            <tr key={i}>
              <td>{i ? "Learned" : "Weekday"}</td>
              <td>{b.toFixed(4)}</td>
              <td>{m.toFixed(4)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {zone.metrics.length === 2 && (
        <p>
          Learned minus weekday mean · Brier{" "}
          {(zone.metrics[1][0] - zone.metrics[0][0]).toFixed(4)} · MAE{" "}
          {(zone.metrics[1][1] - zone.metrics[0][1]).toFixed(4)}. Lower is
          better. Busy cells usually see at least one report a day.
        </p>
      )}
      <h3>When we said 30%, how often did it happen?</h3>
      <div className="cal">
        {zone.metrics[1]?.[2].map(([a, b, n], i) => (
          <div key={i} title={n + " cell-days"}>
            <span>{pct(a)}</span>
            <div>
              <i style={{ width: bar(a) }} />
              <b style={{ width: bar(b) }} />
            </div>
            <strong>{pct(b)}</strong>
          </div>
        ))}
      </div>
      <small>
        Forecast in blue · observed in teal · grouped by 10-point bands
      </small>
    </section>
  );
}
function Board({ r, cells, cats, days, idx, live, go }) {
  const [layer, setLayer] = useState(false),
    [guess, guessSet] = useState(""),
    [show, reveal] = useState(live),
    [shared, share] = useState("");
  const [sel, pick] = useState(() =>
    cells.findIndex(
      (c) => c[3] === (params.get("cell") || localStorage.getItem("cell")),
    ),
  );
  const usual = r.maps[1],
    mean = r.maps[3],
    chance = r.maps[2];
  const busy = rank(mean.slice(0, -1))[0],
    i = sel < 0 ? busy : sel;
  const spike = rank(
    mean.slice(0, -1).map((v, j) => (usual[j] < 1 ? v - usual[j] : -Infinity)),
  )[0];
  const [lat, lon, , ,] = cells[i],
    name = cats[r.likely[i][0]] || "Requests";
  const compass =
    Math.abs(lat - 30.267) < 0.025 && Math.abs(lon + 97.743) < 0.026
      ? "downtown"
      : ((lat > 30.29 ? "north" : lat < 30.24 ? "south" : "") +
          (lon < -97.77 ? "west" : lon > -97.72 ? "east" : "") || "central") +
        " Austin";
  const p = r.next[0],
    prev = days
      .slice(0, idx)
      .reverse()
      .find((d) => d.actual != null);
  const [recent, setRecent] = useState("");
  useEffect(() => {
    let valid = true;
    const prior = days
      .slice(0, idx)
      .filter((d) => d.actual != null)
      .slice(-7);
    Promise.all(
      prior.map((d) => (live ? d : get("/replay/" + d.date + ".json"))),
    )
      .then((rows) => {
        if (valid)
          setRecent(
            rows.length
              ? (
                  rows.reduce(
                    (a, d) => a + Math.abs(d.maps[3][i] - d.counts[i]),
                    0,
                  ) / rows.length
                ).toFixed(2) +
                  " reports off on average over " +
                  rows.length +
                  " days"
              : "No recent scores",
          );
      })
      .catch(() => setRecent("Recent scores unavailable"));
    return () => {
      valid = false;
    };
  }, [i, r]);
  function choose(j) {
    localStorage.setItem("cell", cells[j][3]);
    pick(j);
  }
  async function send() {
    const url = location.href + "&cell=" + cells[i][3],
      text =
        "Mostly Complainty • " +
        fmt(r.date) +
        " • " +
        (live ? "Recorded call" : "Historical replay") +
        " • " +
        Math.round(mean.reduce((a, b) => a + b)) +
        " Austin 311 reports forecast.";
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 600;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#102647";
    ctx.fillRect(0, 0, 1080, 600);
    ctx.fillStyle = "#ffda50";
    ctx.fillRect(0, 530, 1080, 70);
    ctx.font = 'italic 800 80px "Barlow Condensed"';
    ctx.fillText("Mostly Complainty", 54, 105);
    ctx.fillStyle = "white";
    ctx.font = "bold 34px sans-serif";
    ctx.fillText(
      (live ? "RECORDED CALL" : "HISTORICAL REPLAY") + "   /   " + fmt(r.date),
      54,
      180,
    );
    ctx.font = "bold 106px sans-serif";
    ctx.fillText(mean.reduce((a, b) => a + b).toFixed(0) + " reports", 54, 325);
    ctx.font = "32px sans-serif";
    ctx.fillText(
      "Expected citywide • Austin Transportation & Public Works",
      54,
      390,
    );
    ctx.fillText(
      pct(chance[i]) +
        " chance of a report in the selected " +
        compass +
        " cell",
      54,
      466,
    );
    ctx.fillStyle = "#102647";
    ctx.font = "bold 26px sans-serif";
    ctx.fillText(url, 54, 575, 970);
    const blob = await new Promise<Blob>((done) => canvas.toBlob(done));
    const files = [new File([blob], r.date + ".png", { type: "image/png" })];
    if (navigator.canShare?.({ files })) {
      try {
        await navigator.share({ title: document.title, text, url, files });
      } catch {}
    } else {
      const a = document.createElement("a");
      a.href = canvas.toDataURL();
      a.download = r.date + ".png";
      a.click();
      try {
        await navigator.clipboard.writeText(text + " " + url);
        share("Link copied!");
      } catch {
        share(url);
      }
    }
  }
  return (
    <>
      <div className="headline">
        <div>
          <div className="label">Transportation & public works</div>
          <h1>The Austin Complaint Forecast</h1>
        </div>
        <button onClick={send}>{shared || "↗  Share forecast"}</button>
      </div>
      <article className="weather">
        <div className="chart">
          <div className="maptools">
            <div className="switch">
              <button aria-pressed={!layer} onClick={() => setLayer(false)}>
                Chance of a report
              </button>
              <button aria-pressed={layer} onClick={() => setLayer(true)}>
                Above usual?
              </button>
            </div>
          </div>
          <MapPanel {...{ cells, r, selected: i, pick: choose, layer }} />
          <div className="legend">
            {(layer
              ? ["Below", "Usual", "+0.1", "+0.5"]
              : ["0–9%", "10–24", "25–49", "50–74", "75–89", "90–100%"]
            ).map((v, j) => (
              <span key={v}>
                <i
                  style={{
                    background: layer
                      ? ["#26709e", "#cad7df", "#ffb52e", "#b22d78"][j]
                      : colors[j],
                  }}
                />
                {v}
              </span>
            ))}
          </div>
        </div>
        <aside>
          <div className="label">Selected area / {title(compass)}</div>
          <div className="big">{pct(chance[i])}</div>
          <strong>chance of at least one report</strong>
          <h2>
            {name} {name === "Parking enforcement" ? "leads" : "in the mix"}{" "}
            {compass === "downtown" ? "downtown" : "in " + compass}.
          </h2>
          <div className="twins">
            <div>
              <b>{mean[i].toFixed(1)}</b>Expected
            </div>
            <div>
              <b>{usual[i].toFixed(1)}</b>Usual {fmt(r.date).slice(0, 3)}
            </div>
            {r.counts && (
              <div>
                <b>{r.counts[i]}</b>Actual
              </div>
            )}
          </div>
          <p>
            Common here ·{" "}
            {r.likely[i].map((j) => cats[j]).join(", ") || "Limited history"}
            <br />
            {recent}
          </p>
          <div className="jump">
            <button onClick={() => choose(busy)}>Busiest area</button>
            <button onClick={() => choose(spike)}>Quiet area ↑</button>
          </div>
        </aside>
        <footer>
          <b>Citywide</b>{" "}
          <strong>{mean.reduce((a, b) => a + b).toFixed(0)}</strong> reports
          expected{" "}
          <span>
            Includes {mean.at(-1).toFixed(1)} outside the grid or missing a
            location
          </span>
        </footer>
      </article>
      <div className="columns">
        <section>
          <div className="label">First report after midnight</div>
          <h2>What’s next?</h2>
          {!show ? (
            <>
              <p>Make your call before you see ours.</p>
              <select
                aria-label="Your guess"
                value={guess}
                onChange={(e) => guessSet(e.target.value)}
              >
                <option value="">Pick a category</option>
                {cats.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <button className="primary" onClick={() => reveal(true)}>
                {guess ? "Lock in & reveal" : "Skip to reveal"}
              </button>
            </>
          ) : (
            <>
              {guess && <p>Your pick · {guess}</p>}
              {rank(p)
                .slice(0, 3)
                .map((j) => (
                  <div className="bet" key={j}>
                    {cats[j]} <b>{pct(p[j])}</b>
                    <i style={{ width: bar(p[j]) }} />
                  </div>
                ))}
              <p>
                <b>
                  {r.actual != null
                    ? "Actual · " + cats[r.actual]
                    : "Pending city data"}
                </b>{" "}
                {r.at && time(r.at)}
              </p>
            </>
          )}
          {prev && (
            <p>
              Last settled · {prev.date}
              <br />
              Called {cats[rank(prev.next[0])[0]]} · Got {cats[prev.actual]}
            </p>
          )}
        </section>
        <section>
          <div className="label">
            {live ? "Recorded forecast" : "Simulated issue"}
          </div>
          <h2>Station log</h2>
          <p>
            Issued {time(r.issued)}
            <br />
            Forecast window {time(r.start)} – {time(r.end)}
            <br />
            History through {time(r.cutoff)} (exclusive)
            <br />
            {live
              ? "Synced " + time(r.sync)
              : "Replay assumes next-day noon availability."}
          </p>
          <a
            href={
              "data:application/json;charset=utf-8," +
              encodeURIComponent(JSON.stringify(r))
            }
            download={r.date + ".json"}
          >
            Download this call ↓
          </a>
        </section>
      </div>
    </>
  );
}
const params = new URLSearchParams(location.search);
function App() {
  const [live, mode] = useState(params.get("view") === "live"),
    [data, load] = useState<any>(),
    [idx, setIdx] = useState(-1),
    [call, setCall] = useState<any>(),
    [err, error] = useState(false);
  useEffect(() => {
    Promise.all([
      get("/replay/index.json"),
      get("/replay/scores.json"),
      get("/api/live").catch(() => ({ days: [], scores: [], error: true })),
    ])
      .then(([a, b, c]) => {
        if (!params.has("view") && c.days.length) mode(true);
        load({ ...a, scores: b, live: c });
      })
      .catch(() => error(true));
  }, []);
  const days = (live ? data?.live.days : data?.days) || [],
    last = days.length - 1,
    n = idx < 0 ? last : idx,
    d = days[n]?.date;
  useEffect(() => {
    if (!d) {
      if (data)
        history.replaceState(null, "", live ? "?view=live" : "?view=replay");
      return;
    }
    let valid = true;
    setCall(null);
    history.replaceState(
      null,
      "",
      "?view=" + (live ? "live" : "replay") + "&date=" + d,
    );
    if (live) setCall(days[n]);
    else
      get("/replay/" + d + ".json")
        .then((v) => {
          if (valid) setCall(v);
        })
        .catch(() => error(true));
    return () => {
      valid = false;
    };
  }, [d, live]);
  useEffect(() => {
    if (data && params.has("date"))
      setIdx(days.findIndex((v) => v.date === params.get("date")));
  }, [data]);
  const feed = data?.live,
    scores = live ? feed?.scores : data?.scores;
  const stale =
    feed?.sync &&
    (Date.now() / 1000 - feed.sync > 86400 ||
      Date.now() / 1000 - feed.water > 129600);
  return (
    <>
      <header>
        <div>
          <Logo />
          <div className="brand">Mostly Complainty</div>
          <div className="station">
            AUSTIN <em>311</em>
            <small>FORECAST DESK</small>
          </div>
        </div>
      </header>
      <main>
        <nav>
          <div className="switch">
            {["Historical replay", "Live calls"].map((s, i) => (
              <button
                key={s}
                aria-pressed={live === !!i}
                onClick={() => {
                  mode(!!i);
                  setIdx(-1);
                }}
              >
                {s}
              </button>
            ))}
          </div>
          <a href="#record">Track record ↓</a>
        </nav>
        {err ? (
          <p>Couldn’t load this forecast. Refresh to retry.</p>
        ) : !data ? (
          <p>Loading the station…</p>
        ) : (
          <>
            <div className="note">
              {live
                ? feed.error
                  ? "Live feed unavailable"
                  : (stale ? "Stale feed · " : "") +
                    "Last sync " +
                    time(feed.sync) +
                    " · Latest report " +
                    time(feed.water) +
                    " · Twice-daily city batches. Results wait at least " +
                    (feed.allowHours || 72) +
                    " hours after the day ends."
                : "REPLAY  /  Approximate historical forecasts. Original publication times are unknown."}
            </div>
            {d ? (
              <>
                <div className="scrub">
                  <button
                    aria-label="Previous day"
                    disabled={n === 0}
                    onClick={() => setIdx(n - 1)}
                  >
                    ‹
                  </button>
                  <strong>{fmt(d)}</strong>
                  <button
                    aria-label="Next day"
                    disabled={n === last}
                    onClick={() => setIdx(n + 1)}
                  >
                    ›
                  </button>
                  <input
                    aria-label="Forecast date"
                    type="range"
                    min="0"
                    max={last}
                    value={n}
                    onChange={(e) => setIdx(+e.target.value)}
                  />
                </div>
                {call && call.date === d && (
                  <Board
                    key={d}
                    {...{
                      r: call,
                      cats: data.cats,
                      cells: data.cells,
                      days,
                      idx: n,
                      live,
                      go: setIdx,
                    }}
                  />
                )}
              </>
            ) : (
              <section>
                <h2>Awaiting the first recorded call</h2>
                <p>
                  We aim for the {(feed.issueHour || 20) - 12} PM Central hour
                  for tomorrow. Explore the historical replay while we wait.
                </p>
              </section>
            )}
            <div id="record" className="columns">
              <Score
                score={scores?.find(
                  (v) => v.period === (live ? "live" : d?.slice(0, 4)),
                )}
              />
              <section>
                <h2>{live ? "Live" : "Replay"} archive</h2>
                <p>Next request · newest first</p>
                <div className="archive">
                  {days
                    .map((row, i) => {
                      let c = rank(row.next[0])[0];
                      return (
                        <button
                          key={row.date}
                          onClick={() => {
                            setIdx(i);
                            window.scrollTo(0, 0);
                          }}
                        >
                          <b>{row.date}</b>{" "}
                          <span>
                            {data.cats[row.actual] || "Awaiting results"}
                          </span>
                          <strong>
                            {row.actual == null
                              ? "Pending"
                              : row.actual === c
                                ? "Hit"
                                : "Miss"}
                          </strong>
                        </button>
                      );
                    })
                    .reverse()}
                </div>
                <p>
                  <a download href={live ? "/api/live" : "/forecasts.json.gz"}>
                    Full archive ↓
                  </a>{" "}
                  ·{" "}
                  <a
                    download="scores.json"
                    href={
                      "data:application/json," +
                      encodeURIComponent(JSON.stringify(scores))
                    }
                  >
                    Scores ↓
                  </a>
                </p>
                {live && feed.missed?.length > 0 && (
                  <p>Missed dates · {feed.missed.join(", ")}</p>
                )}
                <p>
                  Choose a day to download full predictions. Replay scores cover
                  the selected year. 2025 was validation and 2026 had prior
                  exploration. Only live calls are prospective.
                </p>
              </section>
            </div>
            <p className="fine">
              Based on{" "}
              <a href="https://data.austintexas.gov/d/38mr-dwji">
                City of Austin 311 data
              </a>
              . Counts include reports marked duplicate. Reporting patterns
              cannot establish violations, repairs or neighborhood quality.
              Independent project.
            </p>
          </>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
