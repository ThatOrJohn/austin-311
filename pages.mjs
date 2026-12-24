// Static neighborhood pages and the sitemap, built from the public replay
// archive (after unpack.mjs) and neighborhoods.json. Search engines get plain
// HTML; the map stays the place for the daily forecast.
import { copyFileSync, readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { wrapped } from "./wrapped.mjs";

const SITE = "https://mostly-complainty.vercel.app";
const MIN_SHARE = 0.1; // Hexagons holding less of a neighborhood are left off its page.
const read = (f) => JSON.parse(readFileSync(f));
const { cats, cells, days } = read("public/replay/dashboard.json");
const crosswalk = read("neighborhoods.json");
const settled = days.filter((d) => d.actual != null).map((d) => d.date);
const archive = settled.map((date) => {
  const { counts, maps, actualTypes } = read(`public/replay/${date}.json`);
  if (counts.length !== cells.length + 1 || maps.length !== 4)
    throw Error("Review pages.mjs for changed forecast schema: " + date);
  return { date, counts, usual: maps[1], chance: maps[2], mean: maps[3], actualTypes };
});
const first = settled[0], last = settled.at(-1);
const index = Object.fromEntries(cells.map((c, i) => [c[3], i]));

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const slug = (s) => s.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const long = (iso, opts = { month: "long", day: "numeric", year: "numeric" }) =>
  new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
const pct = (x) => Math.round(x * 100) + "%";
const fix = (x, n = 1) => x.toFixed(n);
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// Per-hexagon history over the settled archive.
const stats = cells.map((_, i) => {
  let total = 0, any = 0, mae = 0, base = 0, hot = 0, hotHit = 0, busiest = null;
  const byCat = cats.map(() => 0), byDay = WEEKDAYS.map(() => [0, 0]);
  for (const d of archive) {
    const n = d.counts[i];
    total += n;
    if (n > 0) any++;
    mae += Math.abs(d.mean[i] - n);
    base += Math.abs(d.usual[i] - n);
    if (d.chance[i] >= 0.5) { hot++; if (n > 0) hotHit++; }
    if (!busiest || n > busiest.n) busiest = { n, date: d.date };
    for (const [c, k] of d.actualTypes[i]) byCat[c] += k;
    const w = new Date(d.date + "T12:00:00Z").getUTCDay();
    byDay[w][0] += n; byDay[w][1]++;
  }
  const days = archive.length;
  return {
    total, perDay: total / days, anyRate: any / days, mae: mae / days, base: base / days,
    hot, hotRate: hot ? hotHit / hot : null, busiest,
    cats: byCat.map((n, c) => [c, n]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]),
    weekday: byDay.map(([n, k], w) => [w, n / k]).sort((a, b) => b[1] - a[1]),
  };
});

// Neighborhood → the hexagons that hold most of it.
const hoods = Object.entries(crosswalk.neighborhoods)
  .map(([name, { km2, cells: shares }]) => {
    let hexes = Object.entries(shares).filter(([, s]) => s >= MIN_SHARE);
    if (!hexes.length) hexes = Object.entries(shares).slice(0, 1);
    return { name, slug: slug(name), km2, hexes: hexes.map(([id, share]) => ({ id, i: index[id], share })) };
  })
  .filter((h) => h.hexes.length && h.hexes.every((x) => x.i != null));
const inHex = {};
for (const h of hoods) for (const x of h.hexes) (inHex[x.id] ??= []).push(h);
const compass = ([lat, lon]) =>
  Math.abs(lat - 30.267) < 0.025 && Math.abs(lon + 97.743) < 0.026
    ? "downtown Austin"
    : ((lat > 30.29 ? "north" : lat < 30.24 ? "south" : "") + (lon < -97.77 ? "west" : lon > -97.72 ? "east" : "") || "central") + " Austin";

