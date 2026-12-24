// Header and footer shared by the React pages and the static pages that
// pages.mjs writes, so every page has the same navigation.
export const REPORT = "https://www.austintexas.gov/3-1-1";
export const REPO = "https://github.com/ThatOrJohn/austin-311";

export const NAV = [
  ["/", "Forecast"],
  ["/n/", "Neighborhoods"],
  ["/wrapped/", "Wrapped"],
  ["/behind-the-cloud", "Behind the Cloud"],
];

// The longest matching path wins, so /n/hyde-park/ marks Neighborhoods.
export const current = (path) =>
  NAV.map(([href]) => href)
    .filter((href) => (href === "/" ? path === "/" : path.startsWith(href)))
    .at(-1);

export const LOGO = `<svg width="42" height="33" viewBox="0 0 85 66" aria-hidden="true"><g stroke="#e97636" stroke-width="4"><circle cx="55" cy="25" r="14" fill="#e97636"/>${Array.from(
  { length: 8 },
  (_, i) => `<path transform="rotate(${45 * i} 55 25)" d="M55 0v7"/>`,
).join("")}</g><path d="M18 51C-2 51 0 28 15 27C18 6 46 7 49 26C70 21 75 51 58 51Z" stroke="#193e36" stroke-width="4" fill="white"/><path d="M33 37H48L37 48H45L23 66L29 53H19Z" fill="#e97636" stroke="#193e36" stroke-width="2"/></svg>`;

// Runs before first paint so a saved theme never flashes the other one.
export const THEME = `try{const t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch{}`;

export const footer = (notes) => `<div>
<p class="report"><img src="/tree.svg" width="96" height="59" alt="" loading="lazy" /><span><strong>Is a tree actually blocking your sidewalk?</strong> We only count reports. Austin 311 takes them.</span><a href="${REPORT}">Tell Austin 311 →</a></p>
<nav aria-label="Footer">
<ul><li class="label">Explore</li><li><a href="/">Today’s forecast</a></li><li><a href="/n/">Report history by neighborhood</a></li><li><a href="/wrapped/">311 Wrapped 2026</a></li></ul>
<ul><li class="label">Check our work</li><li><a href="/#scorecard">Latest report card</a></li><li><a href="/behind-the-cloud">How the forecast works</a></li><li><a href="${REPO}">Source code</a></li></ul>
<ul><li class="label">Data</li><li><a href="https://data.austintexas.gov/d/38mr-dwji">City of Austin 311 data</a></li><li><a href="/forecasts.json.gz" download>Simulated forecast archive</a></li></ul>
</nav>
<div class="notes">${notes}</div>
</div>`;

export const NOTES = `<p>Based on City of Austin 311 data. Counts include reports marked duplicate. Reporting patterns cannot establish violations, repairs or neighborhood quality. Independent project.</p>`;
