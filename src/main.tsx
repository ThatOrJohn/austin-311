import { monitor, drift } from "./monitor.mjs";
import spec from "../model-spec.json";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "@fontsource-variable/dm-sans";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/barlow-condensed/800-italic.css";
import "./style.css";
import { Rumble } from "./Rumble";
import { HolidayBet } from "./HolidayBet";
import { Scorecard } from "./Scorecard";
import { totals, recent } from "./totals.mjs";
import { Header, Footer, Icon, type IconName } from "./Shell";
import { Days, austinDate, nearby } from "./Days";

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
  "#c5d5c5",
  "#73b7a6",
  "#15766f",
  "#e5ac39",
  "#db581f",
  "#97232b",
];
const cuts = [0, 0.1, 0.25, 0.5, 0.75, 0.9];
const color = (p: number) => colors[cuts.filter((t) => p >= t).length - 1];
const title = (s: string) => s[0].toUpperCase() + s.slice(1);
const quips = [
  "I’ve got a sinking feeling about that pothole.",
  "I asked for a sign. It’s facing the wrong way.",
  "I’m just here to report a low-hanging cloud.",
  "My other job is shading parked cars.",
  "I’ve seen smoother roads on the moon.",
  "I’ve been over I-35 for years. So have you.",
  "I saw a turn signal on MoPac. Make a wish.",
  "My rent went up. I’m moving to the stratosphere.",
  "I’m on the list for a table. At a picnic table.",
  "The cones on South Lamar have tenure.",
  "I put the “ugh” in rush hour.",
  "I tried to call 311. All I got was thunder.",
];

function Forecaster({ date }) {
  const [offset, cycle] = useState(0);
  // Until the forecast loads, assume it is for today so the quip doesn't change.
  const day = Math.floor(Date.parse(date || austinDate()) / 86400000);
  return (
    <button className="forecaster" onClick={() => cycle(offset + 1)}
      aria-label="Another wisecrack from the forecast cloud">
      <span aria-live="polite">{quips[(day + offset) % quips.length]}</span>
      <img src="/cloud.svg" width="140" height="104" alt="" />
    </button>
  );
}

function outlook(probability: number) {
  if (probability >= .9) return "I’d keep the line open.";
  if (probability >= .65) return "I hear dialing.";
  if (probability >= .35) return "My crystal ball is foggy.";
  if (probability >= .1) return "A slight chance of ring.";
  return "Even the dial tone is asleep.";
}

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const shift = (dif: number) =>
  dif > 0.5 ? "#97232b" : dif > 0.1 ? "#e8a533" : dif < -0.1 ? "#237b77" : "#d3d1c1";

