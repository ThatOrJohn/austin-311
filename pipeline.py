import argparse, fcntl, time, requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry
import station as s
from station import *
from replay import scores

URL = "https://data.austintexas.gov/resource/38mr-dwji.json"
ID = "service_request_sr_number"
SEED_END = mid("2026-12-19") + 7 * 3600 + 54 * 60 + 14


def clock():
    return int(time.time())


def iso(t):
    return datetime.fromtimestamp(t, CT).strftime("%Y-%m-%dT%H:%M:%S")


def fetch(lo, hi, size=5000):
    session = requests.Session()
    session.mount(
        "https://",
        HTTPAdapter(
            max_retries=Retry(
                total=3, backoff_factor=1, status_forcelist=[429, 500, 502, 503, 504]
            )
        ),
    )
    where = f"created_date >= '{iso(lo)}' AND created_date < '{iso(hi)}'"

    def get(**params):
        res = session.get(
            URL, params={"$" + k: v for k, v in params.items()}, timeout=20
        )
        res.raise_for_status()
        return res.json()

    def check():
        return get(select="count(*) as n,max(:updated_at) as u", where=where)[0]

    before = check()
    seen = set()
    for offset in range(0, int(before["n"]), size):
        page = get(
            select=ID + ",created_date,sr_description,location,:updated_at",
            where=where,
            order="created_date," + ID,
            limit=size,
            offset=offset,
        )
        for r in page:
            if r[ID] in seen:
                raise ValueError("unstable paging")
            seen.add(r[ID])
            yield r
    if len(seen) != int(before["n"]) or before != check():
        raise RuntimeError("feed changed during paging")


def ingest(state, base, ts, source=fetch):
    hi = mid(datetime.fromtimestamp(ts, CT).date() + DAY)
    lo = state.get("water", SEED_END) - 7 * 86400
    old = state.get("reconcile", mid(START))
    stop = min(old + 14 * 86400, lo)
    staged = list(source(lo, hi)) + list(source(old, stop))
    changes = {}
    water = state.get("water", SEED_END)
    lags = []
    for r in staged:
        key = r[ID]
        t = stamp(datetime.fromisoformat(r["created_date"]))
        if t > ts:
            raise ValueError("future row")
        item = [
            t,
            r["sr_description"],
            cell(r["location"]["coordinates"]) if r.get("location") else "",
        ]
        water = max(t, water)
        prior = base.get(key)
        if prior != item:
            changes[key] = [item, r[":updated_at"]]
            if prior is None:
                lags.append(ts - t)
    state.update(water=water, reconcile=stop if stop < lo else mid(START), sync=ts)
    cross = read("crosswalk.json")
    for item, up in changes.values():
        if item[1] not in cross:
            state.setdefault("unknown", {}).setdefault(item[1], ts)
    state.setdefault("runs", []).append(
        dict(
            time=ts,
            water=water,
            total=len(staged),
            changed=len(changes),
            new=len(lags),
            lagMedianSeconds=int(np.median(lags)) if lags else None,
        )
    )
    for key, (item, up) in changes.items():
        prior = base.get(key)
        if prior:
            state.setdefault("affected", []).append(prior[0])
        state.setdefault("affected", []).append(item[0])
        state.setdefault("revisions", {}).setdefault(key, []).append([ts, up, item])
        base[key] = item
    return state["runs"][-1]


def restore(state):
    base = seed()
    for k, v in state.get("revisions", {}).items():
        base[k] = v[-1][2]
    return base


def due(ts):
    now = datetime.fromtimestamp(ts, CT)
    return str(now.date() + DAY) if now.hour >= ISSUE else None


