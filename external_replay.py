"""Offline comparison of external adjustments to the published replay."""
import gzip
import json
from pathlib import Path

import numpy as np

from replay import scores
from station import glm, logit, sigmoid, soft

# UT regular-season home dates. Exclude postseason and all game outcomes.
HOME = set("""
2025-09-06 2025-09-13 2025-09-20 2025-11-01 2025-11-22 2025-11-28
2026-09-05 2026-09-12 2026-09-19 2026-10-17 2026-10-24 2026-10-31 2026-11-21
""".split())


def load(path):
    return json.loads(gzip.decompress(Path(path).read_bytes()))


def standardize(x, train):
    # Missing observation blocks get the training mean (zero adjustment).
    mu = np.nanmean(x[train], axis=0)
    sd = np.nanstd(x[train], axis=0)
    return np.nan_to_num((x - mu) / np.maximum(sd, 1e-6)).clip(-4, 4)


def features(calls, cells, snapshot, train):
    days = [r["date"] for r in calls]
    shape = (len(days), len(cells))
    near = np.array([np.hypot(111*(lat-30.284), 96*(lon+97.733)) <= 3
                     for lat, lon, *_ in cells])
    game = np.array([d in HOME for d in days])
    roads = np.log1p([snapshot["roads"][cell[3]] for cell in cells])
    roads = standardize(roads, slice(None))
    weather = np.full((len(days), 6), np.nan)
    for i, d in enumerate(days):
        values = snapshot["weather"][d]
        weather[i, :len(values)] = values
    weather[:, [1, 4]] = np.log1p(weather[:, [1, 4]])
    weather = standardize(weather, train)
    return {
        "forecast": np.broadcast_to(weather[:, None, :3], shape + (3,)),
        "recent": np.broadcast_to(weather[:, None, 3:], shape + (3,)),
        "roads": np.broadcast_to(roads, shape + (2,)),
        "games": (game[:, None] & near)[..., None].astype(float),
    }, weather, game, near


def adjust_map(x, counts, p, mean, train, test):
    design = x[train].reshape(-1, x.shape[-1])
    def predict(base, y, binary):
        beta = glm(design, y[train].ravel(), base[train].ravel(), binary)
        z = base[test] + x[test] @ beta
        return sigmoid(z) if binary else np.exp(z)
    return (predict(logit(p.clip(1e-7, 1-1e-7)), counts > 0, True),
            predict(np.log(mean.clip(1e-7)), counts, False))


def adjust_category(x, calls, train, test):
    base = np.log([c["next"][0] for c in calls])
    target = np.eye(base.shape[1])[[c["actual"] for c in calls]]
    b = np.zeros((x.shape[1], base.shape[1]))
    for _ in range(100):
        error = soft(base[train] + x[train] @ b) - target[train]
        b -= .45 * (x[train].T @ error + 20 * b) / train.sum()
    return soft(base[test] + x[test] @ b)


def weekly_interval(delta):
    """Paired differences, resampling consecutive seven-day blocks together."""
    starts = np.arange(0, len(delta), 7)
    sums = np.add.reduceat(delta, starts)
    sizes = np.diff(np.append(starts, len(delta)))
    sample = np.random.default_rng(311).integers(len(starts), size=(5000, len(starts)))
    return np.quantile(sums[sample].sum(1) / sizes[sample].sum(1), [.025, .975])


def run():
    data = load("public/forecasts.json.gz")
    calls = [data[d] for d in sorted(data) if d.startswith("20")]
    # Keep Dec 31 out of training for the Jan 1 issue, including midnight winners.
    test = np.array([c["date"].startswith("2026") for c in calls])
    cutoff = calls[list(test).index(True)]["cutoff"]
    train = np.array([c["end"] <= cutoff and c["at"] < cutoff for c in calls])
    rows = [c for c, use in zip(calls, test) if use]
    groups, weather, game, near = features(calls, data["index"]["cells"],
                                          load("docs/external.json.gz"), train)
    counts = np.array([c["counts"][:-1] for c in calls])
    _, _, p, mean = np.array([c["maps"] for c in calls]).transpose(1, 0, 2)[:, :, :-1]
    local = game[test, None] & near
    print(f"{train.sum()} training days, {test.sum()} evaluation days, {local.sum()} game cell-days")
    print("Map        All Brier/MAE/ECE       Busy Brier/MAE/ECE      Quiet Brier/MAE/ECE     DKR game MAE")
    for name, x in [("current", None), ("constant", np.ones((*p.shape, 1))),
                    *groups.items(),
                    ("roads+GFS", np.concatenate([groups["roads"], groups["forecast"]], axis=2)),
                    ("combined", np.concatenate(list(groups.values()), axis=2))]:
        if name not in ("current", "constant", "games"):
            x = np.concatenate([np.ones((*p.shape, 1)), x], axis=2)
        prob, rate = (p[test], mean[test]) if x is None else adjust_map(x, counts, p, mean, train, test)
        modified = [dict(c, maps=c["maps"][:2] + [np.append(q, c["maps"][2][-1]),
                                                   np.append(m, c["maps"][3][-1])])
                    for c, q, m in zip(rows, prob, rate)]
        metrics = []
        for group in scores(modified)[0]["maps"]:
            brier, mae, bins = group["metrics"][1]
            ece = sum(abs(a-b)*n for a, b, n in bins) / group["n"]
            metrics.append(f"{brier:.5f} {mae:.5f} {ece:.5f}")
        print(f"{name:10}", " ".join(metrics), f"{abs(rate-counts[test])[local].mean():.3f}")
        print(f"  Mean mapped reports/day {rate.sum(axis=1).mean():.2f} vs observed {counts[test].sum(axis=1).mean():.2f}")
        if x is not None:
            observed = counts[test]
            for label, diff in [
                ("Brier", (prob - (observed > 0))**2 - (p[test] - (observed > 0))**2),
                ("MAE", abs(rate - observed) - abs(mean[test] - observed)),
            ]:
                low, high = weekly_interval(diff.mean(axis=1))
                print(f"  {label} change {diff.mean():+.6f}  weekly 95% interval [{low:+.6f}, {high:+.6f}]")

    print("Category   Top 1   Top 3   Log loss")
    for name, x in [("current", None), ("forecast", weather[:, :3]), ("recent", weather[:, 3:]),
                    ("games", game[:, None]), ("combined", np.column_stack([weather, game]))]:
        probs = [c["next"][0] for c in rows] if x is None else adjust_category(x, calls, train, test)
        result = scores([dict(c, next=[q]) for c, q in zip(rows, probs)])[0]["next"][0]
        print(f"{name:10}", " ".join(f"{v:.5f}" for v in result))


if __name__ == "__main__":
    run()