const CSS = `
:root{color-scheme:light dark;--ink:light-dark(#172e29,#f5efdd);--accent:light-dark(#9f381c,#ff9970);--paper:light-dark(#fffdf5,#202e2a);--muted:light-dark(#53594e,#c1c4b5);--line:light-dark(#c6c3b3,#4a584e);--soft:light-dark(#e9e6d8,#303f38);--forest:light-dark(#204f45,#8cc8b0);--serif:Georgia,"Times New Roman",serif}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
header{border-bottom:3px double var(--ink)}header div,main,footer{max-width:46rem;margin:auto;padding:.8rem 1.2rem}
header div{display:flex;gap:.4rem 1rem;align-items:baseline;flex-wrap:wrap}header a{color:var(--ink);text-decoration:none;font-weight:600;font-size:.92rem}header .brand{font:italic 800 1.35rem var(--serif);margin-right:auto}
a{color:var(--accent)}h1{font:700 2.1rem/1.15 var(--serif);margin:1.4rem 0 .5rem}h2{font:700 1.35rem var(--serif);margin:2.2rem 0 .4rem;border-top:1px solid var(--line);padding-top:1.2rem}
.lede{font-size:1.1rem;color:var(--muted)}.cta{display:inline-block;margin:.6rem 0;padding:.55rem 1rem;border:2px solid var(--ink);border-radius:999px;font-weight:700;color:var(--ink);text-decoration:none}
dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(9.5rem,1fr));gap:.8rem;margin:1rem 0}dl div{background:var(--soft);border-radius:8px;padding:.6rem .8rem}dt{font-size:.82rem;color:var(--muted)}dd{margin:0;font:700 1.45rem var(--serif)}
svg{display:block;width:100%;height:auto}svg text{fill:var(--muted);font:11px system-ui,sans-serif}.hex{fill:var(--forest);stroke:var(--paper);stroke-width:1.5}.hex.on{stroke:var(--accent);stroke-width:3}.bar{fill:var(--forest)}.axis{stroke:var(--line)}
table{border-collapse:collapse;width:100%;font-size:.92rem}td,th{text-align:left;padding:.25rem .4rem;border-bottom:1px solid var(--line)}td:last-child,th:last-child{text-align:right}
.note{font-size:.88rem;color:var(--muted)}ul.cols{columns:14rem;padding-left:1.1rem}footer{border-top:1px solid var(--line);margin-top:2.5rem}
`;

function page({ path, title, description, body, css = "", image, forecasts = true }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <link rel="icon" href="/cloud.svg" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <link rel="canonical" href="${SITE}${path}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Mostly Complainty" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:url" content="${SITE}${path}" />
    ${image ? `<meta property="og:image" content="${SITE}${image.path}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${esc(image.alt)}" />
    <meta name="twitter:card" content="summary_large_image" />` : `<meta name="twitter:card" content="summary" />`}
    <style>${CSS}${css}</style>
  </head>
  <body>
    <header><div><a class="brand" href="/">Mostly Complainty</a><a href="/">Forecast map</a><a href="/n/">Neighborhoods</a><a href="/wrapped/">Wrapped</a><a href="/behind-the-cloud">Behind the Cloud</a></div></header>
    <main>${body}</main>
    <footer class="note">
      <p>Report counts are Austin 311 Transportation and Public Works requests from the <a href="https://data.austintexas.gov/d/38mr-dwji">City of Austin open data portal</a>, ${long(first)} – ${long(last)}. ${forecasts ? `Forecast figures on this page come from the historical replay, which re-runs the model as if issued each evening of that period. They are not the live record, which starts later and appears on the <a href="/?view=live">map</a>.` : "This page carries no forecasts."}</p>
      <p>Counts describe how often people report issues. They do not show a violation, the condition of streets, a repair or anything about the people who live here. Neighborhood boundaries: ${esc(crosswalk.source)}.</p>
    </footer>
  </body>
</html>
`;
}

// Hexagon map: covering hexagons outlined, neighbors shaded by average reports/day.
function hexMap(hood) {
  const on = new Set(hood.hexes.map((x) => x.i));
  const lat0 = hood.hexes.reduce((s, x) => s + cells[x.i][0], 0) / on.size;
  const lon0 = hood.hexes.reduce((s, x) => s + cells[x.i][1], 0) / on.size;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const near = cells.map((c, i) => i).filter((i) => Math.hypot(cells[i][0] - lat0, (cells[i][1] - lon0) * k) < 0.075);
  const pts = near.flatMap((i) => cells[i][2]);
  const xs = pts.map(([, lon]) => (lon - lon0) * k), ys = pts.map(([lat]) => -(lat - lat0));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const W = 640, s = W / (x1 - x0), H = Math.round((y1 - y0) * s);
  const peak = Math.max(...near.map((i) => stats[i].perDay));
  const polys = near.map((i) => {
    const d = cells[i][2].map(([lat, lon]) => `${fix(((lon - lon0) * k - x0) * s)},${fix((-(lat - lat0) - y0) * s)}`).join(" ");
    const names = (inHex[cells[i][3]] ?? []).map((h) => h.name).join(", ");
    const tip = `${names || compass(cells[i])}: ${fix(stats[i].perDay, 2)} reports a day`;
    return `<polygon class="hex${on.has(i) ? " on" : ""}" points="${d}" fill-opacity="${fix(0.08 + 0.82 * Math.sqrt(stats[i].perDay / peak), 2)}"><title>${esc(tip)}</title></polygon>`;
  });
  // Draw outlined hexagons last so their borders sit on top.
  polys.sort((a, b) => a.includes(" on") - b.includes(" on"));
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Map of forecast hexagons around ${esc(hood.name)}. Stronger color means more reports a day; outlined hexagons cover ${esc(hood.name)}.">${polys.join("")}</svg>
<p class="note">Stronger color means more reports a day. Outlined hexagons hold ${esc(hood.name)}. Hover for names.</p>`;
}

