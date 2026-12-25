"""Export one simulated day for the animations on Behind the Cloud. Run after seed.py."""
import gzip
import json

import numpy as np

from hybrid import neural_count, sample
from station import History, index, seed

OUT = "src/explainer.json"


def main():
    with gzip.open("public/forecasts.json.gz") as f:
        archive = json.load(f)
    dates = [row["date"] for row in archive["index"]["days"]]
    target = dates[-1]
    i = index(target)
    # The replay refits every seven dates, counting from its first one.
    anchor = i - (i - index(dates[0])) % 7
    h = History(seed(), target)
    h.fit(anchor)
    x, base = h.mx[i:i+1], h.base[i:i+1]
    network = neural_count(*sample(h, anchor), x, base)[0]
    _, usual, chance, v1 = archive[target]["maps"]
    np.testing.assert_allclose(base[0], usual, atol=1e-6)
    np.testing.assert_allclose(base[0] * np.exp(x[0] @ h.pois), v1, atol=1e-6)

    # Mapped cells only. The features stop two days before the target.
    def cells(values, digits):
        return [round(float(v), digits) for v in values[:-1]]

    def reports(days):
        return h.count[i - 1 - days:i - 1].sum(0)[:-1].tolist()

    data = dict(
        date=target,
        usual=cells(usual, 4), v1=cells(v1, 4), network=cells(network, 4),
        chance=cells(chance, 3),
        # Total reports over the latest 1, 7 and 28 days the forecast could see.
        recent={n: reports(n) for n in (1, 7, 28)},
        # Average of the adjacent hexagons' daily rates over those 7 days.
        nearby=cells(np.expm1(x[0, :, 5]), 2),
        # Intercept, usual count, 1, 7 and 28-day averages, neighbors, trend.
        weights=h.pois.round(3).tolist(),
    )
    with open(OUT, "w") as f:
        f.write(json.dumps(data, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
