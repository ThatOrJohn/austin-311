import hmac
import os
import traceback
from http.server import BaseHTTPRequestHandler

from vercel.blob import sync as blob

from snapshots import collect
from station import pack


def store(key, data):
    blob.put_blob(
        key,
        pack(data),
        access="private",
        allow_overwrite=False,
        content_type="application/octet-stream",
    )


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        secret = os.getenv("CRON_SECRET")
        if not secret or not hmac.compare_digest(
            self.headers.get("Authorization", ""), "Bearer " + secret
        ):
            return self.send_error(401)
        try:
            collect(store)
        except RuntimeError:
            traceback.print_exc()
            return self.send_error(500)
        self.send_response(204)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