def settle(state, rows, ts):
    s.setup()
    grid = {c: i for i, c in enumerate(s.grid)}
    for r in state.get("calls", []):
        if min(state["sync"] - r["config"][1] * 3600, state["water"]) < r["end"]:
            continue
        if (
            r.get("results")
            and "actualTypes" in r["results"][-1]["truth"]
            and not any(t < r["end"] for t in state.get("affected", []))
        ):
            continue
        events = sorted(
            (t, i, a, c) for i, (t, a, c) in rows.items() if t >= r["start"]
        )
        if not events:
            continue
        counts = np.zeros((len(grid) + 1, len(s.cats)), dtype=int)
        for t, i, a, c in events:
            if t >= r["end"]:
                break
            counts[grid.get(c, -1), s.cats.index(s.cross.get(a, "Other"))] += 1
        t, i, a, c = events[0]
        truth = dict(
            actual=s.cats.index(s.cross.get(a, "Other")),
            at=t,
            counts=counts.sum(axis=1).tolist(),
            actualTypes=ranked_type_counts(counts),
        )
        results = r.setdefault("results", [])
        if not results or results[-1]["truth"] != truth:
            result = dict(time=ts, truth=truth)
            if "maps" in r:
                result["score"] = scores([{**r, **truth, "live": True}])[0]
            results.append(result)


def public(state):
    from challenger import comparison

    calls = []
    for row in state.get("calls", []):
        r = row.copy()
        if r.get("results"):
            r.update(r["results"][-1]["truth"])
        calls.append(r)
    return dict(
        issueHour=ISSUE,
        allowHours=ALLOW,
        sync=state.get("sync"),
        water=state.get("water"),
        missed=state.get("missed", []),
        days=calls,
        scores=scores(calls),
        comparison=comparison(calls),
        byVersion={
            version: scores([r for r in calls if r["version"] == version])
            for version in sorted({r["version"] for r in calls})
        },
        run=state.get("runs", [{}])[-1],
    )


def fit(rows, d):
    h = History(rows, d)
    i = index(d)
    h.fit(i - i % 7)
    return h


def execute(state, cmd, save, freeze):
    ts = clock()
    rows = restore(state)
    if cmd in ("run", "sync"):
        report = ingest(state, rows, ts)
        print(report, flush=True)
        save(state)
    if cmd in ("run", "settle"):
        settle(state, rows, clock())
        state["affected"] = []
        save(state)
    if cmd in ("run", "forecast", "retrain"):
        d = due(clock())
        calls = state.setdefault("calls", [])
        last = calls[-1]["date"] if calls else "2026-12-19"
        today = datetime.fromtimestamp(clock(), CT).date()
        state["missed"] = [
            day(i)
            for i in range(index("2026-12-20"), index(today) + 1)
            if day(i) not in {r["date"] for r in calls}
        ]
        save(state)
        if cmd == "retrain":
            h = fit(rows, str(today + DAY))
            print("trained through", h.trained)
            return
        if d and d > last:
            if (
                clock() - state["water"] > 36 * 3600
                or clock() - state["sync"] > 6 * 3600
            ):
                raise RuntimeError("stale feed")
            h = fit(rows, d)
            snapshot = h.snapshot
            call = h.predict(index(d), clock(), state["sync"], snapshot)
            call.update(
                live=True,
                code=os.getenv("VERCEL_GIT_COMMIT_SHA")
                or digest(
                    Path("station.py").read_bytes() + Path("pipeline.py").read_bytes()
                ),
            )
            if clock() + 120 >= call["start"]:
                raise RuntimeError("too late to publish")
            saved = freeze(call)
            if saved["issued"] >= saved["start"]:
                raise RuntimeError("late call")
            calls.append(saved)
            save(state)
    return public(state)


def local(cmd):
    root = Path(os.getenv("STATE_DIR", "state"))
    root.mkdir(exist_ok=True)
    with (root / "lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        path = root / "ledger.json"

        def save(x):
            temp = root / "tmp"
            dump(temp, x)
            temp.replace(path)

        def freeze(r):
            p = root / (r["date"] + ".json")
            if not p.exists():
                with p.open("xb") as f:
                    f.write(encode(r))
            return read(p)

        state = read(path) if path.exists() else {}
        result = execute(state, cmd, save, freeze)
        if result:
            dump(root / "public.json", result)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "cmd", choices=["run", "sync", "settle", "forecast", "evaluate", "retrain"]
    )
    local(parser.parse_args().cmd)
