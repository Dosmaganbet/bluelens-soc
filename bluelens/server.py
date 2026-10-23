"""Small bounded, same-origin HTTP API backed by durable SQLite storage.

This is a local single-user teaching application, not an Internet-facing server.
All application data stays on the machine where this process runs.
"""
from collections import Counter
from datetime import datetime, timezone
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import html
import json
import sqlite3
import threading
from urllib.parse import parse_qs, unquote, urlsplit

from .detection import DEFAULT_SETTINGS, detect, parse_jsonl, validate_settings

ROOT = Path(__file__).resolve().parent.parent
MAX_UPLOAD_BYTES = 2 * 1024 * 1024
MAX_LINES = 10_000
MAX_NOTES = 20_000
SAMPLES = [
    {"id": "suspicious", "name": "Suspicious activity", "description": "Three patterns to investigate; all identities are fictional."},
    {"id": "normal", "name": "Routine sign-ins", "description": "Ordinary activity with occasional mistakes."},
    {"id": "boundary", "name": "Window boundaries", "description": "Exact thresholds, time zones and out-of-order events."},
    {"id": "malformed", "name": "Validation lab", "description": "Valid events mixed with damaged lines."},
    {"id": "empty", "name": "Empty dataset", "description": "Zero events and zero suspicions."},
]


class APIError(Exception):
    def __init__(self, message, status=400):
        self.status = status
        super().__init__(message)


