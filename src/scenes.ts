import day from "./explainer.json";
import spec from "../model-spec.json";

/* The two animations on Behind the Cloud. Each scene draws one simulated day at a
   given second, so it can be paused, repeated or shown as a still. Heights and
   colors are the models' real output, exported by explainer.py. */

type RGB = [number, number, number];
type Point = [number, number];
type Box = { x: number; y: number; w: number };

export const TOKENS = ["paper", "line", "ink", "muted", "forest", "accent", "gold"] as const;
export type Ink = Record<(typeof TOKENS)[number], RGB>;
export type Stage = {
  c: CanvasRenderingContext2D;
  w: number;
  h: number;
  font: string;
  ink: Ink;
  city: City;
  /** The forecast map's palette. */
  color: (chance: number) => string;
};

const TILT = 0.48; // How far the map leans back. 1 looks straight down.
const TALL = 30; // Height of one report, in map units.
const ROWS = 8; // The network's units are stacked in columns of eight.
const { hidden, embedding } = spec.countExperiment.neural;
const INPUTS = day.weights.length;
/** Every number each model fits for its counts. The network keeps a few per cell. */
export const knobs = {
  v1: INPUTS,
  network:
    (INPUTS + embedding) * hidden[0] + hidden[0] * hidden[1] + 2 * hidden[1] + 1 +
    (day.usual.length + 1) * embedding,
};

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
// These two run over a thousand times a frame.
const mix = (a: RGB, b: RGB, p: number): RGB => [
  lerp(a[0], b[0], p), lerp(a[1], b[1], p), lerp(a[2], b[2], p),
];
const css = ([r, g, b]: RGB, alpha = 1) => `rgb(${r | 0} ${g | 0} ${b | 0} / ${alpha})`;
/** Eased progress of t through a window of time. */
const ease = (t: number, from: number, to: number) => {
  const p = clamp((t - from) / (to - from));
  return p * p * (3 - 2 * p);
};
/** Square root, so the busiest hexagon doesn't dwarf the quiet ones. */
const tall = (reports: number) => TALL * Math.sqrt(reports);

export function layout(cells) {
  const at = ([lat, lon]): Point => [lon * 864, -lat * 1000];
  const corners: Point[] = cells.flatMap((cell) => cell[2].map(at));
  const span = (axis: number) => {
    const v = corners.map((p) => p[axis]);
    return [Math.min(...v), Math.max(...v)];
  };
  const [west, east] = span(0),
    [north, south] = span(1);
  const hexes = cells.map((cell, i) => {
    const [x, y] = at(cell);
    return {
      x: x - (west + east) / 2,
      y: y - (north + south) / 2,
      ring: cell[2].map(at).map(([a, b]) => [a - x, b - y]) as Point[],
      across: (x - west) / (east - west),
      lane: (i * 5) % ROWS, // Its row through the network, the same in every frame.
      usual: day.usual[i],
      recent: [day.recent[28][i] / 28, day.recent[7][i] / 7, day.recent[1][i], day.nearby[i]],
      v1: day.v1[i],
      network: day.network[i],
      chance: day.chance[i],
      busy: day.usual[i] >= 1,
    };
  });
  return {
    // North to south, so nearer columns cover the ones behind them.
    hexes: hexes.sort((a, b) => a.y - b.y),
    busiest: hexes.reduce((a, b) => (b.usual > a.usual ? b : a)),
    eastmost: hexes.reduce((a, b) => (b.x > a.x ? b : a)),
    width: east - west,
    depth: south - north,
  };
}
type City = ReturnType<typeof layout>;
type Hex = City["hexes"][number];

/** Place the map. `lean` goes from 0, seen from above, to 1, tilted back.
    `room` goes from 0 to 1 to clear the top of the stage for a model. */
