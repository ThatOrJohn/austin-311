import os, hmac, traceback
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlsplit
from vercel.blob import sync as blob
from station import SEED_KEY, Path
from pipeline import clock, execute, encode, pack, json, gzip, restore, public
import station as s
import challenger


def get(key):
    try:
        return json.loads(gzip.decompress(blob.get_blob(key, access="private").body))
    except blob.BlobNotFoundError:
        return None


def put(key, value, overwrite=False):
    blob.put_blob(
        key,
        pack(value),
        access="private",
        allow_overwrite=overwrite,
        content_type="application/octet-stream",
        cache_control_max_age=60,
    )


def preflight():
    d = str(s.datetime.fromtimestamp(clock(), s.CT).date() + s.DAY)
    cache = challenger.prepare(d, get, put)
    probe = challenger.predict(restore(get("ledger.gz") or {}), d, cache)
    print(
        "Challenger preflight", d, probe["trained"], len(probe["maps"][0]), flush=True
    )
    return {"target": d, "trained": probe["trained"]}


def run():
    ts = clock()
    # Bootstrap once from a direct CLI deployment. Git builds have no seed file.
    try:
        blob.head_blob(SEED_KEY)
    except blob.BlobNotFoundError:
        blob.put_blob(
            SEED_KEY,
            Path("api/_seed.gz").read_bytes(),
            access="private",
            content_type="application/octet-stream",
        )
        print("Seed stored privately", flush=True)
    lock = "locks/" + str(ts // 3600)
    if get(lock):
        # A manual re-trigger can validate the production model without a second write.
        state = get("ledger.gz")
        if state:
            execute(state, "retrain", lambda _: None, None)
        return {"skipped": "already attempted this hour"}
    put(lock, ts)
    state = get("ledger.gz") or {}

    def freeze(r):
        key = "calls/" + r["date"] + ".gz"
        existing = get(key)
        if existing:
            return existing
        put(key, r)
        return r

    def save(s):
        put("ledger.gz", s, True)

    result = execute(state, "run", save, freeze)
    for row in state.get("calls", []):
        for i, settled in enumerate(row.get("results", [])):
            if settled["time"] >= ts:
                put(f"truth/{row['date']}-{i}.gz", settled)
    # Publish production first. Weather, fitting and challenger storage can fail independently.
    put("public.gz", result, True)
    try:
        for row in reversed(state.get("calls", [])):
            if row["version"] == "v1" and "challenger" not in row:
                if challenger.attach(state, row, get, put):
                    save(state)
                    put("public.gz", public(state), True)
                    print("Challenger frozen", row["date"], flush=True)
            if row["start"] <= ts:
                break
    except Exception:
        traceback.print_exc()
    # Keep the count experiment outside both production publication and weather.
    try:
        import hybrid
        hybrid.update(state, get, put)
    except Exception:
        traceback.print_exc()
    return {"sync": result["sync"], "calls": len(result["days"])}


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        status = 200
        cache = "no-store"
        try:
            if urlsplit(self.path).query == "hybrid":
                import hybrid
                data = get(hybrid.REPORT) or dict(version=hybrid.VERSION, first=hybrid.FIRST,
                                                        last=hybrid.LAST, asOf=None, settled=0)
            elif urlsplit(self.path).query:
                secret = os.getenv("CRON_SECRET")
                if not secret or not hmac.compare_digest(
                    self.headers.get("Authorization", ""), "Bearer " + secret
                ):
                    return self.send_error(401)
                data = (
                    preflight()
                    if urlsplit(self.path).query == "weather=prepare"
                    else run()
                )
            else:
                data = get("public.gz") or {"days": [], "scores": []}
                if "comparison" not in data:
                    data["comparison"] = challenger.comparison(data["days"])
                cache = "public, s-maxage=180, stale-while-revalidate=120"
        except Exception:
            traceback.print_exc()
            status = 500
            data = {"error": "Station unavailable"}
        body = encode(data)
        compress = len(body) > 10000 and "gzip" in self.headers.get(
            "Accept-Encoding", ""
        )
        if compress:
            body = gzip.compress(body)
        self.send_response(status)
        if compress:
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", cache)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
