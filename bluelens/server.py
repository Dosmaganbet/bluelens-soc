"""Small bounded, same-origin HTTP API for the local BlueLens workspace.

This is a local single-user teaching application, not an Internet-facing server.
All application data stays on the machine where this process runs.
"""
from __future__ import annotations

from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import socket
import sys
from urllib.parse import parse_qs, unquote, urlsplit

from . import __version__, windows_import
from .guidance import GUIDANCE, language
from .reports import alert_report, alerts_csv, events_csv, filter_events, summary_report
from .store import MAX_UPLOAD_BYTES, SAMPLES, APIError, Store  # noqa: F401  (SAMPLES re-exported)

STATIC_DIR = Path(__file__).resolve().parent / "static"
STATIC_FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/i18n.js": ("i18n.js", "text/javascript; charset=utf-8"),
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
    "/favicon.svg": ("favicon.svg", "image/svg+xml"),
}
LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
MAX_JSON_BYTES = 100_000
CONTENT_SECURITY_POLICY = "; ".join((
    "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:",
    "connect-src 'self'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'",
))
SECURITY_HEADERS = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
}
WINDOWS_ACCESS_HINT = ("If access is denied, stop BlueLens and start it again from a terminal opened with "
                       "Run as administrator, or export manually with: py -m bluelens.windows_import")


def _printable(text: str) -> str:
    """Escape anything non-printable before it reaches the terminal."""
    return ascii(text)[1:-1]


