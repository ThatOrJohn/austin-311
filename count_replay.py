"""Offline weekly count comparison. Does not write forecasts or model artifacts."""
import gzip
import json
import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor
from station import History, SPEC, seed, index

CFG = SPEC["countExperiment"]


def negative_binomial(x, y, exposure):
    # Alternating NB2 Fisher scoring and training-only moment dispersion.
    beta = np.zeros(x.shape[1])
    for _ in range(CFG["nbSteps"]):
        mu = exposure * np.exp((x @ beta).clip(-10, 10))
        alpha = max(0., (((y - mu)**2 - mu).sum() / (mu @ mu)))
        weight = 1 / (1 + alpha * mu)
        ridge = CFG["ridge"]
        beta += np.linalg.solve((x.T * (weight * mu)) @ x + ridge * np.eye(len(beta)),
                                x.T @ (weight * (y - mu)) - ridge * beta)
    return beta


def predict(h, i, stop):
    # Match History.fit's sample and holdout exactly.
    rows = np.random.default_rng(311).choice(
        np.arange(180, i - 1 - SPEC["calibrationDays"]), SPEC["sampleSize"])
    cols = np.random.default_rng(42).integers(h.count.shape[1], size=len(rows))
    x, y, base = (a[rows, cols] for a in (h.mx, h.count, h.base))
    beta = negative_binomial(x, y, base)
    tree = HistGradientBoostingRegressor(
        loss="poisson", max_iter=CFG["iterations"], max_leaf_nodes=CFG["leaves"],
        learning_rate=CFG["learningRate"], min_samples_leaf=CFG["minLeaf"],
        early_stopping=False, random_state=311)
    tree.fit(x, y / base, sample_weight=base)
    features, baseline = h.mx[i:stop], h.base[i:stop]
    rate = tree.predict(features.reshape(-1, x.shape[1])).reshape(baseline.shape)
    return baseline * np.exp(features @ beta), baseline * rate


def main():
    with gzip.open("public/forecasts.json.gz") as f:
        archive = json.load(f)
    dates = [row["date"] for row in archive["index"]["days"]]
    h = History(seed(), dates[-1])
    start, stop = index(dates[0]), index(dates[-1]) + 1
    truth = np.array([archive[d]["counts"] for d in dates])
    np.testing.assert_array_equal(h.count[start:stop], truth)
    maps = np.array([archive[d]["maps"] for d in dates])
    np.testing.assert_allclose(h.base[start:stop], maps[:, 1], atol=1e-6)
    weeks = [predict(h, i, min(i+7, stop)) for i in range(start, stop, 7)]
    predictions = [maps[:, 3], *(np.concatenate(w).round(6) for w in zip(*weeks))]
    for year in sorted(set(d[:4] for d in dates)):
        sel = np.array([d.startswith(year) for d in dates])
        busy = maps[sel, 1, :-1] >= 1
        for name, pred in zip(["v1", "NB2", "Boost"], predictions):
            err = pred[sel] - truth[sel]
            loss = abs(err[:, :-1])
            total = err.sum(axis=1)
            print(year, sel.sum(), name, *(round(float(v), 5) for v in (
                loss.mean(), loss[busy].mean(), loss[~busy].mean(),
                total.mean(), abs(total).mean())))


if __name__ == "__main__":
    main()
