import React, { useEffect, useRef, useState } from "react";
import { Icon } from "./Shell";

type Day = {
  date: string;
  count: number;
  expected: number;
  lead: string;
  high: number;
};
function today() {
  return new Date().toLocaleDateString("sv-SE", {
    timeZone: "America/Chicago",
  });
}
// Stable pairings across devices. Avoid ties and repeated dates.
function draw(deck: Day[], date: string) {
  let seed = Date.parse(date) / 86400000;
  const pool = [...deck];
  function take() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return pool.splice(Math.floor((seed / 4294967296) * pool.length), 1)[0];
  }
  return Array.from({ length: 5 }, () => {
    const a = take();
    let b = take();
    while (a.count === b.count || a.expected === b.expected) b = take();
    return [a, b];
  });
}
const commentary: Record<string, string> = {
  "Traffic signals": "A big day for red lights. Green declined to comment.",
  "Parking enforcement": "Everyone was just running in for a second.",
  Signs: "The writing was on the pole.",
  Potholes: "A banner day for the suspension industry.",
  "Trees & mowing": "The grass has retained a lawyer.",
  Obstructions: "Something came up. And stayed there.",
  "Street debris": "Free stuff on the road. Pickup only.",
};
function streak(date: string) {
  let count = 0;
  for (let day = Date.parse(date); ; day -= 86400000) {
    const key = "rumble-v1-" + new Date(day).toISOString().slice(0, 10);
    if (JSON.parse(localStorage.getItem(key) || "[]").length !== 5)
      return count;
    count++;
  }
}
const verdicts = [
  "We’re sending a crew to locate your score.",
  "One hit. Technically a parade of one.",
  "Two right. Both will be studied by committee.",
  "A majority! You’ve passed your first ordinance.",
  "One short of a clean sweep. The street sweeper missed a spot.",
  "Perfect. The cloud has requested a recount.",
];
export function Rumble({ format }) {
  const [date, setDate] = useState(today);
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!modal.current?.open) setDate(today());
    }, 15000);
    return () => clearInterval(timer);
  }, []);
  return <Game key={date} {...{ date, modal, format }} />;
}
function Game({ date, modal, format }) {
  const key = "rumble-v1-" + date;
  const [answers, save] = useState<number[]>(() =>
    JSON.parse(localStorage.getItem(key) || "[]"),
  );
  const [round, setRound] = useState(answers.length);
  const [pairs, deal] = useState<Day[][]>([]);
  const [failed, fail] = useState(false);
  const [copied, copy] = useState("");
  async function open() {
    modal.current.showModal();
    if (pairs.length) return;
    fail(false);
    try {
      const response = await fetch("/replay/deck.json");
      deal(draw(await response.json(), date));
    } catch {
      fail(true);
    }
  }
  const winners = pairs.map(([a, b]) => Number(b.count > a.count));
  const hits = answers.map((a, i) => a === winners[i]);
  const score = hits.filter(Boolean).length;
  const cloud = pairs.filter(
    ([a, b], i) => winners[i] === Number(b.expected > a.expected),
  ).length;
  const pair = pairs[round],
    revealed = round < answers.length;
  const winner = pair?.[winners[round]];
  async function share() {
    const result = [
      "Grumble Rumble · " + date,
      hits.map((h) => (h ? "🟩" : "🟧")).join(""),
      "Me " + score + "/5 · Cloud " + cloud + "/5",
      location.origin + "/?game=rumble",
    ].join("\n");
    try {
      await navigator.clipboard.writeText(result);
      copy("Score copied!");
    } catch {
      copy(result);
    }
  }
  useEffect(() => {
    if (new URLSearchParams(location.search).get("game") === "rumble") open();
  }, []);
  return (
    <>
      <button className="rumble" onClick={open}>
        <img src="/cone.svg" width="128" height="104" alt="" />
        <span>
          <small>Daily game · 5 rounds</small>
          <strong>Grumble Rumble</strong>
        </span>
        <span className="pitch">
          Two days in Austin. Which got more 311 reports?
          <br />
          Beat the cloud and earn absolutely no money.
        </span>
        <b>
          {answers.length === 5
            ? "See score"
            : answers.length
              ? "Resume"
              : "Play today"}{" "}
          →
        </b>
      </button>
      <dialog ref={modal} className="ring" aria-label="Grumble Rumble">
        <button
          className="exit"
          onClick={() => modal.current.close()}
          aria-label="Close game"
        >
          <Icon name="close" />
        </button>
        <img src="/cone.svg" width="94" alt="" />
        <div className="label">Grumble Rumble · {format(date)}</div>
        <div aria-live="polite">
          {failed ? (
            <button onClick={open}>Couldn’t load the game. Retry</button>
          ) : !pairs.length ? (
            <p>Warming up the cone…</p>
          ) : (
            <>
              <div className="dots">
                {winners.map((_, i) => (
                  <span key={i} data-hit={hits[i]}>
                    {i >= answers.length ? i + 1 : hits[i] ? "✓" : "×"}
                  </span>
                ))}
              </div>
              {pair ? (
                <>
                  <h2>Which day got more reports?</h2>
                  <p>
                    Actual 311 reports · Transportation & public works
                  </p>
                  <div className="match">
                    {pair.map((d, i) => (
                      <button
                        key={d.date}
                        disabled={revealed}
                        data-win={revealed && i === winners[round]}
                        onClick={() => {
                          const next = [...answers, i];
                          save(next);
                          localStorage.setItem(key, JSON.stringify(next));
                        }}
                      >
                        {format(d.date)}
                        <strong>{revealed ? d.count : "?"}</strong>
                        {revealed && answers[round] === i ? "Your pick · " : ""}
                        {d.expected} forecast
                        <span>
                          {d.lead} · {d.high}
                        </span>
                      </button>
                    ))}
                  </div>
                  {revealed ? (
                    <>
                      <p>
                        <b>
                          {hits[round] ? "You called it!" : "Ouch. Cone down."}
                        </b>{" "}
                        {commentary[winner.lead] ||
                          "The busier day won by " +
                            Math.abs(pair[0].count - pair[1].count) +
                            " reports."}{" "}
                        The cloud{" "}
                        {Number(pair[1].expected > pair[0].expected) ===
                        winners[round]
                          ? "got it right."
                          : "blew it."}
                      </p>
                      <button
                        className="go"
                        onClick={() => setRound(round + 1)}
                      >
                        {round === 4 ? "See results" : "Next round"} →
                      </button>
                    </>
                  ) : (
                    <p>
                      Your clue is each day’s most reported category and its
                      actual count. The cloud picks the higher forecast.
                    </p>
                  )}
                </>
              ) : (
                <>
                  <h2>
                    You {score} · Cloud {cloud}
                  </h2>
                  <p>{verdicts[score]}</p>
                  <p>
                    <b>{streak(date)}-day playing streak</b>
                  </p>
                  <button className="go" onClick={share}>
                    Copy score & challenge link
                  </button>
                  <p style={{ whiteSpace: "pre-wrap" }}>{copied}</p>
                  <p>New rounds at midnight in Austin. Saved on this device.</p>
                </>
              )}
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
