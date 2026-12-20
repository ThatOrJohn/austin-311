"""Fixed-window, prospective quiet-cell count comparison."""
import time

import numpy as np

import station as s
from station import SPEC

CFG = SPEC["countExperiment"]
VERSION = "quiet-neural-v1"
FIRST = "2026-12-21"
LAST = s.day(s.index(FIRST) + 89)
INDEX = f"hybrid/{VERSION}/pairs.gz"
REPORT = f"hybrid/{VERSION}/report.gz"


def sample(h, i):
    # Match History.fit's sample and holdout exactly.
    rows = np.random.default_rng(311).choice(
        np.arange(180, i - 1 - SPEC["calibrationDays"]), SPEC["sampleSize"])
    cols = np.random.default_rng(42).integers(h.count.shape[1], size=len(rows))
    x, y, base = (a[rows, cols] for a in (h.mx, h.count, h.base))
    return x, y, base, cols


def neural_count(x, y, base, cols, features, baseline):
    """Learn a log adjustment to weekday exposure with minibatch Adam."""
    cfg = CFG["neural"]
    rng = np.random.default_rng(cfg["seed"])
    cells, dim = baseline.shape[1], cfg["embedding"]
    a, b = cfg["hidden"]
    # The intercept column supplies the first bias. Start at the weekday mean.
    embedding = rng.normal(0, .01, (cells, dim))
    width = x.shape[1] + dim
    w1 = rng.normal(0, np.sqrt(2 / width), (width, a))
    w2 = rng.normal(0, np.sqrt(2 / a), (a, b))
    bias = np.zeros(b)
    out = np.zeros(b)
    intercept = np.zeros(1)
    params = [embedding, w1, w2, bias, out, intercept]
    m, v = [[np.zeros_like(p) for p in params] for _ in range(2)]

    def forward(inputs, ids):
        z = np.column_stack((inputs, embedding[ids]))
        h = np.maximum(z @ w1, 0)
        k = np.maximum(h @ w2 + bias, 0)
        return z, h, k, np.exp(k @ out + intercept)

    step = 0
    for _ in range(cfg["epochs"]):
        order = rng.permutation(len(y))
        for start in range(0, len(y), cfg["batchSize"]):
            ix = order[start:start + cfg["batchSize"]]
            ids = cols[ix]
            z, h, k, rate = forward(x[ix], ids)
            # Poisson negative log likelihood differentiated by log mean.
            delta = (base[ix] * rate - y[ix]) / len(ix)
            dk = (delta[:, None] * out) * (k > 0)
            dh = (dk @ w2.T) * (h > 0)
            de = np.zeros_like(embedding)
            np.add.at(de, ids, dh @ w1[-dim:].T)
            grads = [de, z.T @ dh, h.T @ dk, dk.sum(0), k.T @ delta, delta.sum()]
            step += 1
            for p, first, second, grad in zip(params, m, v, grads):
                first[:] = .9 * first + .1 * grad
                second[:] = .999 * second + .001 * grad**2
                p -= cfg["learningRate"] * (first / (1 - .9**step)) / (
                    np.sqrt(second / (1 - .999**step)) + 1e-8)

    ids = np.tile(np.arange(cells), len(features))
    rate = forward(features.reshape(len(ids), -1), ids)[-1]
    return baseline * rate.reshape(baseline.shape)


def combine(weekday, v1, neural):
    result = np.array(v1, dtype=float)
    quiet = np.asarray(weekday)[..., :-1] < 1
    result[..., :-1] = np.where(quiet, neural[..., :-1], result[..., :-1])
    return result


def predict(state, call):
    rows = s.seed()
    for key, changes in state.get("revisions", {}).items():
        for ts, _, item in reversed(changes):
            if ts <= call["sync"]:
                rows[key] = item
                break
    d = call["date"]
    h = s.History(rows, d)
    i = s.index(d)
    anchor = i - i % 7
    if h.snapshot != call["snapshot"] or s.day(anchor - 2) != call["trained"]:
        raise ValueError("Hybrid inputs differ from issued v1")
    rate = neural_count(*sample(h, anchor), h.mx[i:i+1], h.base[i:i+1])
    counts = combine(call["maps"][1], call["maps"][3], rate[0].round(6))
    if not np.isfinite(counts).all() or (counts < 0).any():
        raise ValueError("Invalid hybrid counts")
    return counts.tolist()


def update(state, get, put):
    pairs = get(INDEX) or {}
    for call in reversed(state.get("calls", [])):
        d = call["date"]
        if not FIRST <= d <= LAST or d in pairs or call["version"] != "v1":
            continue
        key = f"hybrid/{VERSION}/{d}.gz"
        pair = get(key)
        identity = dict(date=d, version=VERSION, snapshot=call["snapshot"],
                        baselineIssued=call["issued"], trained=call["trained"],
                        baselineHash=s.digest(s.encode(call["maps"])))
        if pair is None:
            if time.time() + 120 >= call["start"]:
                continue
            counts = predict(state, call)
            issued = int(time.time())
            if issued + 120 >= call["start"]:
                continue
            pair = dict(identity, issued=issued, counts=counts, settings=CFG["neural"])
            put(key, pair)
        if (any(pair[k] != v for k, v in identity.items())
                or not call["issued"] <= pair["issued"] < call["start"] - 120):
            raise ValueError("Invalid hybrid pair")
        pairs[d] = pair
        put(INDEX, pairs, True)
    put(REPORT, report(state, pairs), True)


def report(state, pairs):
    pending, daily, errors, busy = [], [], [], []
    for call in state.get("calls", []):
        d = call["date"]
        if d not in pairs or call["version"] != "v1":
            continue
        if not call.get("results"):
            pending.append(d)
            continue
        truth = call["results"][-1]["truth"]["counts"]
        err = np.array([call["maps"][3], pairs[d]["counts"]]) - truth
        errors.append(err)
        busy.append(np.array(call["maps"][1][:-1]) >= 1)
        quiet = np.abs(err[:, :-1][:, ~busy[-1]])
        daily.append(dict(date=d, cellMAE=np.abs(err[:, :-1]).mean(1).tolist(),
                          quietCells=quiet.shape[1], quietAbsError=quiet.sum(1).tolist(),
                          cityMAE=np.abs(err.sum(1)).tolist()))

    def metrics(err):
        mapped = np.abs(err[:, :-1])
        mask = np.array(busy)
        city = err.sum(1)
        return dict(cellMAE=float(mapped.mean()),
                    quietMAE=float(mapped[~mask].mean()) if (~mask).any() else None,
                    busyMAE=float(mapped[mask].mean()) if mask.any() else None,
                    cityMAE=float(np.abs(city).mean()), cityBias=float(city.mean()))

    now = int(time.time())
    missed = [s.day(i) for i in range(s.index(FIRST), s.index(LAST)+1)
              if s.mid(s.day(i)) <= now and s.day(i) not in pairs]
    return dict(version=VERSION, first=FIRST, last=LAST, asOf=now,
                settled=len(daily), pending=pending, missed=missed,
                v1=metrics(np.array(errors)[:, 0]) if daily else None,
                hybrid=metrics(np.array(errors)[:, 1]) if daily else None,
                dailyOrder=["v1", "hybrid"], daily=daily)