// Monthly reports across the covering hexagons.
function monthly(hood) {
  const months = {};
  for (const d of archive) {
    const m = d.date.slice(0, 7);
    months[m] = (months[m] ?? 0) + hood.hexes.reduce((s, x) => s + d.counts[x.i], 0);
  }
  const rows = Object.entries(months);
  // The archive can end mid-month; say so instead of letting the last bar read as a drop.
  const end = new Date(last + "T12:00:00Z"), lastDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
  const partial = end.getUTCDate() < lastDay ? last.slice(0, 7) : null;
  const name = (m) => long(m + "-01", { month: "long", year: "numeric" }) + (m === partial ? ` (through ${long(last, { month: "long", day: "numeric" })})` : "");
  const W = 640, H = 170, top = 10, bottom = 22, gap = 2, bw = W / rows.length - gap;
  const peak = Math.max(1, ...rows.map(([, n]) => n));
  const bars = rows.map(([m, n], j) => {
    const h = ((H - top - bottom) * n) / peak, x = j * (bw + gap), y = H - bottom - h;
    const label = name(m);
    const r = Math.min(4, bw / 2, h);
    const path = h > 0 ? `M${fix(x)},${H - bottom}V${fix(y + r)}q0,-${fix(r)} ${fix(r)},-${fix(r)}h${fix(bw - 2 * r)}q${fix(r)},0 ${fix(r)},${fix(r)}V${H - bottom}Z` : "";
    const tick = m.endsWith("-01") || m.endsWith("-07") ? `<text x="${fix(x)}" y="${H - 6}">${long(m + "-01", { month: "short", year: "numeric" })}</text>` : "";
    return `<g><path class="bar" d="${path}"><title>${label}: ${n} reports</title></path><rect x="${fix(x)}" y="${top}" width="${fix(bw + gap)}" height="${H - top - bottom}" fill="transparent"><title>${label}: ${n} reports</title></rect>${tick}</g>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Monthly 311 reports in the hexagons covering ${esc(hood.name)}, peaking at ${peak}."><line class="axis" x1="0" x2="${W}" y1="${H - bottom}" y2="${H - bottom}"/>${bars.join("")}<text x="0" y="${top + 2}">${peak}</text></svg>
${partial ? `<p class="note">The last bar is a partial month: ${name(partial)}.</p>` : ""}
<details><summary>Monthly table</summary><table><tr><th>Month</th><th>Reports</th></tr>${rows.map(([m, n]) => `<tr><td>${name(m)}</td><td>${n}</td></tr>`).join("")}</table></details>`;
}

function hexSection(hood, x, j) {
  const st = stats[x.i], c = cells[x.i];
  const others = (inHex[x.id] ?? []).filter((h) => h !== hood);
  const top = st.cats.slice(0, 3).map(([cat, n]) => `${esc(cats[cat])} (${n})`).join(", ");
  const better = st.mae < st.base;
  return `<h2>${hood.hexes.length > 1 ? `Hexagon ${j + 1}: ` : ""}${pct(x.share)} of ${esc(hood.name)}</h2>
<p>This hexagon in ${compass(c)} ${others.length ? `also covers parts of ${others.map((h) => `<a href="/n/${h.slug}/">${esc(h.name)}</a>`).join(", ")}` : `overlaps no other neighborhood planning area`}.</p>
<dl>
  <div><dt>Reports a day</dt><dd>${fix(st.perDay, 2)}</dd></div>
  <div><dt>Days with a report</dt><dd>${pct(st.anyRate)}</dd></div>
  <div><dt>Total reports</dt><dd>${st.total.toLocaleString("en-US")}</dd></div>
  <div><dt>Busiest weekday</dt><dd>${WEEKDAYS[st.weekday[0][0]]}</dd></div>
</dl>
<p>${top ? `Most reported: ${top}.` : "No reports in this period."}${st.busiest?.n ? ` The busiest day was ${long(st.busiest.date)}, with ${st.busiest.n} reports.` : ""}</p>
<p>In the replay, the count forecast missed by ${fix(st.mae, 2)} reports a day on average, against ${fix(st.base, 2)} for a usual-weekday guess${better ? "" : ", so the simple guess did as well or better here"}.${st.hot >= 20 ? ` On the ${st.hot} days it gave at least a 50% chance of a report, one arrived ${pct(st.hotRate)} of the time.` : ""}</p>
<a class="cta" href="/?view=live&amp;cell=${x.id}">See tomorrow’s odds for this hexagon →</a>`;
}

rmSync("public/n", { recursive: true, force: true });
const urls = ["/", "/behind-the-cloud", "/n/"];
for (const hood of hoods) {
  const main = stats[hood.hexes[0].i];
  const path = `/n/${hood.slug}/`;
  const covered = hood.hexes.reduce((s, x) => s + x.share, 0);
  const body = `<p class="note"><a href="/n/">Neighborhoods</a> › ${esc(hood.name)}</p>
<h1>${esc(hood.name)}: Austin 311 street reports</h1>
<p class="lede">${esc(hood.name)} covers ${fix(hood.km2)} km². The forecast works on hexagons of about 5 km², so this page follows the ${hood.hexes.length > 1 ? `${hood.hexes.length} hexagons that hold ${pct(covered)} of it` : `hexagon that holds ${pct(covered)} of it`}. The hexagon holding most of it averages ${fix(main.perDay, 2)} Transportation and Public Works reports a day, with at least one report on ${pct(main.anyRate)} of days.</p>
<a class="cta" href="/?view=live&amp;cell=${hood.hexes[0].id}">See tomorrow’s odds on the map →</a> <a class="cta" href="/wrapped/${hood.slug}/">See its 311 Wrapped 2026 →</a>
${hexMap(hood)}
<h2>Reports by month</h2>
<p>All reports in the outlined hexagons, including parts outside ${esc(hood.name)}.</p>
${monthly(hood)}
${hood.hexes.map((x, j) => hexSection(hood, x, j)).join("\n")}`;
  const topCat = main.cats[0] ? cats[main.cats[0][0]].toLowerCase() : "street";
  mkdirSync("public" + path, { recursive: true });
  writeFileSync(
    "public" + path + "index.html",
    page({
      path,
      title: `${hood.name} 311 reports and forecast · Austin · Mostly Complainty`,
      description: `${hood.name}, Austin: ${fix(main.perDay, 1)} Transportation and Public Works 311 reports a day, most often ${topCat}. History since ${long(first, { month: "long", year: "numeric" })} and tomorrow's odds.`,
      body,
    }),
  );
  urls.push(path);
}

const list = [...hoods].sort((a, b) => a.name.localeCompare(b.name));
mkdirSync("public/n", { recursive: true });
writeFileSync(
  "public/n/index.html",
  page({
    path: "/n/",
    title: "Austin neighborhoods · 311 street reports · Mostly Complainty",
    description: `311 Transportation and Public Works report history for ${list.length} Austin neighborhoods, with daily forecasts of where the next reports will arrive.`,
    body: `<h1>Austin neighborhoods</h1>
<p class="lede">How often people in ${list.length} Austin neighborhood planning areas report potholes, signals, signs and other street issues to 311, from ${long(first)} to ${long(last)}. Each page follows the forecast hexagons that cover the neighborhood.</p>
<table><tr><th>Neighborhood</th><th>Reports a day, main hexagon</th></tr>${list.map((h) => `<tr><td><a href="/n/${h.slug}/">${esc(h.name)}</a></td><td>${fix(stats[h.hexes[0].i].perDay, 2)}</td></tr>`).join("")}</table>
<p class="note">Planning areas cover the central city and a few outer areas, so many hexagons have no page. Elsewhere, use the <a href="/">forecast map</a>.</p>`,
  }),
);

// 311 Wrapped. The images in public/wrapped/cards are committed; the rest is rebuilt.
const review = wrapped({ archive, cats, cells, hoods, inHex, esc, pct, page });
mkdirSync("public/wrapped/fonts", { recursive: true });
for (const f of readdirSync("public/wrapped")) if (f !== "cards" && f !== "fonts") rmSync("public/wrapped/" + f, { recursive: true });
for (const [from, to] of [["700-normal", "700"], ["800-italic", "800-italic"]])
  copyFileSync(`node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-${from}.woff2`, `public/wrapped/fonts/barlow-${to}.woff2`);
for (const { path, html } of review.pages) {
  mkdirSync("public" + path, { recursive: true });
  writeFileSync("public" + path + "index.html", html);
  urls.push(path);
}
writeFileSync("public/replay/wrapped.json", JSON.stringify(review.cards));

writeFileSync(
  "public/sitemap.xml",
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${SITE}${u}</loc></url>`).join("\n")}
</urlset>
`,
);
console.log(hoods.length, "neighborhood pages,", review.pages.length, "Wrapped pages");