function MapPanel({ cells, r, selected, pick, layer }) {
  const node = useRef<HTMLDivElement>(null),
    map = useRef<L.Map>(null),
    tip = useRef<HTMLDivElement>(null),
    shapes = useRef<L.Polygon[]>([]),
    clicked = useRef<number | null>(null);
  // The hexagons outlive each forecast, so their handlers read the current one here.
  const now = useRef({ r, layer, pick });
  now.current = { r, layer, pick };
  useEffect(() => {
    const m = L.map(node.current!, {
      scrollWheelZoom: false,
      fadeAnimation: false,
      zoomSnap: 0.25,
      minZoom: 9,
      maxZoom: 15,
    }).setView([30.28, -97.745], 11);
    map.current = m;
    // Leave pinch and two-finger pan to Leaflet's TouchZoom handler.
    const el = m.getContainer();
    const label = L.DomUtil.create("div", "radar-tip", el);
    tip.current = label;
    const hide = () => { label.hidden = true; };
    hide();
    m.on("movestart", hide);
    el.addEventListener("mouseleave", hide);
    const start = () => m.dragging.disable();
    const end = (event: TouchEvent) => {
      if (!event.touches.length) m.dragging.enable();
    };
    el.addEventListener("touchstart", start, true);
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    const observer = new ResizeObserver(() => m.invalidateSize());
    observer.observe(el);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);

    function show(event: L.LeafletMouseEvent, content: string) {
      const rect = m.getContainer().getBoundingClientRect();
      const { x, y } = event.containerPoint;
      label.innerText = content;
      label.hidden = false;
      const width = label.offsetWidth;
      const height = label.offsetHeight;
      const left = x + width + 20 <= rect.width ? x + 12 : x - width - 12;
      const top = Math.max(0, -rect.top) + 8;
      const bottom = Math.min(rect.height, window.innerHeight - rect.top) - 8;
      label.style.left = `min(${Math.max(8, left)}px, 100% - ${width + 8}px)`;
      const yOffset = Math.max(top, Math.min(y - height / 2, bottom - height));
      label.style.top = `min(${yOffset}px, 100% - ${height + 8}px)`;
    }
    shapes.current = cells.map(([, , bound], i) =>
      L.polygon(bound, { className: "hex", color: "#fff", weight: 1 })
        .on("mouseover click", (event: L.LeafletMouseEvent) => {
          if (event.originalEvent.buttons) return;
          const { r, layer, pick } = now.current;
          const p = r.maps[2][i], dif = r.maps[3][i] - r.maps[1][i];
          show(event, [
            outlook(p),
            pct(p) + " chance · " + r.maps[3][i].toFixed(1) + " expected",
            ...(layer ? [(dif > 0 ? "+" : "") + dif.toFixed(2) + " vs. usual"] : []),
          ].join("\n"));
          if (event.type === "click") {
            clicked.current = i;
            pick(i, event.originalEvent.clientY);
          }
        })
        .on("mouseout", hide)
        .addTo(m),
    );
    return () => {
      observer.disconnect();
      el.removeEventListener("mouseleave", hide);
      label.remove();
      el.removeEventListener("touchstart", start, true);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
      m.remove();
    };
  }, [cells]);
  useEffect(() => {
    shapes.current.forEach((shape, i) => {
      const p = r.maps[2][i];
      shape.setStyle({
        weight: i === selected ? 4 : 1,
        fillColor: layer ? shift(r.maps[3][i] - r.maps[1][i]) : color(p),
      });
      const { classList } = shape.getElement()!;
      classList.toggle("low", !layer && p < 0.1);
      classList.toggle("selected-cell", i === selected);
    });
    shapes.current[selected].bringToFront();
  }, [cells, r, selected, layer]);
  useEffect(() => {
    const m = map.current!, center = cells[selected].slice(0, 2);
    if (clicked.current !== selected && !m.getBounds().contains(center))
      m.panTo(center, { animate: !calm() });
    clicked.current = null;
  }, [cells, selected]);
  useEffect(() => { tip.current!.hidden = true; }, [r, layer]);
  return <div className="map" ref={node} />;
}
function Comparison({ record }) {
  const [period, choose] = useState("overall");
  const [slice, select] = useState(0);
  const score =
    record.daily.find((row) => row.first === period) || record[period];
  const zone = score?.maps[slice];
  return (
    <section className="comparison" aria-label="Map comparison">
      <div className="label">Battle of the forecasts</div>
      <h2>Current map vs. holidays + weather</h2>
      <p>
        Only days forecast by both models before midnight count. The current map
        stays on display.
      </p>
      <p>
        {record.overall?.n || 0} settled · {record.pending.length} awaiting
        results · {record.unpaired.length} without a pair
      </p>
      {score && (
        <>
          <select
            aria-label="Comparison period"
            value={period}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="overall">All paired days</option>
            <option value="recent">Last 30 paired days</option>
            {[...record.daily].reverse().map((row) => (
              <option key={row.first} value={row.first}>
                {fmt(row.first)}
              </option>
            ))}
          </select>
          <div className="switch">
            {score.maps.map((z, i) => (
              <button
                key={z.label}
                aria-pressed={slice === i}
                onClick={() => select(i)}
              >
                {z.label}
              </button>
            ))}
          </div>
          <p>
            {fmt(score.first)}
            {score.first !== score.last && " – " + fmt(score.last)} ·{" "}
            {zone.n.toLocaleString()} cell-days
          </p>
          {zone.n > 0 ? (
            <table>
              <thead>
                <tr>
                  <th>Map</th>
                  <th>Brier ↓</th>
                  <th>Count MAE ↓</th>
                  <th>Calibration error ↓</th>
                </tr>
              </thead>
              <tbody>
                {zone.metrics.map(([b, m, bins], i) => (
                  <tr key={i}>
                    <td>{i ? "Holidays + weather" : "Current"}</td>
                    <td>{b.toFixed(5)}</td>
                    <td>{m.toFixed(5)}</td>
                    <td>
                      {(
                        bins.reduce(
                          (sum, [p, y, n]) => sum + Math.abs(p - y) * n,
                          0,
                        ) / zone.n
                      ).toFixed(5)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>No cells in this group.</p>
          )}
          <p>
            Lower is better. Brier measures the chance of any reports. Count MAE
            is the average absolute miss per cell. Calibration error measures
            how closely probabilities match observed frequencies.
          </p>
        </>
      )}
      <p>
        Forecast data from{" "}
        <a href="https://open-meteo.com/en/docs/previous-runs-api">
          Open-Meteo
        </a>{" "}
        ·{" "}
        <a
          download="map-comparison.json"
          href={
            "data:application/json," +
            encodeURIComponent(JSON.stringify(record))
          }
        >
          Download comparison ↓
        </a>
      </p>
    </section>
  );
}

function Accuracy({ score }) {
  const live = score.period === "live";
  const miss = score.maps[0].metrics[1][1];
  return (
    <section className="accuracy" aria-label="Forecast accuracy">
      <div>
        <span className="label">
          {live ? "Live" : score.period + " simulation"} · {score.n} {score.n === 1 ? "day" : "days"}
        </span>
        <a href="#accuracy-details">Full results ↓</a>
      </div>
      <div>
        <strong>{pct(score.next[0][0])}</strong>
        <span>of days we got the first report type right</span>
      </div>
      <div>
        <strong>{miss.toFixed(2)}</strong>
        <span>reports off per hexagon per day, on average</span>
      </div>
    </section>
  );
}

function Score({ score }) {
  const [slice, set] = useState(0);
  if (!score) return <p>The jury’s still out. Scores appear once city records are in.</p>;
  const zone = score.maps[slice];
  return (
    <section className="scores" id="accuracy-details">
      <div>
      <div className="label">Track record · {score.period === "live" ? "Live forecasts" : "Past simulations"}</div>
      <h2>How wrong were we?</h2>
      <div className="cloud-line">
        <img src="/cloud.svg" width="140" height="104" alt="" />
        <span>“{score.next[0][0] >= .5 ? "I’ll take a bow." : "In my defense, I’m a cloud."}”</span>
      </div>
      <p>
        In the midnight showdown, we bet on the most common report type. We got it right <b>{pct(score.next[0][0])}</b> of the time.
        Give us three guesses and we got it <b>{pct(score.next[0][1])}</b> of the time.
      </p>
      <p>
        {fmt(score.first)}
        {score.first !== score.last && " – " + fmt(score.last)} · {score.n}{" "}
        {score.n === 1 ? "call" : "calls"} ·{" "}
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
        Logistic model vs. the game’s most common pick ·{" "}
        {((score.next[2][0] - score.next[0][0]) * 100).toFixed(1)} points for
        top 1, {((score.next[2][1] - score.next[0][1]) * 100).toFixed(1)} for
        top 3. Log loss difference{" "}
        {(score.next[2][2] - score.next[0][2]).toFixed(3)}.
      </p>
      </div>
      <div>
      <h3>Did the radar earn its keep?</h3>
      <p>We pit the learned map against a typical weekday. Brier scores the odds of a report. Count MAE tells you how many reports we missed by, on average. Lower wins for both.</p>
      <div className="switch">
        {score.maps.map((z, i) => (
          <button key={i} aria-pressed={slice === i} onClick={() => set(i)}>
            {z.label}
          </button>
        ))}
      </div>{" "}
      <span className="count">{zone.n.toLocaleString()} cell-days</span>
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
      <p>Look for matching bars. If the green bar sticks out farther, reports rolled in more often than we predicted.</p>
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
        Forecast in orange · observed in green · grouped by 10-point bands
      </small>
      </div>
    </section>
  );
}
function AreaTypes({ forecast, cell, cats }) {
  const shares = forecast.typeShares?.[cell];
  const predictions: [number, number | null][] = shares?.length
    ? shares
    : forecast.likely[cell].map((j) => [j, null]);
  const total = forecast.counts?.[cell];
  const actual: [number, number][] | undefined = forecast.actualTypes?.[cell];
  if (actual && total != null) {
    const counts = new Map(actual);
    const predicted = new Map(predictions);
    const types = Array.from(new Set([...predicted.keys(), ...counts.keys()]));
    return (
      <div className="area-types">
        <div className="label">Report types</div>
        {types.length > 0 && (
          <table aria-label="Predicted and actual report types">
            <thead>
              <tr>
                <th>Category</th>
                <th>Predicted</th>
                <th>Actual</th>
              </tr>
            </thead>
            <tbody>
              {types.map((j) => {
                const share = predicted.get(j);
                const n = counts.get(j) ?? 0;
                return (
                  <tr key={j}>
                    <th scope="row">{cats[j]}</th>
                    <td>
                      {share != null ? (
                        <em>{pct(share)}</em>
                      ) : predicted.has(j) ? (
                        "#" + (predictions.findIndex(([id]) => id === j) + 1)
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      {total ? (
                        <>
                          {pct(n / total)} <span>({n})</span>
                        </>
                      ) : (
                        "0"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <small>
          {total ? "Actual share (reports)." : "No reports here that day."}{" "}
          {!predictions.length
            ? "No local prediction."
            : !shares?.length
              ? "Limited history · ranks only."
              : ""}
          {actual.some(([j]) => !predicted.has(j)) && predictions.length > 0
            ? " — Outside the top picks."
            : ""}
        </small>
      </div>
    );
  }
  return (
    <div className="area-types">
      <div className="label">Predicted report types</div>
      {predictions.length ? (
        <>
          <ol>
            {predictions.map(([j, share]) => (
              <li key={j}>
                <span>{cats[j]}</span>
                {share != null && <em>{pct(share)}</em>}
              </li>
            ))}
          </ol>
          <small>
            {shares?.length
              ? "Estimated share of local reports · Past year, weighted by weekday"
              : "Ranked by local frequency over the past year."}
          </small>
        </>
      ) : (
        <small>Too little local history to predict report types.</small>
      )}
    </div>
  );
}

function CategoryOdds({ cats, probabilities, guess, actual }) {
  const [expanded, setExpanded] = useState(false);
  const order = rank(probabilities);
  return (
    <div className="odds">
      {order.slice(0, expanded ? order.length : 3).map((j) => (
        <div className="bet" key={j}>
          <span>
            {cats[j]}
            {guess === cats[j] && <small>Your pick</small>}
            {actual === j && <small>Actual</small>}
          </span>
          <b>{pct(probabilities[j])}</b>
          <div aria-hidden="true">
            <i
              style={{ width: bar(probabilities[j] / probabilities[order[0]]) }}
            />
          </div>
        </div>
      ))}
      <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? "Show top 3" : `See all ${order.length} categories`}
      </button>
    </div>
  );
}
const landmarks = [
  ["Capitol",30.2747,-97.7404],["UT Tower",30.2862,-97.7394],
  ["Zilker Park",30.267,-97.773],["Mueller",30.298,-97.705],
  ["The Domain",30.402,-97.726],["Barton Springs",30.264,-97.771],
  ["South Congress",30.249,-97.75],["East 6th",30.263,-97.727],
  ["Airport",30.202,-97.667],["Q2 Stadium",30.388,-97.719],
  ["Southpark Meadows",30.162,-97.792],["Lakeline",30.47,-97.796],
] as const;
const narrow = () => window.matchMedia("(max-width: 850px)").matches;

function Board({ r, cells, cats, days, idx, live, note, shareRef, recentDays, places, children }) {
  const [opacity, setOpacity] = useState(() => {
    const saved = Number(localStorage.getItem("hexOpacity") ?? 42);
    return saved >= 0 && saved <= 100 ? saved : 42;
  });
  useEffect(() => {
    localStorage.setItem("hexOpacity", String(opacity));
  }, [opacity]);
  const [layer, setLayer] = useState(false);
  const [sel, pick] = useState(() =>
    cells.findIndex(
      (c) => c[3] === (params.get("cell") || localStorage.getItem("cell")),
    ),
  );
  const outlookPanel = useRef<HTMLElement>(null);
  const usual = r.maps[1],
    mean = r.maps[3],
    chance = r.maps[2];
  const busy = rank(mean.slice(0, -1))[0],
    i = sel < 0 ? busy : sel;
  const change = mean.slice(0, -1).map((v, j) => v - usual[j]);
  const ordered = rank(change);
  const spike = ordered.find((j) => usual[j] < 1 && change[j] > 0);
  const dip = ordered.at(-1);
  const highlights = [
    {
      cell: busy,
      icon: "stats" as IconName,
      label: "Busiest area",
      detail: "Highest forecast count",
    },
    {
      cell: spike,
      icon: "rise" as IconName,
      label: "Busier than usual",
      detail: "Usually under 1 report",
    },
    {
      cell: dip != null && change[dip] < 0 ? dip : undefined,
      icon: "fall" as IconName,
      label: "Quieter than usual",
      detail: "Biggest expected drop",
    },
  ];
  const [lat, lon] = cells[i];
  const compass =
    Math.abs(lat - 30.267) < 0.025 && Math.abs(lon + 97.743) < 0.026
      ? "downtown"
      : ((lat > 30.29 ? "north" : lat < 30.24 ? "south" : "") +
          (lon < -97.77 ? "west" : lon > -97.72 ? "east" : "") || "central") +
        " Austin";
  const spots = React.useMemo(() => landmarks.map(([name,y,x]) => ({
    name, index: rank(cells.map(([lat,lon])=>-((lat-y)**2+0.75*(lon-x)**2)))[0]
  })), [cells]);
  const [pins,setPins] = useState<Record<string,string>>(()=>JSON.parse(localStorage.getItem("radarPins")||"{}"));
  const id=cells[i][3];
  // Neighborhood planning areas in each hexagon, largest overlap first.
  const hoodsByCell = React.useMemo(() => {
    const by: Record<number, { name: string; slug: string; km2: number }[]> = {};
    for (const [name, slug, hexes] of places)
      for (const [cell, km2] of hexes) (by[cell] ??= []).push({ name, slug, km2 });
    for (const list of Object.values(by)) list.sort((a, b) => b.km2 - a.km2);
    return by;
  }, [places]);
  const hoods = hoodsByCell[i] ?? [];
  // The name someone picked from the menu wins while its hexagon stays selected.
  const [chosen, setChosen] = useState({ id: "", name: "" });
  const [found, setFound] = useState("");
  const place =
    pins[id] ||
    (chosen.id === id && chosen.name) ||
    spots.filter((s) => s.index === i).map((s) => s.name).join(" / ") ||
    (hoods[0]?.km2 >= 1 ? hoods[0].name : "");
  const [naming,setNaming]=useState(false);
  function pin(name?:string){
    const next={...pins};
    if(name) next[id]=name;
    else delete next[id];
    setPins(next);
    localStorage.setItem("radarPins",JSON.stringify(next));
    setNaming(false);
  }
  const actualCount = r.counts?.[i];
  const areaTypes = <AreaTypes forecast={r} cell={i} cats={cats} />;
  const [recent, setRecent] = useState("");
  const [historyRows,setRows]=useState<any[]>([]);
  useEffect(() => {
    let valid = true;
    const prior = days
      .slice(0, idx)
      .filter((d) => d.actual != null)
      .slice(-7);
    Promise.all(
      prior.map((d) => live ? d : recentDays[d.date] ?? get("/replay/" + d.date + ".json")),
    )
      .then((rows) => {
        if (!valid) return;
        setRows(rows.filter(d=>d.counts));
      })
      .catch(() => setRecent("Recent scores unavailable"));
    return () => {
      valid = false;
    };
  }, [r]);
  const peak=Math.max(1,...historyRows.map(d=>d.counts[i]));
  const errorMean=historyRows.length && (historyRows.reduce((sum,d)=>sum+Math.abs(d.maps[3][i]-d.counts[i]),0)/historyRows.length).toFixed(2);
  const viewport = useRef<HTMLDivElement>(null);
  const [previewPosition, setPreviewPosition] =
    useState<React.CSSProperties | null>(null);
  function choose(j: number, tapY?: number, name = "") {
    setChosen({ id: cells[j][3], name });
    setFound("");
    if (tapY != null && viewport.current) {
      // Place the forecast opposite the tap, even when only part of the map is visible.
      const rect = viewport.current.getBoundingClientRect();
      const top = Math.max(0, rect.top);
      const bottom = Math.min(window.innerHeight, rect.bottom);
      const above = tapY > (top + bottom) / 2;
      const offset = Math.max(22, rect.bottom - bottom + 8);
      setPreviewPosition({
        maxHeight: Math.max(0, rect.bottom - offset - top - 8),
        ...(above ? { top: top - rect.top + 8 } : { bottom: offset }),
      });
    } else {
      setPreviewPosition(null);
    }
    setNaming(false);
    params.delete("cell");
    localStorage.setItem("cell", cells[j][3]);
    pick(j);
  }
  // On phones the outlook sits below the map, so bring it into view.
  function jump(j: number, name?: string) {
    choose(j, undefined, name);
    if (narrow())
      outlookPanel.current?.scrollIntoView({ block: "start", behavior: calm() ? "auto" : "smooth" });
  }
  // The position stays in the browser and only picks a hexagon.
  function locate() {
    setFound("Finding you…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const km = cells.map(([y, x]) =>
          Math.hypot((y - coords.latitude) * 111, (x - coords.longitude) * 96),
        );
        const j = rank(km).at(-1)!;
        if (km[j] > 1.7) setFound("You’re outside the forecast area. Pick a neighborhood instead.");
        else jump(j);
      },
      () => setFound("Couldn’t get your location. Pick a neighborhood instead."),
      { maximumAge: 600000, timeout: 10000 },
    );
  }
  useEffect(() => {
    shareRef.current = send;
    return () => {
      shareRef.current = null;
    };
  });
  const [shared, setShared] = useState("");
  useEffect(() => {
    if (!shared) return;
    const timer = setTimeout(() => setShared(""), 5000);
    return () => clearTimeout(timer);
  }, [shared]);
  async function send() {
    const url = location.href + "&cell=" + cells[i][3],
      text =
        "Mostly Complainty • " +
        fmt(r.date) +
        " • " +
        (live ? "Live forecast" : "Simulated forecast") +
        " • " +
        Math.round(mean.reduce((a, b) => a + b)) +
        " Austin 311 reports forecast. " + pct(chance[i]) + " chance in this " + title(compass) + " hexagon. " + outlook(chance[i]);
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 600;
    const ctx = canvas.getContext("2d")!;
    const cloud = new Image();
    const skyline = new Image();
    cloud.src = "/cloud.svg";
    skyline.src = "/austin.svg";
    await Promise.allSettled([cloud.decode(), skyline.decode(), document.fonts.ready]);
    const ink = "#143f3e", paper = "#fff9e8", gold = "#ffcd64";
    function line(value: string, font: string, color: string, x: number, y: number, width = 980) {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.fillText(value, x, y, width);
    }
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, 1080, 600);
    line("Mostly Complainty", 'italic 800 74px "Barlow Condensed"', ink, 44, 82, 440);
    line((live ? "LIVE FORECAST" : "SIMULATED FORECAST") + "  /  " + fmt(r.date),
      "bold 25px monospace", "#b03a17", 46, 128, 610);
    if (skyline.naturalWidth) ctx.drawImage(skyline, 505, 151, 575, 186);
    if (cloud.naturalWidth) ctx.drawImage(cloud, 837, 16, 210, 156);
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.roundRect(510, 39, 323, 65, 24);
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.textAlign = "center";
    line(outlook(chance[i]), "bold italic 26px Georgia", ink, 671, 80, 298);
    ctx.textAlign = "left";
    line(Math.round(mean.reduce((a, b) => a + b)) + " reports",
      '700 114px "Barlow Condensed"', ink, 42, 257, 490);
    line("expected citywide", "bold italic 36px Georgia", ink, 47, 305);
    ctx.fillStyle = ink;
    ctx.fillRect(0, 337, 1080, 196);
    line(pct(chance[i]), '700 130px "Barlow Condensed"', gold, 43, 477, 265);
    line("chance of at least one 311 report", "bold 34px sans-serif", paper, 333, 409, 710);
    line("in this " + title(compass) + " hexagon", "italic 36px Georgia", gold, 333, 456, 710);
    line("Austin 311  •  Transportation & Public Works", "bold 23px sans-serif", paper, 45, 512);
    line(url, "bold 22px monospace", ink, 44, 577, 992);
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
        setShared("Forecast downloaded and link copied");
      } catch {
        setShared("Forecast downloaded");
      }
    }
  }
  return (
    <>
      {shared && (
        <div className="status" role="status">
          {shared}
        </div>
      )}
      <article className="weather">
        <div className="chart">
          <div className="maptools">
            <h2>
              <Icon name="map" /> 311 forecast map
            </h2>
            <div className="finder">
              <select
                aria-label="Find your neighborhood"
                value=""
                onChange={(e) => {
                  const option = e.target.selectedOptions[0];
                  jump(+e.target.value, option.text);
                }}
              >
                <option value="" disabled>Find your neighborhood…</option>
                {places.length > 0 && (
                  <optgroup label="Neighborhoods">
                    {places.map(([name, slug, hexes]) => (
                      <option key={slug} value={hexes[0][0]}>{name}</option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Landmarks">
                  {spots.map((s) => (
                    <option key={s.name} value={s.index}>{s.name}</option>
                  ))}
                </optgroup>
              </select>
              {"geolocation" in navigator && (
                <button onClick={locate}><Icon name="near" /> Near me</button>
              )}
            </div>
            <p className="found" role="status">{found}</p>
          </div>
          <div
            ref={viewport}
            className="viewport"
            style={{ "--opacity": opacity / 100 } as React.CSSProperties}
          >
            <MapPanel {...{ cells, r, selected: i, pick: choose, layer }} />
            <div className="switch layers" role="group" aria-label="Map colors">
              <button aria-pressed={!layer} onClick={() => setLayer(false)}>
                Report chance
              </button>
              <button aria-pressed={layer} onClick={() => setLayer(true)}>
                vs. usual
              </button>
            </div>
            {previewPosition !== null && (
              <div className="forecast-preview" style={previewPosition}>
                <div role="status">
                  <strong>{place || title(compass)}</strong>
                  <div>
                    <b>{pct(chance[i])}</b> chance of a report
                  </div>
                  <div>
                    {mean[i].toFixed(1)} expected · {usual[i].toFixed(1)} usual
                  </div>
                  {actualCount != null && (
                    <div className="preview-actual">
                      Actual: {actualCount}{" "}
                      {actualCount === 1 ? "report" : "reports"}
                    </div>
                  )}
                  {areaTypes}
                </div>
                <button
                  aria-label="Close area forecast"
                  onClick={() => setPreviewPosition(null)}
                >
                  <Icon name="close" />
                </button>
              </div>
            )}
            <span className="gesture">Use two fingers to move the map</span>
          </div>
          <div className="places" role="group" aria-label="Chance of at least one 311 report near these places">
            <span>Odds of a report near</span>
            {Object.entries(pins).map(([key, name]) => {
              const j = cells.findIndex((c) => c[3] === key);
              return j >= 0 && (
                <button key={key} aria-pressed={i === j} onClick={() => jump(j)}>
                  <Icon name="star" fill /> {name} <b>{pct(chance[j])}</b>
                </button>
              );
            })}
            {spots.filter((s) => ["Zilker Park", "Mueller", "The Domain", "South Congress"].includes(s.name)).map(({ name, index }) => (
              <button key={name} aria-pressed={i === index} onClick={() => jump(index, name)}>
                {name} <b>{pct(chance[index])}</b>
              </button>
            ))}
          </div>
          <div className="legend">
            {(layer
              ? ["Below", "Usual", "+0.1", "+0.5"]
              : ["0–9%", "10–24", "25–49", "50–74", "75–89", "90–100%"]
            ).map((v, j) => (
              <span key={v}>
                <i
                  style={{
                    background: layer
                      ? ["#237b77", "#d3d1c1", "#e8a533", "#97232b"][j]
                      : colors[j],
                  }}
                />
                {v}
              </span>
            ))}
          </div>
          <div className="radar-key">
            <p>
              {layer
                ? "Spot a change in the weather. Colors show expected reports above or below the usual weekday count."
                : "Pick a hexagon for the local forecast. Each one covers a little over two square miles. Warmer colors mean higher odds of at least one 311 report."}
            </p>
            <label className="opacity">
              Opacity
              <input
                type="range"
                aria-label="Honeycomb opacity"
                min="0"
                max="100"
                value={opacity}
                aria-valuetext={opacity + "%"}
                onChange={(e) => setOpacity(e.target.valueAsNumber)}
              />
              <span>{opacity}%</span>
            </label>
          </div>
        </div>
        <aside ref={outlookPanel} tabIndex={-1} aria-label="Local outlook">
          <div className="label">
            <Icon name="pin" />
            Local outlook
          </div>
          <h2 aria-live="polite">{place || title(compass)}</h2>
          {hoods.length > 0 && (
            <p className="covers">
              {/^[aeiou]/.test(compass) ? "An " : "A "}
              {compass} hexagon that covers parts of{" "}
              {hoods.map((h, k) => (
                <React.Fragment key={h.slug}>
                  {k > 0 && (k === hoods.length - 1 ? " and " : ", ")}
                  <a href={"/n/" + h.slug + "/"}>{h.name}</a>
                </React.Fragment>
              ))}
              .
            </p>
          )}
          {!hoods.length && place && (
            <p className="covers">Surrounding hexagon · {title(compass)}</p>
          )}
          {naming ? (
            <form className="naming" onSubmit={(e) => {
              e.preventDefault();
              const name = String(new FormData(e.currentTarget).get("name")).trim();
              if (name) pin(name);
            }}>
              <input autoFocus aria-label="Place nickname" name="name" placeholder="Home, work…" maxLength={24} required pattern=".*\S.*" />
              <button>Save</button>
              <button type="button" onClick={() => setNaming(false)}>Cancel</button>
            </form>
          ) : (
            <button className="pin" onClick={() => (pins[id] ? pin() : setNaming(true))}>
              <Icon name="star" fill={!!pins[id]} /> {pins[id] ? "Unpin" : "Pin this area"}
            </button>
          )}
          <div className="cloud-line">
            <img src="/cloud.svg" width="140" height="104" alt="" />
            <span>{outlook(chance[i])}</span>
          </div>
          <div className="prob">
            <div className="big">{pct(chance[i])}</div>
            <strong>chance of at least one report</strong>
          </div>
          <div className="meter">
            <div style={{ width: bar(chance[i]) }} />
          </div>
          <div className="twins">
            <div>
              <b>{mean[i].toFixed(1)}</b>Expected
            </div>
            <div>
              <b>{usual[i].toFixed(1)}</b>Usual {fmt(r.date).slice(0, 3)}
            </div>
            {actualCount != null && (
              <div>
                <b>{actualCount}</b>Actual
              </div>
            )}
          </div>
          {areaTypes}
          {historyRows.length ? <div className="trend">
            <div className="label">{historyRows.length===1 ? "Last settled day" : `Last ${historyRows.length} settled days`} · {historyRows.reduce((a,d)=>a+d.counts[i],0)} reports</div>
            <div>{historyRows.map(d=><span key={d.date} title={fmt(d.date)}>
              {d.counts[i]}<i style={{height:2+24*d.counts[i]/peak}}/>{fmt(d.date).split(",")[1]}
            </span>)}</div>
            <small>Forecast off by {errorMean} reports on average</small>
          </div>:<p>{recent||"No recent scores"}</p>}
          <div className="jump" role="group" aria-label="Forecast highlights">
            <div className="label">Take the scenic route</div>
            {highlights.map(({ cell, icon, label, detail }) =>
              cell == null ? null : (
                <button
                  key={icon}
                  aria-current={i === cell ? "location" : undefined}
                  onClick={() => {
                    choose(cell);
                    if (narrow())
                      viewport.current?.scrollIntoView({ block: "start" });
                  }}
                >
                  <Icon name={icon} />
                  <span>
                    {label}
                    <small>{detail}</small>
                  </span>
                  <span>
                    {mean[cell].toFixed(1)} expected
                    <small>{usual[cell].toFixed(1)} usual</small>
                  </span>
                  <Icon name={i === cell ? "check" : "chevron"} />
                </button>
              ),
            )}
          </div>
        </aside>
      </article>
      <div className="note">
        {note} Citywide totals include {mean.at(-1).toFixed(1)} expected reports
        outside the grid or without a location.
      </div>
      {children}
      <div className="columns">
        <Showdown key={r.date + live} {...{ r, cats, days, idx, live }} />
        <section className="receipt">
          <div className="label">
            {live ? "Recorded forecast" : "Simulated issue"}
          </div>
          <h2>Behind the cloud</h2>
          <dl>
            <div><dt>Issued</dt><dd>{time(r.issued)}</dd></div>
            <div><dt>Covers</dt><dd>All day {fmt(r.date)}</dd></div>
            <div><dt>Uses reports before</dt><dd>{time(r.cutoff)}</dd></div>
            {live && <div><dt>Synced</dt><dd>{time(r.sync)}</dd></div>}
          </dl>
          {!live && <p>Simulations assume reports were available by noon the next day.</p>}
          <p className="links">
            <a href={`/behind-the-cloud?view=${live ? "live" : "replay"}&date=${r.date}`}>How we made this forecast →</a>
            <a
              href={
                "data:application/json;charset=utf-8," +
                encodeURIComponent(JSON.stringify(r))
              }
              download={r.date + ".json"}
            >
              Download this call ↓
            </a>
          </p>
        </section>
      </div>
    </>
  );
}
// Keyed by date, so each day starts with a fresh guess.
function Showdown({ r, cats, days, idx, live }) {
  const [guess, guessSet] = useState(""),
    [show, reveal] = useState(live);
  const p = r.next[0],
    prev = days
      .slice(0, idx)
      .reverse()
      .find((d) => d.actual != null);
  return (
    <section className="showdown">
      <div className="label">Citywide · First report after midnight</div>
      <h2>The midnight showdown</h2>
      {!show ? (
        <>
          <p>
            Can you beat the forecast? Guess which kind of report lands first after midnight.
          </p>
          <div className="guess">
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
          </div>
        </>
      ) : (
        <>
          {guess && (
            <p role="status">
              {r.actual != null && <strong>{guess === cats[r.actual]
                ? (rank(p)[0] === r.actual ? "You both nailed it!" : "You beat the forecast!")
                : (rank(p)[0] === r.actual ? "The forecast wins this round." : "A swing and a miss for both of you.")}</strong>}
              <br />Your pick · {guess}
              <br />Forecast pick · {cats[rank(p)[0]]}
            </p>
          )}
          <CategoryOdds
            cats={cats}
            probabilities={p}
            guess={guess}
            actual={r.actual}
          />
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
          Last settled · {fmt(prev.date)}
          <br />
          Called {cats[prev.top ?? rank(prev.next[0])[0]]} · Got {cats[prev.actual]}
        </p>
      )}
    </section>
  );
}
const params = new URLSearchParams(location.search);
function Drift({ rows, live }) {
  const version = rows.at(-1)?.version;
  const windows = drift(rows, version);
  const last = [...rows].reverse().find(r => r.version === version && r.error != null);
  const signed = (v: number) => (v > 0 ? "+" : "") + v.toFixed(1);
  return (
    <section className="drift">
      <h3>Forecast drift</h3>
      <p>{live ? "Live" : "Historical replay"} · {version} {last && "through " + fmt(last.date)}</p>
      {windows.length ? <>
        <div style={{overflowX:"auto"}}>
          <table>
            <thead><tr><th>Calls</th><th>MAE</th><th>Change</th><th>Bias</th><th>Brier</th><th>In range</th></tr></thead>
            <tbody>{windows.map(w => <tr key={w.n}>
              <th>{w.n}</th><td>{w.mae.toFixed(1)}</td>
              <td>{w.change == null ? "—" : signed(w.change)}</td>
              <td>{signed(w.bias)}</td><td>{w.brier.toFixed(4)}</td>
              <td>{w.evaluated ? w.covered + "/" + w.evaluated : "—"}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p>Each row uses the latest settled calls. Citywide MAE is the average miss in reports. Positive change means larger misses than the preceding equal window. Positive bias means overprediction.</p>
        <p>Lower Brier scores mean more accurate map probabilities. In range counts citywide totals inside the {pct(spec.interval.level)} interval among calls with a range.</p>
      </> : <p>Monitoring starts after seven settled calls for this version.</p>}
    </section>
  );
}

function Explore({ count }) {
  return (
    <section className="explore" aria-labelledby="explore">
      <h2 id="explore">More complaints, sorted</h2>
      <div>
        <a href="/wrapped/">
          <img src="/wrapped/cards/austin.png" width="1200" height="630" alt="" loading="lazy" />
          <strong>311 Wrapped 2026</strong>
          <span>Austin’s year in street reports, with a card to share for every neighborhood we cover.</span>
        </a>
        <a href="/n/">
          <svg viewBox="0 0 400 210" aria-hidden="true">
            {Array.from({ length: 45 }, (_, k) => {
              const row = Math.floor(k / 9), x = (k % 9) * 52 + (row % 2) * 26 - 8, y = row * 45 + 14;
              const near = Math.max(0, 1 - Math.hypot(x - 260, (y - 150) * 1.2) / 270);
              return <path key={k} fillOpacity={0.1 + 0.85 * near * near} d={`M${x} ${y - 30}l26 15v30l-26 15-26-15v-30z`} />;
            })}
            <path className="on" d="M200 74l26 15v30l-26 15-26-15v-30z" />
          </svg>
          <strong>Your neighborhood’s record</strong>
          <span>
            Two years of reports by month and type
            {count > 0 && `, for ${count} Austin neighborhoods`}.
          </span>
        </a>
      </div>
    </section>
  );
}

function App() {
  const [archiveSize, showMore] = useState(40);
  const [live, mode] = useState(params.get("view") === "live"),
    [data, load] = useState<any>(),
    [idx, setIdx] = useState(-1),
    // The forecast on screen. It stays up until the next one has loaded.
    [shown, show] = useState<{ live: boolean; r: any }>(),
    [failed, fail] = useState(""),
    [attempt, retry] = useState(0);
  useEffect(() => {
    if (data) return;
    fail("");
    Promise.all([
      get("/replay/dashboard.json"),
      get("/api/live").catch(() => ({ days: [], scores: [], error: true })),
      get("/replay/places.json").catch(() => []),
    ])
      .then(([a, c, places]) => {
        const on = params.has("view") ? params.get("view") === "live" : c.days.length > 0;
        mode(on);
        // Set the linked day with the data, so the latest day never shows first.
        setIdx((on ? c : a).days.findIndex((v) => v.date === params.get("date")));
        load({ ...a, places, live: { ...c, diagnostics: monitor(c.days, true) } });
      })
      .catch(() => fail("the forecast"));
  }, [attempt]);
  const series = (on: boolean) => (on ? data?.live.days : data?.days) || [];
  const days = series(live),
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
    fail("");
    history.replaceState(
      null,
      "",
      "?view=" + (live ? "live" : "replay") + "&date=" + d,
    );
    if (live) show({ live, r: days[n] });
    else
      get("/replay/" + d + ".json")
        .then((r) => {
          if (valid) show({ live, r });
        })
        .catch(() => {
          if (valid) fail(fmt(d));
        });
    return () => {
      valid = false;
    };
  }, [d, live, attempt]);
  const feed = data?.live;
  // Everything about the forecast on screen comes from its own series.
  const call = d ? shown?.r : null,
    on = !!shown?.live,
    run = series(on),
    at = call ? run.findIndex((v) => v.date === call.date) : -1,
    current = !!call && call.date === d && on === live;
  const interval = (on ? feed : data)?.diagnostics?.[at];
  // A pending day has no result yet, so point to the latest one that does.
  const lastScored =
    on && call && !call.counts && recent(run.map(totals), call.date).focus;
  const scores = live ? feed?.scores : data?.scores,
    score = scores?.find(
      (v) => v.period === (live ? "live" : d?.slice(0, 4)),
    );
  const stale =
    feed?.sync &&
    (Date.now() / 1000 - feed.sync > 86400 ||
      Date.now() / 1000 - feed.water > 129600);
  const shareRef = useRef<() => void>(null);
  const note = (on: boolean) =>
    on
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
      : "We estimate when reports became available because the city’s original publication times are unknown.";
  const go = (i: number) => setIdx(i);
  const revisit = (i: number) => {
    setIdx(i);
    window.scrollTo(0, 0);
  };
  const problem = failed && (
    <div className="problem" role="alert">
      <span>Couldn’t load {failed}.</span>
      <button onClick={() => retry(attempt + 1)}>Try again</button>
    </div>
  );
  return (
    <>
      <Header>
        <button
          className="share"
          aria-label="Share forecast"
          disabled={!current}
          onClick={() => shareRef.current?.()}
        >
          <Icon name="share" />
          <span>Share forecast</span>
        </button>
      </Header>
      <main id="main" className="home" tabIndex={-1}>
      <div className="sky">
        <div>
          <div className="label">
            Austin 311 · Transportation &amp; Public Works
          </div>
          <h1>Will your neighborhood <em>call 311?</em></h1>
          <p className="intro">
            311 is where Austin reports potholes, dead traffic signals and bad
            parking. We predict how many reports will come in each day, and
            where. Then we <a href="#scorecard">check our work</a> against the
            city’s records.
          </p>
          <p className="why">
            <strong>Why?</strong> Uh, hey look, a tree is blocking the sidewalk.{" "}
            <img src="/tree.svg" width="160" height="98" alt="" />
          </p>
          <Forecaster date={d} />
          <div className="daily-total" aria-live="polite">
            {call ? (
              <>
                <strong>{Math.round(call.maps[3].reduce((a, b) => a + b, 0))}</strong>
                <span>reports expected citywide
                  <small>
                    {on ? "Live forecast" : "Simulated forecast"}
                    {on && nearby(call.date) && " for " + nearby(call.date).toLowerCase()} · {fmt(call.date)}
                  </small>
                  {interval?.range && (
                    <small>Likely range {interval.range.join("–")} · {pct(spec.interval.level)} prediction interval</small>
                  )}
                </span>
                <span className="facts">
                  <small>
                    {Math.round(call.maps[1].reduce((a, b) => a + b, 0))} typical for a {new Date(call.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "long" })}
                  </small>
                  {call.counts && <small><b>{call.counts.reduce((a, b) => a + b, 0)} reported</b></small>}
                  {lastScored && (
                    <small>
                      <a href="#scorecard">Last scored day</a>{" "}
                      <span>We said {lastScored.expected}, Austin filed {lastScored.count}</span>
                    </small>
                  )}
                </span>
              </>
            ) : data && !d ? "Waiting for the first forecast" : null}
          </div>
        </div>
      </div>
      <div className="page">
        {!data ? (
          problem || <div className="radar-loading" role="status">Loading the station…</div>
        ) : (
          <>
            <Days
              {...{ days, n, live, go }}
              setLive={(value: boolean) => {
                mode(value);
                setIdx(-1);
              }}
            />
            {problem}
            {d ? (
              !call ? (
                !failed && <div className="radar-loading" role="status">Loading the radar…</div>
              ) : (
                <div className="forecast" aria-busy={!current && !failed}>
                  <Board
                    {...{
                      r: call,
                      cats: data.cats,
                      recentDays: data.recentDays,
                      cells: data.cells,
                      places: data.places,
                      days: run,
                      idx: at,
                      live: on,
                      note: note(on),
                      shareRef,
                    }}
                  >
                    <Scorecard
                      {...{ call, days: run, live: on, replay: data, cats: data.cats, fmt }}
                      allowHours={feed.allowHours}
                    />
                  </Board>
                </div>
              )
            ) : (
              <section>
                <p>{note(live)}</p>
                <h2>Waiting for the first live forecast</h2>
                <p>
                  We aim for the {(feed.issueHour || 20) - 12} PM Central hour
                  for tomorrow. Browse past simulations while we wait.
                </p>
              </section>
            )}
            {live && feed && !feed.error && (
              <HolidayBet
                feed={feed}
                open={(date: string) => revisit(days.findIndex((v) => v.date === date))}
              />
            )}
            <Rumble format={fmt} />
            <Explore count={data.places.length} />
            <div id="record">
              <h2>For the stats nerds</h2>
              <p>Every score we keep, how the competing models compare, and every past forecast.</p>
              {score ? (
                <Accuracy score={score} />
              ) : live && feed && !feed.error ? (
                <p className="accuracy">Live accuracy will appear once the city’s records are in.</p>
              ) : null}
              <Drift rows={(live ? feed : data).diagnostics ?? []} live={live} />
              {live && feed.comparison && (
                <Comparison record={feed.comparison} />
              )}
              <Score score={score} />
              <section>
                <h2>{live ? "Live forecast" : "Simulation"} archive</h2>
                <p>
                  Every midnight guess, including the faceplants. Pick a date to revisit the forecast
                  and download its full predictions.{" "}
                  {!live && "Simulation scores cover the selected year. We used 2025 for validation and explored the 2026 data during development."}
                </p>
                <div className="archive">
                  {days
                    .slice(-archiveSize)
                    .reverse()
                    .map((row, offset) => {
                      const c = row.top ?? rank(row.next[0])[0];
                      const result = row.actual == null ? "Pending" : row.actual === c ? "Hit" : "Miss";
                      return (
                        <button key={row.date} data-date={row.date} onClick={() => revisit(last - offset)}>
                          <b>{fmt(row.date)}</b>
                          <strong data-result={result}>{result}</strong>
                          <span>{data.cats[row.actual] || "Awaiting results"}</span>
                        </button>
                      );
                    })}
                  {days.length > archiveSize && (
                    <button className="more" onClick={() => showMore(archiveSize + 100)}>
                      Show earlier dates ↓
                    </button>
                  )}
                </div>
                <p className="links">
                  <a download href={live ? "/api/live" : "/forecasts.json.gz"}>
                    Full archive ↓
                  </a>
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
              </section>
            </div>
          </>
        )}
      </div>
      </main>
      <Footer />
    </>
  );
}
const Methods = React.lazy(() => import("./Methods"));
const methodsPage = /^\/behind-the-cloud\/?$/.test(location.pathname);
if (methodsPage) document.title = "Behind the Cloud · Mostly Complainty";
// One canonical per route, so ?date=, ?cell= and ?view= variants consolidate.
const canonical = document.createElement("link");
canonical.rel = "canonical";
canonical.href = "https://mostly-complainty.vercel.app" + (methodsPage ? "/behind-the-cloud" : "/");
document.head.append(canonical);
if (methodsPage)
  document.querySelector('meta[name="description"]')?.setAttribute("content",
    "How the Austin 311 forecast is built: inputs, training, scoring against a simple baseline, and the full archive of past predictions.");
createRoot(document.getElementById("root")!).render(methodsPage ? <>
  <Header />
  <React.Suspense fallback={<main id="main" tabIndex={-1}>Opening the forecast archive…</main>}>
    <Methods {...{get, time, rank, color, Comparison}} />
  </React.Suspense>
  <Footer />
</> : <App />);
