// 311 Wrapped 2026: figures, share cards and pages for each neighborhood and the
// city. pages.mjs writes the result. The archive ends December 18, 2026, so both
// years cover January 1 – December 18.
export const YEAR = 2026, LAST = YEAR - 1, END = "12-18", DAYS = 352;
export const MIN_BASE = 100; // Reports needed in 2025 before showing a percentage.
export const PERIOD = "January 1 – December 18";
// How each category reads in a headline. Null categories never lead a card:
// Other is a catch-all, and in late 2025 the City replaced the lane closure
// request type with work zone activations, so the change mostly reflects labels.
export const PHRASES = {
  "Parking enforcement": "Parking enforcement", "Traffic signals": "Traffic signal", Signs: "Sign",
  "Trees & mowing": "Tree and mowing", Obstructions: "Obstruction", "Street debris": "Street debris",
  Potholes: "Pothole", "Walking & cycling": "Walking and cycling", "Sidewalks & curbs": "Sidewalk and curb",
  "Road surfaces": "Road surface", "Road markings": "Road marking", "Traffic engineering": "Traffic engineering",
  "Parking meters": "Parking meter", "School zones": "School zone", "Construction & permits": null, Other: null,
};

const count = (n) => n.toLocaleString("en-US");
const day = (iso, month = "long") => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month, day: "numeric" });
const and = (xs) => (xs.length < 3 ? xs.join(" and ") : xs.slice(0, -1).join(", ") + " and " + xs.at(-1));

export function inPeriod(archive, year) {
  const days = archive.filter((d) => d.date >= `${year}-01-01` && d.date <= `${year}-${END}`);
  if (days.length !== DAYS) throw Error(`Wrapped needs ${DAYS} settled days in ${year}, found ${days.length}`);
  return days;
}

// Totals for a set of grid indices, as [2025, 2026] pairs.
export function review(years, indices, cats) {
  const total = [0, 0], byCat = cats.map(() => [0, 0]);
  const busiest = years.map((days, y) => {
    let n = 0, dates = [];
    for (const d of days) {
      let k = 0;
      for (const i of indices) {
        k += d.counts[i];
        for (const [c, m] of d.actualTypes[i]) byCat[c][y] += m;
      }
      total[y] += k;
      if (k > n) [n, dates] = [k, [d.date]];
      else if (k === n && k) dates.push(d.date);
    }
    return { n, dates };
  });
  const rows = cats.map((name, c) => ({ name, was: byCat[c][0], now: byCat[c][1] })).sort((a, b) => b.now - a.now);
  const moved = (r) => Math.abs(r.now - r.was);
  const mover = rows.filter((r) => {
    if (!(r.name in PHRASES)) throw Error("Add a Wrapped phrase for " + r.name);
    return PHRASES[r.name];
  }).reduce((a, b) => (moved(b) > moved(a) ? b : a));
  return { total, rows, top: rows.filter((r) => r.now === rows[0].now), busiest, mover };
}

// Signed whole percentage, or null when 2025 has too few reports.
export const percent = (was, now) => (was < MIN_BASE ? null : Math.round((now / was - 1) * 100));
const signed = (p) => (p > 0 ? "+" : p < 0 ? "−" : "") + Math.abs(p) + "%";
export function versus(was, now) {
  const p = percent(was, now);
  if (was === now) return `same as ${LAST}`;
  if (p === null) return `${count(was)} in ${LAST}`;
  return p === 0 ? `about level with ${LAST}` : `${p > 0 ? "up" : "down"} ${Math.abs(p)}% from ${LAST}`;
}
export function headline({ name, was, now }) {
  const p = percent(was, now), subject = PHRASES[name] + " reports";
  if (was === now) return `${subject} held at ${count(now)}`;
  return `${subject} ${now > was ? "up" : "down"} ${p === null ? `from ${count(was)} to ${count(now)}` : Math.abs(p) + "%"}`;
}