function camera({ w, h, city }: Stage, lean: number, room: number) {
  const wide = (w - 16) / city.width,
    share = h * lerp(0.66, 0.56, room);
  const near = Math.min(wide, share / (city.depth * TILT));
  // A narrow stage has height to spare, so lean back less.
  const back = Math.min(0.62, share / (city.depth * near));
  const zoom = lerp(Math.min(wide, (h - 20) / city.depth), near, lean),
    tilt = lerp(1, back, lean),
    middle = h * lerp(0.5, lerp(0.58, 0.69, room), lean);
  return {
    zoom,
    tilt,
    at: (hex: Hex): Point => [w / 2 + hex.x * zoom, middle + hex.y * zoom * tilt],
  };
}
type Camera = ReturnType<typeof camera>;

/** One hexagonal column, from `base` to `top` pixels above the ground. */
function column(
  { c, ink }: Stage,
  { zoom, tilt }: Camera,
  hex: Hex,
  [x, y]: Point,
  top: number,
  color: RGB,
  { base = 0, size = 1, lid = true } = {},
) {
  const ring = hex.ring.map(([a, b]) => [x + a * zoom * size, y + b * zoom * tilt * size]);
  if (top - base > 0.3)
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length];
      if (bx <= ax) return; // Faces away from us.
      // Light comes from the east, so western faces are darkest.
      const shade = 0.27 + (0.14 * (by - ay)) / Math.hypot(bx - ax, by - ay);
      c.fillStyle = css(mix(color, [10, 28, 26], shade));
      c.beginPath();
      c.moveTo(ax, ay - base);
      c.lineTo(bx, by - base);
      c.lineTo(bx, by - top);
      c.lineTo(ax, ay - top);
      c.fill();
    });
  if (!lid) return;
  c.beginPath();
  ring.forEach(([a, b]) => c.lineTo(a, b - top));
  c.closePath();
  c.fillStyle = css(color);
  c.fill();
  c.strokeStyle = css(ink.paper);
  c.lineWidth = 0.8;
  c.stroke();
}

function write(
  { c, font, ink }: Stage,
  words: string,
  x: number,
  y: number,
  { size = 13, align = "center" as CanvasTextAlign, alpha = 1 } = {},
) {
  c.font = `700 ${size}px ${font}`;
  c.textAlign = align;
  c.textBaseline = "middle";
  // A paper outline keeps the words readable over the map.
  c.lineJoin = "round";
  c.lineWidth = 4;
  c.strokeStyle = css(ink.paper, alpha);
  c.strokeText(words, x, y);
  c.fillStyle = css(ink.ink, alpha);
  c.fillText(words, x, y);
}

/** Both scenes open alike. The map leans back, then its columns rise. */
const leaning = (t: number) => ease(t, 0.5, 2.2);
const risen = (hex: Hex, t: number) => {
  const wait = 0.7 + Math.hypot(hex.x, hex.y) / 260;
  return ease(t, wait, wait + 1.2);
};
const sand = ({ ink }: Stage) => mix(ink.line, ink.muted, 0.2);
/** A model's color, faded where it forecasts less than usual and vivid where more. */
const tint = ({ ink }: Stage, hue: RGB, reports: number, usual: number) =>
  mix(ink.paper, hue, Math.min(1, 0.16 + (0.6 * reports) / usual));

/** Count floating over the busiest column. */
function tally(stage: Stage, view: Camera, reports: number, alpha: number) {
  const [x, y] = view.at(stage.city.busiest);
  if (alpha) write(stage, reports.toFixed(1) + " reports", x, y - tall(reports) * view.zoom - 18, { alpha });
}

/** A box centered at the top of the stage. */
const header = ({ w, h }: Stage, wide: number): Box => ({ x: (w - wide) / 2, y: h * 0.018, w: wide });
/** Run `draw` in a box's own coordinates, 300 units wide. */
function inside({ c }: Stage, box: Box, alpha: number, draw: () => void) {
  c.save();
  c.globalAlpha = alpha;
  c.translate(box.x, box.y);
  c.scale(box.w / 300, box.w / 300);
  draw();
  c.restore();
}

