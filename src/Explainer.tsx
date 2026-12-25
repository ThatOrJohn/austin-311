import { useEffect, useMemo, useRef, useState } from "react";
import day from "./explainer.json";
import spec from "../model-spec.json";
import { TOKENS, knobs, layout, scenes, type Ink } from "./scenes";

const label = (options: Intl.DateTimeFormatOptions) =>
  new Date(day.date).toLocaleDateString("en-US", { timeZone: "UTC", ...options });
const weekday = label({ weekday: "long" });
const quiet = day.usual.flatMap((usual, i) => (usual < 1 ? [i] : []));
const shorter = quiet.filter((i) => day.network[i] < day.usual[i]).length;
const most = Math.max(...day.usual).toFixed(1);

const stories = {
  v1: {
    title: "How v1 works",
    steps: [
      ["Usual", `Every hexagon starts at its usual ${weekday}, the average since October 2021. The busiest gets ${most} reports. Most get almost none.`],
      ["Lately", "Next it checks what’s been coming in: the past 28 days, the past 7, the latest day and the past week next door."],
      ["Formula", `One formula trims the usual, then adds back for recent reports here and next door. The same ${knobs.v1} knobs set all ${day.usual.length} hexagons.`],
      ["Odds", "A second formula turns the same inputs into the chance of at least one report. That’s the color on the forecast map."],
    ],
  },
  hybrid: {
    title: "How the hybrid works",
    steps: [
      ["Usual", `Same start as v1. Each hexagon stands as tall as its usual ${weekday}.`],
      ["Split", `You must be this tall to ride v1. ${day.usual.length - quiet.length} hexagons usually get at least one report. The other ${quiet.length} are quiet.`],
      ["Network", `The quiet ones go through a neural network. It reads what v1 reads, but v1 has ${knobs.v1} knobs and the network has ${knobs.network.toLocaleString("en-US")}, including ${spec.countExperiment.neural.embedding} for each hexagon. ${shorter} came back shorter and ${quiet.length - shorter} taller.`],
      ["Hybrid", "v1 keeps the busy ones, and the two halves make one map. The network mostly fades the outskirts and lifts many of the quiet hexagons beside busy ones."],
    ],
  },
};

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function Explainer({ story, cells, color }: {
  story: keyof typeof stories;
  cells: unknown[];
  color: (chance: number) => string;
}) {
  const { title, steps } = stories[story];
  const { draw, ends, stills } = scenes[story];
  const canvas = useRef<HTMLCanvasElement>(null);
  const city = useMemo(() => layout(cells), [cells]);
  const clock = useRef(0),
    stop = useRef(ends.at(-1)!),
    paint = useRef((_second?: number) => {});
  const [step, show] = useState(0);
  const [playing, play] = useState(false);
  const [visible, see] = useState(false);
  const ended = clock.current >= ends.at(-1)!;

  useEffect(() => {
    const el = canvas.current!,
      c = el.getContext("2d")!;
    let ink: Ink;
    let shown = calm() ? stills[0] : 0;
    paint.current = (second = shown) => {
      shown = second;
      const { clientWidth: w, clientHeight: h } = el;
      const ratio = Math.min(2, devicePixelRatio);
      const [width, height] = [w, h].map((v) => Math.round(v * ratio));
      if (el.width !== width || el.height !== height) Object.assign(el, { width, height });
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.clearRect(0, 0, w, h);
      draw({ c, w, h, ink, city, color, font: getComputedStyle(el).fontFamily }, second);
    };
    // A canvas can't use var(), so resolve each theme color through its own style.
    const retheme = () => {
      ink = Object.fromEntries(
        TOKENS.map((name) => {
          el.style.color = `var(--${name})`;
          return [name, getComputedStyle(el).color.match(/[\d.]+/g)!.slice(0, 3).map(Number)];
        }),
      ) as Ink;
      paint.current();
    };
    retheme();
    document.fonts.ready.then(() => paint.current());
    const resize = new ResizeObserver(() => paint.current());
    resize.observe(el);
    const theme = new MutationObserver(retheme);
    theme.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    const dark = matchMedia("(prefers-color-scheme: dark)");
    dark.addEventListener("change", retheme);
    // Play once when half of the map is on screen. Offscreen, the clock stops.
    let met = calm();
    const seen = new IntersectionObserver(
      ([entry]) => {
        see(entry.isIntersecting);
        if (met || entry.intersectionRatio < 0.5) return;
        met = true;
        play(true);
      },
      { threshold: [0, 0.5] },
    );
    seen.observe(el);
    return () => {
      resize.disconnect();
      theme.disconnect();
      seen.disconnect();
      dark.removeEventListener("change", retheme);
    };
  }, [city, draw, color]);

  useEffect(() => {
    if (!playing || !visible) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      // Cap each frame so a background tab resumes where it left off.
      clock.current = Math.min(stop.current, clock.current + Math.min(now - last, 60) / 1000);
      last = now;
      paint.current(clock.current);
      if (clock.current >= stop.current) return play(false);
      show(ends.findIndex((end) => clock.current < end));
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, visible]);

  /** Play one step. With reduced motion, show its still instead. */
  function choose(i: number) {
    clock.current = ends[i - 1] ?? 0;
    stop.current = ends[i];
    show(i);
    paint.current(calm() ? stills[i] : clock.current);
    play(!calm());
  }
  function toggle() {
    if (ended) clock.current = 0;
    stop.current = ends.at(-1)!;
    play(!playing);
  }

  return (
    <figure className="explainer">
      <figcaption className="labrow">
        <div>
          <div className="label">
            Simulation · {label({ month: "short", day: "numeric", year: "numeric" })}
          </div>
          <h3>{title}</h3>
        </div>
        <button type="button" onClick={toggle}>
          {playing ? "Pause" : ended ? "Replay" : "Play"}
        </button>
      </figcaption>
      <canvas ref={canvas} role="img" aria-label={title + ", animated on a map of Austin. The steps are described below."} />
      <div className="explainerSteps" role="group" aria-label={title}>
        {steps.map(([name], i) => (
          <button
            type="button"
            key={name}
            aria-current={step === i ? "step" : undefined}
            onClick={() => choose(i)}
          >
            {name}
          </button>
        ))}
      </div>
      <ol>
        {steps.map(([name, text], i) => (
          <li key={name} className={step === i ? "now" : undefined}>
            {text}
          </li>
        ))}
      </ol>
      <small>
        {story === "hybrid" && "Orange follows v1 and green follows the network. "}
        Taller means more reports, on a square-root scale. Faded hexagons are
        below their usual count and vivid ones above it.
      </small>
    </figure>
  );
}