// Everything printed on a share card. tests/wrapped.test.mjs compares these with
// the figures recorded when the images were made.
export function cardFor(name, r, scope) {
  const high = r.busiest[1];
  return {
    name,
    headline: headline(r.mover),
    detail: percent(r.mover.was, r.mover.now) === null
      ? `The biggest change by count from ${LAST} to ${YEAR}`
      : `The biggest change by count: ${count(r.mover.was)} in ${LAST}, ${count(r.mover.now)} in ${YEAR}`,
    facts: [
      ["All reports", count(r.total[1]), versus(...r.total)],
      ["Most reported", and(r.top.map((t) => t.name)), `${Math.round((r.top[0].now / r.total[1]) * 100)}% of reports${r.top.length > 1 ? " each" : ""}`],
      ["Busiest day", and(high.dates.map((d) => day(d, "short"))), `${count(high.n)} reports${high.dates.length > 1 ? " each" : ""}`],
    ],
    scope,
  };
}

export const CSS = `
@font-face{font-family:"Barlow Condensed";font-weight:700;font-display:swap;src:url(/wrapped/fonts/barlow-700.woff2) format("woff2")}
@font-face{font-family:"Barlow Condensed";font-weight:800;font-style:italic;font-display:swap;src:url(/wrapped/fonts/barlow-800-italic.woff2) format("woff2")}
h1,h2{text-wrap:balance}
.frame{container-type:inline-size;margin:1.2rem 0 1rem}
.card{color-scheme:light;background:#fff9e8;color:#193e36;border:2px solid #193e36;overflow:hidden;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.25}
.card p{margin:0}.card .top{position:relative;padding:1.1rem 1.2rem 1rem}
.card .top img{display:none}
.card .tag{font:700 1.15rem/1 "Barlow Condensed",sans-serif;letter-spacing:.06em;color:#9f381c}
.card .place{font:italic 800 2.7rem/.95 "Barlow Condensed",sans-serif;margin-top:.45rem;text-wrap:balance}
.card .lead{background:#193e36;color:#fff9e8;padding:1rem 1.2rem 1.1rem}
.card .lead .big{font:700 2.4rem/1 "Barlow Condensed",sans-serif;color:#ffcd64;text-wrap:balance}
.card .lead .detail{margin-top:.5rem}
.card dl{display:grid;gap:.9rem;margin:0;padding:1.1rem 1.2rem}
.card dl div{background:none;padding:0;border-radius:0}
.card dt{color:#9f381c;font-weight:700;font-size:.9rem}
.card dd{margin:0;font:400 1rem/1.3 system-ui,-apple-system,"Segoe UI",sans-serif}
.card dd strong{display:block;font:700 1.8rem/1.05 "Barlow Condensed",sans-serif}
.card .foot{padding:0 1.2rem 1rem;font-size:.82rem;color:#4b5f56}.card .foot span{display:block}
@container (width >= 600px){
.card{aspect-ratio:1200/630;display:grid;grid-template-rows:1fr auto auto auto;border-width:.3cqw}
.card .top{padding:3cqw 3.5cqw 1cqw}
.card .top img{display:block;position:absolute;right:0;bottom:0;width:46cqw}
.card .top img.cloud{width:11cqw;right:auto;left:47cqw;bottom:auto;top:1.8cqw}
.card .tag{font-size:2.9cqw}.card .place{position:relative;font-size:7.4cqw;max-width:52cqw;margin-top:1.2cqw}
.card .place.long{font-size:5.4cqw}
.card .lead{padding:2cqw 3.5cqw 2.1cqw}.card .lead .big{font-size:6.2cqw}.card .lead .long{font-size:5.1cqw}.card .lead .detail{font-size:2.2cqw;margin-top:.7cqw}
.card dl{grid-template-columns:1fr 1.5fr 1.1fr;gap:2.5cqw;padding:1.8cqw 3.5cqw 1.2cqw}
.card dt{font-size:1.8cqw}.card dd{font-size:1.9cqw}.card dd strong{font-size:3.9cqw}
.card .foot{display:flex;justify-content:space-between;gap:2cqw;padding:0 3.5cqw 1.6cqw;font-size:1.4cqw}.card .foot span:last-child{white-space:nowrap}
}
.actions{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center}.actions button{font:inherit;font-weight:700;background:none;cursor:pointer}.actions .cta{margin:0}
.figures td:not(:first-child),.figures th:not(:first-child){text-align:right;font-variant-numeric:tabular-nums}
.figures thead th{vertical-align:bottom}.figures tbody th{font-weight:400}
`;

