from datetime import datetime, date, timedelta, timezone
from zoneinfo import ZoneInfo
from pathlib import Path
import os, json, gzip, h3, hashlib
import numpy as np

CT = ZoneInfo("America/Chicago")
UTC = timezone.utc
DAY = timedelta(days=1)
START = date(2021, 10, 1)


def stamp(t):
    # Socrata publishes floating wall times. Use the later fold for ambiguous reports.
    a = t.replace(tzinfo=CT, fold=1)
    if datetime.fromtimestamp(a.timestamp(), CT).replace(tzinfo=None) != t:
        raise ValueError("nonexistent local time")
    return int(a.timestamp())


def mid(d):
    return stamp(datetime.fromisoformat(str(d)))


def cell(xy):
    x, y = xy
    return h3.latlng_to_cell(y, x, 7) if 29.9 < y < 30.7 and -98.2 < x < -97.3 else ""


def encode(x):
    return json.dumps(x, separators=(",", ":"), allow_nan=False).encode()


def pack(x):
    return gzip.compress(encode(x), compresslevel=5, mtime=0)


def dump(path, x):
    Path(path).write_bytes(encode(x))


def read(path):
    return json.loads(Path(path).read_bytes())


SEED_KEY = "seed/20261219.gz"


def seed():
    path = Path("api/_seed.gz")
    if path.exists():
        data = path.read_bytes()
    else:
        if not os.getenv("VERCEL"):
            raise RuntimeError("Run seed.py first")
        from vercel.blob import sync as blob

        data = blob.get_blob(SEED_KEY, access="private").body
    return json.loads(gzip.decompress(data))


SPEC = read("model-spec.json")
VERSION = SPEC["version"]
ISSUE = int(os.getenv("ISSUE_HOUR_CT") or read("vercel.json")["env"]["ISSUE_HOUR_CT"])
ALLOW = int(os.getenv("ALLOW_HOURS", "72"))


def setup():
    global grid, cross, cats
    grid = read("grid.json")
    cross = read("crosswalk.json")
    cats = sorted(set(cross.values()))


def index(d):
    return (date.fromisoformat(str(d)) - START).days


def day(i):
    return str(START + int(i) * DAY)


def digest(data):
    return hashlib.sha256(data).hexdigest()[:16]


def sigmoid(x):
    return 1 / (1 + np.exp(-np.clip(x, -30, 30)))


def soft(x):
    a = np.exp(x - x.max(axis=-1, keepdims=True))
    return a / a.sum(axis=-1, keepdims=True)


def logit(x):
    return np.log(x / (1 - x))


def glm(x, y, offset, binary):
    b = np.zeros(x.shape[1])
    for _ in range(8):
        z = offset + x @ b
        m = sigmoid(z) if binary else np.exp(z.clip(-15, 6))
        w = m * (1 - m) if binary else m
        b += np.linalg.solve(
            (x.T * w) @ x + np.eye(len(b)) * 20, x.T @ (y - m) - 20 * b
        )
    return b


def category_fit(x, y, k):
    b = np.zeros((x.shape[1], k))
    target = np.eye(k)[y]
    for _ in range(SPEC["classifierSteps"]):
        b -= SPEC["learningRate"] * (
            x.T @ (soft(x @ b) - target) / len(y) + SPEC["l2"] * b
        )
    return b


def ranked_type_counts(counts):
    return [
        [[int(j), int(row[j])] for j in np.argsort(-row, kind="stable") if row[j]]
        for row in counts
    ]


