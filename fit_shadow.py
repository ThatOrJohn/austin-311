"""Export the fixed roads+GFS replay adjustment for the independent observer."""
from external_replay import load, features
from station import digest, encode, glm, logit, np, Path, read


def export():
    data = load("public/forecasts.json.gz")
    snapshot = load("docs/external.json.gz")
    cells = data["index"]["cells"]
    assert [c[3] for c in cells] == read("grid.json")
    cutoff = data["2026-01-01"]["cutoff"]
    calls = [data[d] for d in sorted(data) if d.startswith("2025")
             and data[d]["end"] <= cutoff and data[d]["at"] < cutoff]
    groups, *_ = features(calls, cells, snapshot, slice(None))
    x = np.concatenate([np.ones((len(calls), len(cells), 1)),
                        groups["roads"], groups["forecast"]], axis=2)
    p = np.array([c["maps"][2][:-1] for c in calls])
    y = np.array([c["counts"][:-1] for c in calls]) > 0
    b = glm(x.reshape(-1, 6), y.ravel(), logit(p.clip(1e-7, 1-1e-7)).ravel(), True)
    weather = np.array([snapshot["weather"][c["date"]][:3] for c in calls])
    weather[:, 1] = np.log1p(weather[:, 1])
    return dict(version="roads-gfs-v1", baseline="v1", through=calls[-1]["date"],
                grid=digest(encode(read("grid.json"))),
                offsets=(x[0, :, :3] @ b[:3]).tolist(), beta=b[3:].tolist(),
                center=weather.mean(0).tolist(), scale=weather.std(0).tolist())


if __name__ == "__main__":
    Path("shadow/model.json").write_bytes(encode(export()))