function shell({ c, ink }: Stage, path: Path2D) {
  c.fillStyle = css(mix(ink.paper, ink.line, 0.24));
  c.fill(path);
  c.strokeStyle = css(ink.ink);
  c.lineWidth = 2.4;
  c.lineJoin = "round";
  c.stroke(path);
}

/* ---------- v1 ---------- */

// Mixing board order: label, position in the fitted weights, second it lights up.
const BOARD: [string, number, number][] = [
  ["base", 0, 4.9],
  ["usual", 1, 4.9],
  ["28 days", 4, 5.4],
  ["7 days", 3, 6.9],
  ["trend", 6, 6.9],
  ["1 day", 2, 8.4],
  ["nearby", 5, 9.9],
];

/** v1's fitted weights as sliders. The middle line is zero. */
function board(stage: Stage, box: Box, t: number, alpha: number) {
  const { c, ink } = stage;
  inside(stage, box, alpha, () => {
    const path = new Path2D();
    path.roundRect(2, 2, 296, 118, 9);
    shell(stage, path);
    c.strokeStyle = css(ink.muted, 0.45);
    c.lineWidth = 1;
    c.setLineDash([3, 3]);
    c.beginPath();
    c.moveTo(12, 51);
    c.lineTo(288, 51);
    c.stroke();
    c.setLineDash([]);
    BOARD.forEach(([name, weight, on], i) => {
      const x = 27 + i * 41,
        lit = ease(t, on, on + 0.3),
        set = ease(t, 12.2 + i * 0.12, 13 + i * 0.12);
      const y = 51 - (day.weights[weight] / 0.65) * 34 * set;
      const big = 1 + 0.4 * lit * (1 - ease(t, on + 1.2, on + 1.5));
      c.strokeStyle = css(ink.muted, 0.6);
      c.lineWidth = 2.5;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(x, 13);
      c.lineTo(x, 89);
      c.stroke();
      c.fillStyle = css(mix(mix(ink.line, ink.gold, lit), ink.accent, set));
      c.strokeStyle = css(ink.ink);
      c.lineWidth = 1.6;
      c.beginPath();
      c.roundRect(x - 12 * big, y - 5.5 * big, 24 * big, 11 * big, 3);
      c.fill();
      c.stroke();
      c.font = `700 9.8px ${stage.font}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillStyle = css(ink.ink, lerp(0.55, 1, lit));
      c.fillText(name, x, 105);
    });
  });
}

function drawV1(stage: Stage, t: number) {
  const { c, w, h, ink, city } = stage;
  const flat = ease(t, 18.9, 20.7);
  const room = ease(t, 4.4, 5.4) * (1 - ease(t, 18.5, 19.7));
  const view = camera(stage, leaning(t) * (1 - flat), room);
  // The formula crosses the city from west to east.
  const start = 13.9,
    crossing = 2.9;
  const swept = ({ across }: Hex) => ease(t, start + across * crossing, start + across * crossing + 0.5);
  const beats = BOARD.filter(([, w]) => w >= 2 && w <= 5).map(([, , on]) => on);
  const height = (hex: Hex) => {
    const now = beats.reduce((v, on, i) => lerp(v, hex.recent[i], ease(t, on, on + 0.7)), hex.usual);
    return lerp(lerp(now, hex.usual, ease(t, 11.5, 12.3)), hex.v1, swept(hex));
  };
  for (const hex of city.hexes) {
    const count = mix(sand(stage), tint(stage, ink.accent, hex.v1, hex.usual), swept(hex));
    const chance = stage.color(hex.chance).match(/\w\w/g)!.map((v) => parseInt(v, 16)) as RGB;
    column(
      stage, view, hex, view.at(hex),
      tall(height(hex)) * view.zoom * risen(hex, t) * (1 - flat),
      mix(count, chance, flat),
    );
  }
  const box = header(stage, Math.min(330, w - 20));
  const scan = (t - start) / crossing;
  const glow = ease(scan, -0.06, 0.02) * (1 - ease(scan, 1, 1.08));
  if (glow) {
    const x = w / 2 + (clamp(scan) - 0.5) * city.width * view.zoom;
    c.strokeStyle = css(ink.accent, glow);
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(x, box.y + box.w * 0.41);
    c.lineTo(x, h - 4);
    c.stroke();
  }
  if (room) board(stage, box, t, room);
  tally(stage, view, height(city.busiest), ease(t, 2.4, 2.9) * (1 - ease(t, 18.5, 18.9)));
}

/* ---------- Hybrid ---------- */

const CLOUD =
  "M42 124C-6 124-8 70 30 66C30 26 82 12 106 38C124 2 188 4 200 40C236 22 276 40 272 72C312 78 306 124 264 124Z";
const FIRST_ROW = 47,
  PITCH = 9.4;

/** The network inside a cloud, with one light per input and unit. */
function network(stage: Stage, box: Box, t: number, alpha: number) {
  const { c, ink } = stage;
  const layer = (units: number, x: number) => {
    const deep = units % ROWS ? units : ROWS; // Inputs and output get one column.
    return Array.from({ length: units }, (_, i): Point => [
      x + Math.floor(i / deep) * PITCH,
      FIRST_ROW + (((i % deep) + 0.5) * ROWS * PITCH) / deep,
    ]);
  };
  const layers = [
    layer(INPUTS + embedding, 34),
    layer(hidden[0], 82),
    layer(hidden[1], 192),
    layer(1, 262),
  ];
  inside(stage, box, alpha, () => {
    shell(stage, new Path2D(CLOUD));
    c.strokeStyle = css(ink.muted, 0.22);
    c.lineWidth = 0.7;
    c.beginPath();
    layers.slice(1).forEach((next, i) => {
      // Join the facing columns. Every line would be a solid block.
      for (const a of i ? layers[i].slice(-ROWS) : layers[i])
        for (const b of next.slice(0, ROWS)) {
          c.moveTo(...a);
          c.lineTo(...b);
        }
    });
    c.stroke();
    layers.flat().forEach(([x, y], i) => {
      const own = i >= INPUTS && i < INPUTS + embedding;
      const glow = own ? 0 : Math.max(0, Math.sin(t * 5 + i * 2.4)) ** 2;
      c.fillStyle = css(own ? ink.gold : mix(mix(ink.line, ink.muted, 0.35), ink.forest, glow));
      c.beginPath();
      c.arc(x, y, 2.7 + glow * 0.8, 0, 7);
      c.fill();
    });
  });
}

/** Out to the left, through the network, home from the right. */
function flight(u: number, home: Point, left: number, right: number, y: number): Point {
  const curve = (p: number, a: Point, b: Point, d: Point, e: Point) =>
    [0, 1].map(
      (k) => (1 - p) ** 3 * a[k] + 3 * (1 - p) ** 2 * p * b[k] + 3 * (1 - p) * p * p * d[k] + p ** 3 * e[k],
    ) as Point;
  const swing = Math.min(170, left + 40);
  if (u < 0.4) return curve((u / 0.4) ** 1.5, home, [home[0], home[1] - 110], [left - swing, y], [left, y]);
  if (u > 0.6) return curve(1 - ((1 - u) / 0.4) ** 1.5, [right, y], [right + swing, y], [home[0], home[1] - 110], home);
  return [lerp(left, right, (u - 0.4) / 0.2), y];
}

function drawHybrid(stage: Stage, t: number) {
  const { c, w, ink, city } = stage;
  const room = ease(t, 9.6, 10.6) * (1 - ease(t, 18.8, 20));
  const view = camera(stage, leaning(t), room);
  const { zoom, tilt } = view;
  // The bar comes down from above the busiest column and stops at one report.
  const bar = lerp(6.5, 1, 1 - (1 - clamp((t - 4.9) / 2.3)) ** 2) * TALL * zoom;
  const barred = ease(t, 4.7, 5.2) * (1 - ease(t, 9.4, 10));
  const flock: [Hex, Point, number][] = [];
  const over: (() => void)[] = [];

  for (const hex of city.hexes) {
    const at = view.at(hex);
    const gone = clamp((t - 10.5 - hex.across * 4.5) / 2.8);
    if (!hex.busy && gone > 0 && gone < 1) {
      flock.push([hex, at, gone]);
      column(stage, view, hex, at, 0, mix(ink.paper, ink.line, 0.28));
      continue;
    }
    const now = hex.busy
      ? lerp(hex.usual, hex.v1, ease(t, 19.6, 20.8))
      : gone ? hex.network : hex.usual;
    const top = tall(now) * zoom * risen(hex, t);
    // Columns turn orange as the bar passes them. The rest turn green once it stops.
    const sorted = Math.max(ease(t, 7.1, 7.7), hex.busy ? ease(top - bar, 0, 8) : 0);
    const color = mix(
      sand(stage),
      tint(stage, hex.busy ? ink.accent : ink.forest, now, hex.usual),
      sorted,
    );
    const through = barred > 0 && top > bar;
    column(stage, view, hex, at, through ? bar : top, color, { lid: !through });
    if (through)
      over.push(() => {
        column(stage, view, hex, at, top, color, { base: bar });
        // Trace where the bar meets the front of the column.
        const front = hex.ring
          .map(([a, b]) => [at[0] + a * zoom, at[1] + b * zoom * tilt - bar])
          .sort((a, b) => b[1] - a[1])
          .slice(0, 4)
          .sort((a, b) => a[0] - b[0]);
        c.strokeStyle = css(ink.gold, barred);
        c.lineWidth = 2;
        c.beginPath();
        front.forEach(([a, b]) => c.lineTo(a, b));
        c.stroke();
      });
  }
  if (barred) {
    const sheet = new Path2D();
    for (const hex of city.hexes) {
      const [x, y] = view.at(hex);
      hex.ring.forEach(([a, b], i) =>
        sheet[i ? "lineTo" : "moveTo"](x + a * zoom, y + b * zoom * tilt - bar),
      );
      sheet.closePath();
    }
    // Clear once everything is sorted, so the two colors read true.
    c.fillStyle = css(ink.gold, lerp(0.28, 0.07, ease(t, 7.3, 8.1)) * barred);
    c.fill(sheet);
    c.strokeStyle = css(ink.gold, 0.6 * barred);
    c.lineWidth = 0.7;
    c.stroke(sheet);
    over.forEach((draw) => draw());
    const [x, y] = view.at(city.eastmost);
    write(stage, "1 report", Math.min(w - 4, x + 16 * zoom), y - bar - 14 * zoom - 6, {
      align: "right",
      alpha: ease(t, 6.8, 7.3) * barred,
    });
  }

  tally(stage, view, lerp(city.busiest.usual, city.busiest.v1, ease(t, 19.6, 20.8)), ease(t, 2.4, 2.9) * (1 - room));
  if (!room) return;
  const box = header(stage, Math.min(330, w - 84));
  network(stage, box, t, room);
  for (const [hex, home, u] of flock) {
    const row = FIRST_ROW + (hex.lane + 0.5) * PITCH;
    const now = lerp(hex.usual, hex.network, ease(u, 0.42, 0.6));
    // Shrink to a signal inside the network.
    const size = lerp(1, 0.42, ease(u, 0.2, 0.4) * (1 - ease(u, 0.6, 0.8)));
    column(
      stage, view, hex,
      flight(u, home, box.x + 8, box.x + box.w - 8, box.y + (row * box.w) / 300),
      tall(now) * zoom * size,
      tint(stage, ink.forest, now, hex.usual),
      { size },
    );
  }
}

/* Seconds when each step ends, and the moment that sums it up as a still. */
export const scenes = {
  v1: { draw: drawV1, ends: [4.5, 11.4, 18.5, 23], stills: [4.4, 7.9, 15.4, 23] },
  hybrid: { draw: drawHybrid, ends: [4.5, 9.5, 18.8, 23], stills: [4.4, 9, 14.2, 23] },
};