class Handler(BaseHTTPRequestHandler):
    server_version = f"BlueLens/{__version__}"

    def version_string(self):
        return self.server_version  # Do not advertise the Python version.

    # (method, path pattern, handler, holds the store lock)
    ROUTES = (
        ("GET", r"/api/state", "get_state", True),
        ("GET", r"/api/health", "get_health", False),
        ("GET", r"/api/datasets", "get_datasets", True),
        ("POST", r"/api/upload", "post_upload", False),
        ("POST", r"/api/samples/(?P<sample>[A-Za-z0-9_-]{1,64})", "post_sample", True),
        ("POST", r"/api/datasets/(?P<dataset>[0-9a-f]{64})/activate", "post_activate", True),
        ("DELETE", r"/api/datasets/(?P<dataset>[0-9a-f]{64})", "delete_dataset", True),
        ("PUT", r"/api/settings", "put_settings", True),
        ("POST", r"/api/settings/preview", "post_preview", True),
        ("PUT", r"/api/investigations/(?P<alert>[^/]{1,200})", "put_investigation", True),
        ("GET", r"/api/reports/summary", "get_summary_report", True),
        ("GET", r"/api/reports/(?P<alert>[^/]{1,200})", "get_alert_report", True),
        ("GET", r"/api/export/events\.csv", "get_events_csv", True),
        ("GET", r"/api/export/alerts\.csv", "get_alerts_csv", True),
        ("POST", r"/api/windows/import", "post_windows_import", False),
    )
    _COMPILED = tuple((method, re.compile(pattern + r"\Z"), name, locked) for method, pattern, name, locked in ROUTES)

    # ------------------------------------------------------------ plumbing
    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def log_message(self, format, *args):
        # Request lines can carry untrusted file names; see log_request instead.
        pass

    def log_request(self, code="-", size="-"):
        if getattr(self.server, "access_log", False):
            path = urlsplit(getattr(self, "path", "")).path
            print(f"{self.command or '-'} {_printable(path)} {code}", file=sys.stderr, flush=True)

    def send_body(self, status, data, content_type="application/json; charset=utf-8", extra=None):
        if isinstance(data, (dict, list)):
            data = json.dumps(data, ensure_ascii=True).encode()
        elif isinstance(data, str):
            data = data.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        for key, value in {**SECURITY_HEADERS, **(extra or {})}.items():
            self.send_header(key, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def send_download(self, data, content_type, filename):
        self.send_body(200, data, content_type, {"Content-Disposition": f'attachment; filename="{filename}"'})

    def check_origin(self):
        host = self.headers.get("Host", "")
        try:
            hostname = urlsplit("http://" + host).hostname
        except ValueError:
            hostname = None
        if hostname not in self.server.allowed_hosts:
            raise APIError("Use the local application address.", 403)
        if self.command in {"POST", "PUT", "DELETE", "PATCH"}:
            origin = self.headers.get("Origin")
            if origin:
                try:
                    parsed = urlsplit(origin)
                except ValueError as exc:
                    raise APIError("Invalid request origin.", 403) from exc
                if parsed.scheme not in {"http", "https"} or parsed.netloc != host or parsed.path:
                    raise APIError("Cross-origin changes are not allowed.", 403)
            if self.headers.get("Sec-Fetch-Site") == "cross-site":
                raise APIError("Cross-site changes are not allowed.", 403)

    def body(self, maximum=MAX_UPLOAD_BYTES):
        if self.headers.get("Transfer-Encoding"):
            raise APIError("Chunked request bodies are not supported; send Content-Length.", 400)
        lengths = self.headers.get_all("Content-Length", [])
        if not lengths:
            raise APIError("Content-Length is required.", 411)
        if len(lengths) != 1 or not lengths[0].isdigit():
            raise APIError("Invalid Content-Length.")
        length = int(lengths[0])
        if length > maximum:
            raise APIError("Request exceeds the 2 MiB upload or API size limit.", 413)
        content = self.rfile.read(length)
        if len(content) != length:
            raise APIError("Request ended before the declared body was received.")
        return content

    def json_body(self):
        try:
            data = json.loads(self.body(MAX_JSON_BYTES))
        except (ValueError, UnicodeError) as exc:
            raise APIError("Expected a valid UTF-8 JSON object.") from exc
        if not isinstance(data, dict):
            raise APIError("Expected a JSON object.")
        return data

    def query(self) -> dict:
        return {key: values[-1] for key, values in parse_qs(urlsplit(self.path).query).items()}

    @property
    def store(self) -> Store:
        return self.server.store

    def _alert(self, state, identifier):
        alert = next((a for a in state["alerts"] if a["id"] == identifier), None)
        if not alert:
            raise APIError("This alert is not in the current detection results.", 404)
        return alert

    def _require_dataset(self, state):
        if not state["dataset"]:
            raise APIError("Load a dataset first.", 404)
        return state

    # ------------------------------------------------------------ handlers
    def get_state(self, match):
        self.send_body(200, self.server.state())

    def get_health(self, match):
        self.send_body(200, {"status": "ok", "version": __version__})

    def get_datasets(self, match):
        self.send_body(200, self.store.datasets())

    def post_upload(self, match):
        content = self.body()  # Read before locking so a slow client cannot stall other requests.
        with self.store.lock:
            self.store.ingest(content, self.query().get("name", "upload.jsonl"), source="upload")
            state = self.server.state()
        self.send_body(200, state)

    def post_sample(self, match):
        self.store.load_sample(match["sample"])
        self.send_body(200, self.server.state())

    def post_activate(self, match):
        self.store.activate(match["dataset"])
        self.send_body(200, self.server.state())

    def delete_dataset(self, match):
        self.store.delete(match["dataset"])
        self.send_body(200, self.server.state())

    def put_settings(self, match):
        try:
            self.store.save_settings(self.json_body())
        except ValueError as exc:
            raise APIError(str(exc)) from exc
        self.send_body(200, self.server.state())

    def post_preview(self, match):
        try:
            self.send_body(200, self.store.preview(self.json_body()))
        except ValueError as exc:
            raise APIError(str(exc)) from exc

    def put_investigation(self, match):
        identifier = unquote(match["alert"])
        # Unknown alerts answer 404 before the body is examined.
        if identifier not in {alert["id"] for alert in self.store.analysis()["alerts"]}:
            raise APIError("This alert is not in the current detection results.", 404)
        self.send_body(200, self.store.save_investigation(identifier, self.json_body()))

    def get_alert_report(self, match):
        state = self._require_dataset(self.server.state())
        alert = self._alert(state, unquote(match["alert"]))
        lang = language(self.query().get("lang"))
        self.send_download(alert_report(state, alert, lang), "text/html; charset=utf-8",
                           f"bluelens-report-{alert['id']}.html")

    def get_summary_report(self, match):
        state = self._require_dataset(self.server.state())
        lang = language(self.query().get("lang"))
        self.send_download(summary_report(state, lang), "text/html; charset=utf-8",
                           f"bluelens-summary-{state['dataset']['id'][:12]}.html")

    def get_events_csv(self, match):
        state = self._require_dataset(self.server.state())
        events = filter_events(state["events"], state["alerts"], self.query())
        self.send_download(events_csv(events, state["alerts"]), "text/csv; charset=utf-8",
                           f"bluelens-events-{state['dataset']['id'][:12]}.csv")

    def get_alerts_csv(self, match):
        state = self._require_dataset(self.server.state())
        self.send_download(alerts_csv(state["alerts"], state["investigations"]), "text/csv; charset=utf-8",
                           f"bluelens-alerts-{state['dataset']['id'][:12]}.csv")

    def post_windows_import(self, match):
        """Read this computer's Security log and import it; the log read runs without the store lock."""
        if os.name != "nt":
            raise APIError("In-app Windows import works only when BlueLens runs on Windows. "
                           "Use the manual export guide on other systems.", 400)
        options = self.json_body()
        if set(options) - {"hours", "max_events"}:
            raise APIError("Supply only hours and max_events.")
        hours, max_events = options.get("hours", 168), options.get("max_events", 250)
        if type(hours) is not int or not 1 <= hours <= 720:
            raise APIError("hours must be an integer from 1 to 720.")
        if type(max_events) is not int or not 1 <= max_events <= 10_000:
            raise APIError("max_events must be an integer from 1 to 10000.")
        try:
            collected = windows_import._collect_windows_events(hours, max_events, access_hint=WINDOWS_ACCESS_HINT)
            content, summary = windows_import.build_export(collected["events"],
                                                           collection_limited=collected["limited"])
        except (RuntimeError, ValueError, OSError) as exc:
            raise APIError(str(exc), 502) from exc
        with self.store.lock:
            if summary["exported"]:
                stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
                self.store.ingest(content, f"windows-security-{stamp}Z.jsonl", source="windows")
            state = self.server.state()
        state["windows_import"] = {**summary, "hours": hours, "max_events": max_events}
        self.send_body(200, state)

    # ------------------------------------------------------------ dispatch
    def dispatch(self):
        self.check_origin()
        path = urlsplit(self.path).path
        method = "GET" if self.command == "HEAD" else self.command
        if method == "GET" and path in STATIC_FILES:
            filename, mime = STATIC_FILES[path]
            return self.send_body(200, (STATIC_DIR / filename).read_bytes(), mime)
        allowed = []
        for route_method, pattern, name, locked in self._COMPILED:
            match = pattern.match(path)
            if not match:
                continue
            if route_method != method:
                allowed.append(route_method)
                continue
            if locked:
                with self.store.lock:
                    return getattr(self, name)(match)
            return getattr(self, name)(match)
        if allowed:
            raise APIError("Method not allowed for this route.", 405)
        raise APIError("Not found.", 404)

    def handle_request(self):
        try:
            self.dispatch()
        except APIError as exc:
            self.send_body(exc.status, {"error": str(exc)})
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            self.close_connection = True
        except Exception as exc:  # Never leak a stack trace or local path to the client.
            path = _printable(urlsplit(getattr(self, "path", "")).path)
            print(f"BlueLens: unexpected {type(exc).__name__} while handling {self.command} {path}",
                  file=sys.stderr, flush=True)
            self.send_body(500, {"error": "Unexpected server error. "
                                          "Restart the application and check the dataset format."})

    do_GET = do_HEAD = do_POST = do_PUT = do_DELETE = do_PATCH = do_OPTIONS = handle_request


class BlueLensServer(ThreadingHTTPServer):
    daemon_threads = True

    def state(self) -> dict:
        state = self.store.state()
        state["guidance"] = GUIDANCE
        state["capabilities"] = {"windows_import": os.name == "nt"}
        state["workspace"] = {"path": self.store.path}  # Where the analyst's library lives on disk.
        return state

    def server_close(self):
        super().server_close()
        store = getattr(self, "store", None)  # Absent when binding failed during construction.
        if store is not None:
            store.close()


class BlueLensServer6(BlueLensServer):
    address_family = socket.AF_INET6


def create_server(host="127.0.0.1", port=0, db_path=".bluelens/bluelens.sqlite3", *,
                  allowed_hosts=(), access_log=False):
    """Bind the HTTP server and open the workspace database.

    Only loopback names, the explicit bind address and ``allowed_hosts`` are
    accepted in the Host header, which blocks DNS-rebinding style access.
    """
    store = Store(db_path)
    server_class = BlueLensServer6 if ":" in host else BlueLensServer
    try:
        server = server_class((host, port), Handler)
    except BaseException:
        store.close()
        raise
    hosts = set(LOOPBACK_HOSTS) | {name.strip().lower() for name in allowed_hosts if name.strip()}
    if host not in ("", "0.0.0.0", "::"):
        hosts.add(host.lower())
    server.store = store
    server.allowed_hosts = frozenset(hosts)
    server.access_log = access_log
    return server