class Store:
    def __init__(self, db_path):
        if str(db_path) != ":memory:":
            Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.db = sqlite3.connect(str(db_path), check_same_thread=False)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS datasets (
                id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL,
                events TEXT NOT NULL, errors TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS investigations (
                dataset_id TEXT NOT NULL, alert_id TEXT NOT NULL,
                status TEXT NOT NULL, notes TEXT NOT NULL,
                PRIMARY KEY (dataset_id, alert_id)
            );
        """)
        self.db.commit()

    def meta(self, key, fallback=None):
        row = self.db.execute("SELECT value FROM metadata WHERE key=?", (key,)).fetchone()
        return json.loads(row[0]) if row else fallback

    def set_meta(self, key, value):
        self.db.execute("INSERT OR REPLACE INTO metadata VALUES (?,?)", (key, json.dumps(value)))

    def state(self):
        settings = validate_settings(self.meta("settings", DEFAULT_SETTINGS))
        active = self.meta("active")
        row = self.db.execute("SELECT id,name,created_at,events,errors FROM datasets WHERE id=?", (active,)).fetchone()
        dataset, events, investigations = None, [], {}
        if row:
            dataset = {"id": row[0], "name": row[1], "created_at": row[2], "errors": json.loads(row[4])}
            events = json.loads(row[3])
            investigations = {r[0]: {"status": r[1], "notes": r[2]} for r in self.db.execute(
                "SELECT alert_id,status,notes FROM investigations WHERE dataset_id=?", (active,))}
        alerts = detect(events, settings)
        results = Counter(e["result"] for e in events)
        return {"dataset": dataset, "events": events, "alerts": alerts, "settings": settings,
                "samples": SAMPLES, "investigations": investigations,
                "stats": {"total": len(events), "success": results["success"], "failure": results["failure"],
                          "users": len({e["user"] for e in events}), "source_ips": len({e["source_ip"] for e in events})}}

    def ingest(self, content, name):
        if len(content) > MAX_UPLOAD_BYTES:
            raise APIError("File exceeds the 2 MiB upload limit.", 413)
        if len(content.splitlines()) > MAX_LINES:
            raise APIError("File exceeds the 10,000 physical-line limit.", 413)
        try:
            content.decode("utf-8-sig")
        except UnicodeError as exc:
            raise APIError("File is not valid UTF-8. Save it as UTF-8 JSONL; the current dataset was not changed.") from exc
        try:
            parsed = parse_jsonl(content)
        except (UnicodeError, ValueError) as exc:
            raise APIError(str(exc)) from exc
        identifier = sha256(content).hexdigest()
        # Content-addressed identity restores notes when the exact file is loaded again.
        name = str(name).replace("\\", "/").split("/")[-1][:200] or "upload.jsonl"
        now = datetime.now(timezone.utc).isoformat()
        with self.db:
            self.db.execute("INSERT OR IGNORE INTO datasets VALUES (?,?,?,?,?)",
                            (identifier, name, now, json.dumps(parsed["events"]), json.dumps(parsed["errors"])))
            self.set_meta("active", identifier)
        return self.state()


def report_html(state, alert):
    """Escape every data-derived value; downloaded HTML has no scripts or links from logs."""
    esc = lambda value: html.escape(str(value), quote=True)
    record = state["investigations"].get(alert["id"], {"status": "open", "notes": ""})
    evidence_ids = set(alert["evidence_ids"])
    evidence = sorted((e for e in state["events"] if e["id"] in evidence_ids),
                      key=lambda e: (datetime.fromisoformat(e["timestamp"].replace("Z", "+00:00")), e["line_number"]))
    witness_ids = set(alert.get("witness_ids", alert["evidence_ids"]))
    witness = [e for e in evidence if e["id"] in witness_ids]
    rows = "".join(f'<tr><td><a href="#line-{e["line_number"]}">{e["line_number"]}</a></td>'
                   f'<td>{esc(e["timestamp"])}</td><td>{esc(e["host"])}</td><td>{esc(e["user"])}</td>'
                   f'<td>{esc(e["source_ip"])}</td><td>{esc(e["result"])}</td></tr>' for e in evidence)
    originals = "".join(f'<article id="line-{e["line_number"]}"><h3>Original line {e["line_number"]}</h3>'
                        f'<pre>{esc(e["raw_line"])}</pre></article>' for e in evidence)
    return f'''<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>BlueLens SOC — investigation report</title>
<style>body{{font:16px/1.6 system-ui,sans-serif;max-width:1100px;margin:40px auto;padding:0 24px;color:#172637}}h1,h2{{line-height:1.2}}h2{{margin-top:36px}}.label{{color:#087d78}}table{{border-collapse:collapse;width:100%;font-size:13px}}td,th{{text-align:left;padding:9px;border-bottom:1px solid #ddd}}pre{{white-space:pre-wrap;overflow-wrap:anywhere;padding:16px;background:#f2f5f8}}.notice{{background:#fff5db;padding:16px}}@media print{{body{{margin:0;font-size:11px}}pre{{break-inside:avoid}}}}</style>
<p class="label">BLUELENS SOC / LOCAL INVESTIGATION REPORT</p>
<h1>{esc(alert["rule_name"])}</h1><p class="notice">Suspicion requiring verification. This report does not establish an intrusion or account compromise.</p>
<h2>Description</h2><p>{esc(alert["explanation"])}</p>
<p>Dataset: {esc(state["dataset"]["name"])}<br>SHA-256: {esc(state["dataset"]["id"])}<br>
Alert: {esc(alert["id"])}<br>Status: {esc(record["status"])}<br>
Interval (UTC): {esc(alert["start"])} to {esc(alert["end"])}<br>
MITRE ATT&amp;CK context: {esc(alert["mitre"]["id"])} — {esc(alert["mitre"]["name"])}</p>
<h2>Timeline and evidence</h2><p>Ordered by normalized UTC timestamp; line numbers refer to the original file.</p>
<p>Qualifying witness window: {esc(witness[0]["timestamp"])} to {esc(witness[-1]["timestamp"])}.
Source lines: {esc(", ".join(str(e["line_number"]) for e in witness))}.
This concrete window satisfies the configured rule; the full consolidated interval may be longer.</p>
<table><thead><tr><th>Line</th><th>Time (UTC)</th><th>Host</th><th>User</th><th>Source IP</th><th>Result</th></tr></thead><tbody>{rows}</tbody></table>
<h2>Analyst notes</h2><pre>{esc(record["notes"] or "No analyst notes recorded.")}</pre>
<h2>Hypotheses to test</h2><ul><li>Automated password guessing or possible password spraying.</li>
<li>A legitimate user correcting a forgotten password, or stale service credentials.</li>
<li>Shared NAT, VPN or an authorized authentication test involving multiple users.</li></ul>
<h2>Limitations</h2><p>Authentication metadata alone cannot establish intent, password reuse, actor identity or compromise. No geolocation, device reputation, MFA context or live collection is available. Host names are retained as evidence, but account correlation uses source IP and username across hosts. Duplicate input records count as separate events. Invalid lines are excluded from detection; {len(state["dataset"]["errors"])} validation error(s) occurred. Long overlapping detection windows may be consolidated.</p>
<h2>Recommended next steps</h2><ol><li>Verify original logs, clock accuracy, account identity and whether testing was authorized.</li>
<li>Correlate with MFA, endpoint and application-session records using approved internal sources.</li>
<li>Ask the account owner through your organization’s approved process; document benign explanations.</li>
<li>Escalate confirmed concerns according to the incident-response procedure. This tool performs no containment actions.</li></ol>
<h2>Detection settings</h2><pre>{esc(json.dumps(state["settings"], indent=2))}</pre>
<h2>Original evidence</h2>{originals}<p>Generated {esc(datetime.now(timezone.utc).isoformat())} by BlueLens SOC.</p></html>'''


class Handler(BaseHTTPRequestHandler):
    server_version = "BlueLens/1.0"

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def log_message(self, format, *args):
        # Avoid printing untrusted filenames or log contents to the terminal.
        pass

    def send_data(self, status, data, content_type="application/json; charset=utf-8", extra=None):
        if isinstance(data, (dict, list)):
            data = json.dumps(data, ensure_ascii=True).encode()
        elif isinstance(data, str):
            data = data.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def check_origin(self):
        host = self.headers.get("Host", "")
        try:
            hostname = urlsplit("http://" + host).hostname
        except ValueError:
            hostname = None
        if hostname not in {"127.0.0.1", "localhost", "::1", "terminal.local"}:
            raise APIError("Use the local application address.", 403)
        if self.command in {"POST", "PUT", "DELETE"}:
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
            data = json.loads(self.body(100_000))
        except (ValueError, UnicodeError) as exc:
            raise APIError("Expected a valid UTF-8 JSON object.") from exc
        if not isinstance(data, dict):
            raise APIError("Expected a JSON object.")
        return data

    def dispatch(self):
        self.check_origin()
        path = urlsplit(self.path).path
        store = self.server.store
        with store.lock:
            if self.command in {"GET", "HEAD"}:
                if path == "/api/state":
                    return self.send_data(200, store.state())
                if path.startswith("/api/reports/"):
                    state = store.state()
                    identifier = unquote(path.rsplit("/", 1)[-1])
                    alert = next((a for a in state["alerts"] if a["id"] == identifier), None)
                    if not alert:
                        raise APIError("This alert is not in the current detection results.", 404)
                    return self.send_data(200, report_html(state, alert), "text/html; charset=utf-8",
                                          {"Content-Disposition": 'attachment; filename="bluelens-investigation.html"'})
                static = {"/": ("index.html", "text/html"), "/index.html": ("index.html", "text/html"),
                          "/app.js": ("app.js", "text/javascript"), "/styles.css": ("styles.css", "text/css")}
                if path in static:
                    filename, mime = static[path]
                    return self.send_data(200, (ROOT / "bluelens/static" / filename).read_bytes(), mime + "; charset=utf-8")
            if self.command == "POST":
                if path == "/api/upload":
                    name = parse_qs(urlsplit(self.path).query).get("name", ["upload.jsonl"])[0]
                    return self.send_data(200, store.ingest(self.body(), name))
                if path.startswith("/api/samples/"):
                    identifier = path.rsplit("/", 1)[-1]
                    if identifier not in {s["id"] for s in SAMPLES}:
                        raise APIError("Unknown training dataset.", 404)
                    return self.send_data(200, store.ingest((ROOT / "data" / f"{identifier}.jsonl").read_bytes(), f"{identifier}.jsonl"))
            if self.command == "PUT":
                if path == "/api/settings":
                    try:
                        settings = validate_settings(self.json_body())
                    except ValueError as exc:
                        raise APIError(str(exc)) from exc
                    with store.db:
                        store.set_meta("settings", settings)
                    return self.send_data(200, store.state())
                if path.startswith("/api/investigations/"):
                    state = store.state()
                    identifier = unquote(path.rsplit("/", 1)[-1])
                    if identifier not in {a["id"] for a in state["alerts"]}:
                        raise APIError("This alert is not in the current detection results.", 404)
                    record = self.json_body()
                    if set(record) != {"status", "notes"} or not isinstance(record.get("status"), str) or record.get("status") not in {"open", "investigating", "closed"}:
                        raise APIError("Supply notes and status: open, investigating or closed.")
                    if not isinstance(record["notes"], str) or len(record["notes"]) > MAX_NOTES:
                        raise APIError("Analyst notes must be text of at most 20,000 characters.")
                    try:
                        record["notes"].encode("utf-8")
                    except UnicodeError as exc:
                        raise APIError("Analyst notes must contain valid Unicode text.") from exc
                    with store.db:
                        store.db.execute("INSERT OR REPLACE INTO investigations VALUES (?,?,?,?)",
                                         (state["dataset"]["id"], identifier, record["status"], record["notes"]))
                    return self.send_data(200, record)
        raise APIError("Not found.", 404)

    def handle_request(self):
        try:
            self.dispatch()
        except APIError as exc:
            self.send_data(exc.status, {"error": str(exc)})
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            self.close_connection = True
        except Exception:
            self.send_data(500, {"error": "Unexpected server error. Restart the application and check the dataset format."})

    do_GET = do_HEAD = do_POST = do_PUT = do_DELETE = do_OPTIONS = handle_request


class BlueLensServer(ThreadingHTTPServer):
    daemon_threads = True

    def server_close(self):
        super().server_close()
        with self.store.lock:
            self.store.db.close()


def create_server(host="127.0.0.1", port=0, db_path=".bluelens/bluelens.sqlite3"):
    server = BlueLensServer((host, port), Handler)
    server.store = Store(db_path)
    return server
