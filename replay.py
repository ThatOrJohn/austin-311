import station as s
from station import *


def scores(calls, *, challenger=False):
    result = []
    for period in ["2025", "2026", "live"]:
        rows = [
            r
            for r in calls
            if "actual" in r
            and (period == "live" if r.get("live") else r["date"].startswith(period))
        ]
        if not rows:
            continue
        y = np.array([r["actual"] for r in rows])
        v = np.array([r["counts"] for r in rows])
        obj = dict(
            period=period,
            n=len(y),
            first=rows[0]["date"],
            last=rows[-1]["date"],
            coverage=1 - v[:, -1].sum() / max(1, v.sum()),
            next=[],
            maps=[],
        )
        for prob in np.array([r["next"] for r in rows]).transpose(1, 0, 2):
            order = np.argsort(-prob, kind="stable")
            obj["next"].append(
                [
                    float((order[:, 0] == y).mean()),
                    float((order[:, :3] == y[:, None]).sum() / len(y)),
                    float(-np.log(prob[np.arange(len(y)), y].clip(1e-12)).mean()),
                ]
            )
        a, b, c, d = np.array([r["maps"] for r in rows]).transpose(1, 0, 2)[:, :, :-1]
        models = [(a, b), (c, d)]
        if challenger:
            # Keep the same weekday mean b for defining busy cells.
            p2, m2 = np.array([r["challenger"]["maps"] for r in rows]).transpose(
                1, 0, 2
            )[:, :, :-1]
            models = [(c, d), (p2, m2)]
        for name, mask in [("All", b >= 0), ("Busy", b >= 1), ("Quiet", b < 1)]:
            true = v[:, :-1][mask]
            out = dict(label=name, n=int(mask.sum()), metrics=[])
            for p, m in models:
                q = p[mask]
                bins = []
                for j in range(10):
                    sel = np.minimum(9, (q * 10).astype(int)) == j
                    if sel.any():
                        bins.append(
                            [
                                float(q[sel].mean()),
                                float((true[sel] > 0).mean()),
                                int(sel.sum()),
                            ]
                        )
                if len(q):
                    out["metrics"].append(
                        [
                            float(((q - (true > 0)) ** 2).mean()),
                            float(abs(m[mask] - true).mean()),
                            bins,
                        ]
                    )
            obj["maps"].append(out)
        result.append(obj)
    return result


if __name__ == "__main__":
    h = History(seed(), "2026-12-19")
    calls = []
    out = Path("public/replay")
    for i in range(index("2025-01-01"), index("2026-12-19")):
        if len(calls) % 7 == 0:
            h.fit(i)

        t = stamp(datetime.fromisoformat(day(i - 1)).replace(hour=ISSUE))
        r = h.predict(i, t, None, h.snapshot + "-sim-" + day(i - 1))
        r.update(h.truth(i))
        r["code"] = digest(Path("station.py").read_bytes())
        calls.append(r)
        dump(out / (day(i) + ".json"), r)
    dump(
        out / "index.json",
        dict(
            cats=s.cats,
            cells=[[*h3.cell_to_latlng(c), h3.cell_to_boundary(c), c] for c in s.grid],
            days=[
                {k: r[k] for k in ["date", "actual", "next", "issued", "at"]}
                for r in calls
            ],
        ),
    )
    dump(out / "scores.json", scores(calls))
    for r in scores(calls):
        print(r["period"], r["next"], [m[:2] for m in r["maps"][0]["metrics"]])
    archive = {p.stem: read(p) for p in sorted(out.glob("*.json"))}
    Path("public/forecasts.json.gz").write_bytes(pack(archive))
