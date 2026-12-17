"""Run the API Lambda locally on http://localhost:8787 against a JSON store.

  STORE=file STORE_PATH=store.json python3 scripts/local_api.py
"""
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl, urlparse

os.environ.setdefault("STORE", "file")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
from api.app import handler  # noqa: E402

PORT = int(os.environ.get("PORT", 8787))


class H(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "content-type, x-client-id")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def _handle(self):
        u = urlparse(self.path)
        n = int(self.headers.get("Content-Length") or 0)
        event = {
            "rawPath": u.path,
            "queryStringParameters": dict(parse_qsl(u.query)),
            "requestContext": {"http": {"method": self.command}},
            "body": self.rfile.read(n).decode() if n else None,
            "headers": {k.lower(): v for k, v in self.headers.items()},
        }
        r = handler(event, None)
        self.send_response(r["statusCode"])
        for k, v in r["headers"].items():
            self.send_header(k, v)
        self._cors()
        self.end_headers()
        self.wfile.write(r["body"].encode())

    do_GET = do_POST = do_DELETE = _handle


if __name__ == "__main__":
    print(f"local API on http://localhost:{PORT} (store: {os.environ.get('STORE_PATH', 'store.json')})")
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