class History:
    def __init__(self, rows, end):
        setup()
        n = index(end) + 1
        g = len(grid) + 1
        k = len(cats)
        cities = {c: j for j, c in enumerate(grid)}
        classes = {s: cats.index(v) for s, v in cross.items()}
        edges = np.array([mid(day(i)) for i in range(n + 1)])
        records = sorted(
            (t, i, classes.get(s, cats.index("Other")), cities.get(c, g - 1))
            for i, (t, s, c) in rows.items()
            if edges[0] <= t < edges[-1]
        )
        times, _, a, b = zip(*records)
        t = np.array(times)
        a = np.array(a)
        b = np.array(b)
        self.snapshot = digest(encode(records))
        d = edges.searchsorted(t, "right") - 1
        self.count = np.zeros((n, g), int)
        np.add.at(self.count, (d, b), 1)
        mix = np.zeros((n, k))
        np.add.at(mix, (d, a), 1)
        idx = t.searchsorted(edges[:-1])
        self.y = np.r_[a, -1][idx]
        self.at = np.r_[t, 0][idx]
        self.d = d
        self.a = a
        self.b = b

        # Conservative simulated batch at noon on the day after creation.
        def cum(v):
            return np.vstack([np.zeros(v.shape[1]), v.cumsum(0)])

        stop = np.maximum(0, np.arange(n) - 1)

        def lag(v, l):
            c = cum(v)
            return (c[stop] - c[np.maximum(0, stop - l)]) / l

        w = (np.arange(n) + START.weekday()) % 7
        self.w = w
        self.base = np.zeros((n, g))
        self.prob = self.base.copy()
        self.freq = np.zeros((n, k))
        self.common = self.freq.copy()
        for j in range(7):
            ids = np.where(w == j)[0]
            p = np.arange(len(ids))[:, None]
            for target, v in [(self.base, self.count), (self.prob, self.count > 0)]:
                total = cum(v[ids])[:-1]
                prior = (total.mean(1, keepdims=True) + 0.3) / (p + 1)
                target[ids] = (total + SPEC["priorDays"] * prior) / (p + SPEC["priorDays"])
            # Midnight is the sole scheduled hour.
            labels = np.eye(k)[self.y[ids]] * (self.y[ids, None] >= 0)
            self.freq[ids] = cum(labels)[:-1] + 1
        self.freq /= self.freq.sum(1, keepdims=True)
        self.common = cum(np.eye(k)[self.y] * (self.y[:, None] >= 0))[stop] + 1
        self.common /= self.common.sum(1, keepdims=True)
        last = t[np.maximum(t.searchsorted(edges[stop]) - 1, 0)]
        self.x = np.column_stack(
            [
                np.ones(n),
                np.eye(7)[w],
                np.sin(np.arange(n) * 0.0172),
                np.cos(np.arange(n) * 0.0172),
                np.clip((edges[stop] - last) / 3600, 0, 6) / 6,
            ]
            + [lag(mix, l) / 100 for l in [1, 7, 28]]
        )
        v1, v7, v28 = [lag(self.count, l) for l in (1, 7, 28)]
        near = np.zeros_like(v7)
        for j, c in enumerate(grid):
            nb = [cities[h] for h in h3.grid_ring(c, 1) if h in cities]
            if nb:
                near[:, j] = v7[:, nb].mean(1)
        self.mx = np.stack(
            [
                np.ones_like(v7),
                np.log1p(self.base),
                np.log1p(v1),
                np.log1p(v7),
                np.log1p(v28),
                np.log1p(near),
                np.log1p(v7) - np.log1p(v28),
            ],
            axis=2,
        )

    def fit(self, i):
        # Refit once per week. Reserve the latest 90 observable days for calibration.
        end = i - 1
        split = end - SPEC["calibrationDays"]
        rows = np.random.default_rng(311).choice(np.arange(180, split), SPEC["sampleSize"])
        cols = np.random.default_rng(42).integers(len(grid) + 1, size=len(rows))
        sel = (rows, cols)
        x = self.mx[sel]
        y = self.count[sel]
        self.pois = glm(x, y, np.log(self.base[sel]), False)
        self.binary = glm(x, y > 0, logit(self.prob[sel]), True)
        sl = slice(split, end)
        z = (logit(self.prob[sl]) + self.mx[sl] @ self.binary).ravel()
        self.cal = glm(
            np.column_stack([np.ones_like(z), z]), (self.count[sl] > 0).ravel(), z, True
        )
        use = (np.arange(len(self.y)) < end) & (self.at < mid(day(end))) & (self.y >= 0)
        self.coef = category_fit(self.x[use], self.y[use], len(cats))
        self.trained = day(end - 1)

    def area_types(self, i):
        hist = np.zeros((len(grid) + 1, len(cats)), int)
        mask = (self.d < i - 1) & (self.d >= i - 366)
        np.add.at(hist, (self.b[mask], self.a[mask]), 1)
        # Give matching weekdays a second vote within the same eligible year.
        weekday = mask & ((i - self.d) % 7 == 0)
        weighted = hist.copy()
        np.add.at(weighted, (self.b[weekday], self.a[weekday]), 1)
        return dict(
            typeShares=[
                [
                    [int(j), round(float(row[j] / row.sum()), 4)]
                    for j in np.argsort(-row, kind="stable")[:3] if row[j]
                ] if raw.sum() >= 30 else []
                for raw, row in zip(hist, weighted)
            ],
            likely=[
                np.argsort(-r, kind="stable")[: min(2, np.count_nonzero(r))].tolist()
                if r.sum()
                else []
                for r in hist
            ],
        )

    def predict(self, i, issue, sync, snapshot):
        x = self.mx[i]
        z = logit(self.prob[i]) + x @ self.binary
        p = sigmoid(self.cal[0] + (1 + self.cal[1]) * z)
        m = self.base[i] * np.exp(x @ self.pois)
        return dict(
            date=day(i),
            issued=issue,
            start=mid(day(i)),
            end=mid(day(i + 1)),
            cutoff=mid(day(i - 1)),
            sync=sync,
            snapshot=snapshot,
            version=VERSION,
            trained=self.trained,
            config=[ISSUE, ALLOW, 7],
            next=[
                v.round(8).tolist()
                for v in (self.common[i], self.freq[i], soft(self.x[i] @ self.coef))
            ],
            maps=[v.round(6).tolist() for v in (self.prob[i], self.base[i], p, m)],
            **self.area_types(i),
        )

    def actual_types(self, i):
        start, stop = self.d.searchsorted([i, i + 1])
        counts = np.zeros((len(grid) + 1, len(cats)), dtype=int)
        np.add.at(counts, (self.b[start:stop], self.a[start:stop]), 1)
        return ranked_type_counts(counts)

    def truth(self, i):
        if self.y[i] < 0:
            return None
        return dict(
            actualTypes=self.actual_types(i),
            actual=int(self.y[i]), at=int(self.at[i]), counts=self.count[i].tolist()
        )