const cardHtml = (c, esc) => `<div class="frame"><section class="card" aria-label="311 Wrapped ${YEAR}: ${esc(c.name)}">
<div class="top"><img src="/austin.svg" alt="" width="620" height="200" /><img class="cloud" src="/cloud.svg" alt="" width="140" height="104" /><p class="tag">311 WRAPPED ${YEAR}</p><p class="place${c.name.length > 18 ? " long" : ""}">${esc(c.name)}</p></div>
<div class="lead"><p class="big${c.headline.length > 37 ? " long" : ""}">${esc(c.headline)}</p><p class="detail">${esc(c.detail)}</p></div>
<dl>${c.facts.map(([k, v, note]) => `<div><dt>${k}</dt><dd><strong>${esc(v)}</strong>${esc(note)}</dd></div>`).join("")}</dl>
<p class="foot"><span>Transportation and Public Works reports, Jan 1 – Dec 18 in both years. ${esc(c.scope)}</span><span>Mostly Complainty · Austin 311</span></p>
</section></div>`;

// Links alone are shared: the page's preview image carries the card.
const actions = (slug) => `<div class="actions"><button type="button" class="cta" id="share">Share this page</button><a class="cta" href="/wrapped/cards/${slug}.png" download="311-wrapped-${YEAR}-${slug}.png">Download image</a><span role="status" id="shared"></span></div>
<script>{
const button=document.getElementById("share"),status=document.getElementById("shared"),url=document.querySelector("link[rel=canonical]").href;let timer;
button.addEventListener("click",async()=>{
clearTimeout(timer);status.textContent="";
if(navigator.share){try{await navigator.share({title:document.title,url});return}catch(e){if(e.name==="AbortError")return}}
let message;try{await navigator.clipboard.writeText(url);message="Link copied"}catch{message="Could not copy. The link is "+url}
status.textContent=message;timer=setTimeout(()=>status.textContent="",6000);
});
}</script>`;

const LABELS = `The City replaced its lane closure request type with work zone activations in late ${LAST}, so changes in Construction & permits partly reflect new labels. That category and Other never lead a card.`;
function categoryTable(rows, esc) {
  return `<table class="figures"><thead><tr><th scope="col">Category</th><th scope="col">${LAST}</th><th scope="col">${YEAR}</th><th scope="col">Change</th></tr></thead><tbody>
${rows.filter((r) => r.was || r.now).map((r) => {
    const p = percent(r.was, r.now);
    return `<tr><th scope="row">${esc(r.name)}</th><td>${count(r.was)}</td><td>${count(r.now)}</td><td>${p === null ? "–" : signed(p)}</td></tr>`;
  }).join("\n")}
</tbody></table>
<p class="note">${PERIOD} in both years. A dash means fewer than ${MIN_BASE} reports in ${LAST}, too few for a useful percentage. ${LABELS}</p>`;
}
const busiestText = (r) => {
  const [was, now] = r.busiest, say = (b) => `${and(b.dates.map((d) => day(d)))}, with ${count(b.n)} reports${b.dates.length > 1 ? " each" : ""}`;
  const days = (b) => (b.dates.length > 1 ? "days were" : "day was");
  return `The busiest ${days(now)} ${say(now)}. In the same period of ${LAST}, the busiest ${days(was)} ${say(was)}.`;
};

// Returns the pages to write and the card figures behind each share image.
export function wrapped({ archive, cats, cells, hoods, inHex, esc, pct, page }) {
  const years = [inPeriod(archive, LAST), inPeriod(archive, YEAR)];
  const list = hoods.map((h) => ({ ...h, r: review(years, h.hexes.map((x) => x.i), cats) })).sort((a, b) => a.name.localeCompare(b.name));
  const key = (h) => h.hexes.map((x) => x.i).sort((a, b) => a - b).join();
  const link = (h) => `<a href="/wrapped/${h.slug}/">${esc(h.name)}</a>`;
  const cards = {}, out = [];
  const add = (id, path, card, title, description, body) => {
    cards[id] = card;
    out.push({ path, html: page({ path, title, description, body, css: CSS, forecasts: false,
      image: { path: `/wrapped/cards/${id}.png`, alt: `${card.name}, ${PERIOD}, ${YEAR}. ${card.headline}. ${card.facts.map(([k, v, n]) => `${k}: ${v}, ${n}`).join(". ")}.` } }) });
  };

  // The last index holds reports without a grid location.
  const city = review(years, [...cells.keys(), cells.length], cats);
  const cityCard = cardFor("Austin", city, "");
  add("austin", "/wrapped/", cityCard, `Austin 311 Wrapped ${YEAR} · Mostly Complainty`,
    `${cityCard.headline}. ${count(city.total[1])} Austin Transportation and Public Works 311 reports from January 1 to December 18, ${YEAR}, ${versus(...city.total)}, with a card for ${list.length} neighborhoods.`,
    `<h1>Austin’s year in 311 street reports</h1>
<p class="lede">Austin made ${count(city.total[1])} Transportation and Public Works reports from January 1 to December 18, ${YEAR}, ${versus(...city.total)}. <a href="#neighborhoods">Find your neighborhood</a>.</p>
${cardHtml(cityCard, esc)}
${actions("austin")}
<h2>What changed</h2>
<p>${busiestText(city)}</p>
${categoryTable(city.rows, esc)}
<h2 id="neighborhoods">Neighborhood cards</h2>
<p>Each card counts every report in the map hexagons that cover a neighborhood planning area. Neighbors often share a hexagon, so the same report can appear in several rows. Do not add them together.</p>
<table class="figures"><thead><tr><th scope="col">Neighborhood</th><th scope="col">${YEAR} reports</th><th scope="col">Change from ${LAST}</th></tr></thead><tbody>
${list.map((h) => { const p = percent(...h.r.total); return `<tr><th scope="row">${link(h)}</th><td>${count(h.r.total[1])}</td><td>${p === null ? "–" : signed(p)}</td></tr>`; }).join("\n")}
</tbody></table>`);

  for (const h of list) {
    const near = [...new Set(h.hexes.flatMap((x) => inHex[x.id]))].filter((o) => o.slug !== h.slug);
    const twins = near.filter((o) => key(o) === key(h)), others = near.filter((o) => key(o) !== key(h));
    const many = h.hexes.length > 1, hexes = many ? `${h.hexes.length} hexagons` : "hexagon";
    const card = cardFor(h.name, h.r, `Map hexagons${near.length ? " shared with nearby areas" : " can extend past the neighborhood"}.`);
    add(h.slug, `/wrapped/${h.slug}/`, card, `${h.name} 311 Wrapped ${YEAR} · Austin · Mostly Complainty`,
      `${h.name}, Austin: ${card.headline}. ${count(h.r.total[1])} street reports from January 1 to December 18, ${YEAR}, ${versus(...h.r.total)}.`,
      `<p class="note"><a href="/wrapped/">311 Wrapped ${YEAR}</a> › ${esc(h.name)}</p>
<h1>${esc(h.name)}’s year in 311 street reports</h1>
${cardHtml(card, esc)}
${actions(h.slug)}
<h2>Where these counts come from</h2>
<p>The figures cover the ${hexes} that ${many ? "hold" : "holds"} ${pct(h.hexes.reduce((s, x) => s + x.share, 0))} of ${esc(h.name)}, including parts outside it.${twins.length ? ` ${and(twins.map(link))} ${twins.length > 1 ? "use" : "uses"} the same ${many ? "hexagons" : "hexagon"}, so the figures match.` : ""}${others.length ? ` Cards for ${and(others.map(link))} count some of the same reports, so do not add them together.` : ""}</p>
<h2>What changed</h2>
<p>${busiestText(h.r)}</p>
${categoryTable(h.r.rows, esc)}
<p><a href="/n/${h.slug}/">Full report history for ${esc(h.name)}</a> · <a href="/wrapped/">Citywide edition and all neighborhoods</a></p>`);
  }
  return { pages: out, cards };
}
