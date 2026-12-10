"""Durable local workspace: datasets, settings and analyst case records in SQLite.

The schema version is tracked with ``PRAGMA user_version``. Version 0 is the 1.0
layout, which recorded no version. Migrations only add tables and columns, so a
database created by an earlier release keeps every dataset, note and status.
"""
from __future__ import annotations

from datetime import UTC, datetime
from hashlib import sha256
import json
from pathlib import Path
import sqlite3
import threading

from . import __version__
from .detection import DEFAULT_SETTINGS, MAX_LINE_BYTES, detect, parse_jsonl, rule_catalog, summarize, validate_settings

SCHEMA_VERSION = 2
MAX_UPLOAD_BYTES = 2 * 1024 * 1024
MAX_LINES = 10_000
MAX_NOTES = 20_000
MAX_HISTORY = 50
STATUSES = ("open", "investigating", "closed")
UTF8_BOM = b"\xef\xbb\xbf"
PACKAGE_DIR = Path(__file__).resolve().parent
SAMPLES = [
    {"id": "suspicious", "name": "Suspicious activity",
     "description": "Three patterns to investigate; all identities are fictional."},
    {"id": "normal", "name": "Routine sign-ins", "description": "Ordinary activity with occasional mistakes."},
    {"id": "boundary", "name": "Window boundaries",
     "description": "Exact thresholds, time zones and out-of-order events."},
    {"id": "malformed", "name": "Validation lab", "description": "Valid events mixed with damaged lines."},
    {"id": "empty", "name": "Empty dataset", "description": "Zero events and zero suspicions."},
]
SAMPLE_IDS = frozenset(sample["id"] for sample in SAMPLES)


class APIError(Exception):
    """A problem with the request that is safe to show to the analyst."""

    def __init__(self, message: str, status: int = 400):
        self.status = status
        super().__init__(message)


def utc_now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def sample_dir() -> Path:
    """Bundled samples when installed as a package, otherwise the repository's data/."""
    bundled = PACKAGE_DIR / "samples"
    return bundled if bundled.is_dir() else PACKAGE_DIR.parent / "data"


def physical_line_count(content: bytes) -> int:
    """Count lines exactly as the parser splits them: on LF, ignoring a final terminator."""
    if not content:
        return 0
    return content.count(b"\n") + (0 if content.endswith(b"\n") else 1)


def clean_name(name) -> str:
    """Keep only a printable base name; it is shown to the analyst as plain text."""
    base = str(name).replace("\\", "/").split("/")[-1]
    base = "".join(ch for ch in base if ch.isprintable()).strip()[:200]
    return base or "upload.jsonl"


class Store:
    """All persistence. Callers hold ``lock`` around every method."""

    def __init__(self, db_path):
        memory = str(db_path) == ":memory:"
        if not memory:
            Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        self.path = ":memory:" if memory else str(Path(db_path).resolve())
        self.lock = threading.RLock()
        self.db = sqlite3.connect(str(db_path), check_same_thread=False)
        self._cache_key = None
        self._cache = None
        try:
            self.db.execute("PRAGMA journal_mode=WAL")
            self.db.execute("PRAGMA busy_timeout=5000")
            self._migrate()
        except Exception:
            self.db.close()
            raise

    # ----------------------------------------------------------------- schema
    def _columns(self, table: str) -> set:
        return {row[1] for row in self.db.execute(f"PRAGMA table_info({table})")}

    def _migrate(self) -> None:
        version = self.db.execute("PRAGMA user_version").fetchone()[0]
        if version > SCHEMA_VERSION:
            raise RuntimeError(
                f"This database uses schema {version}, newer than this BlueLens release supports "
                f"({SCHEMA_VERSION}). Update BlueLens or choose another --db file.")
        if version == SCHEMA_VERSION:
            return
        self.db.execute("BEGIN IMMEDIATE")
        try:
            # 1.0 layout. CREATE IF NOT EXISTS leaves existing 1.0 tables untouched.
            self.db.execute("CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
            self.db.execute("""CREATE TABLE IF NOT EXISTS datasets (
                id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL,
                events TEXT NOT NULL, errors TEXT NOT NULL)""")
            self.db.execute("""CREATE TABLE IF NOT EXISTS investigations (
                dataset_id TEXT NOT NULL, alert_id TEXT NOT NULL,
                status TEXT NOT NULL, notes TEXT NOT NULL,
                PRIMARY KEY (dataset_id, alert_id))""")
            # 2.0: dataset library metadata, save times and an append-only case history.
            additions = {
                "datasets": (("event_count", "INTEGER"), ("error_count", "INTEGER"),
                             ("size_bytes", "INTEGER"), ("source", "TEXT"), ("last_opened_at", "TEXT"),
                             ("opened_seq", "INTEGER")),
                "investigations": (("updated_at", "TEXT"),),
            }
            for table, columns in additions.items():
                existing = self._columns(table)
                for column, kind in columns:
                    if column not in existing:
                        self.db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {kind}")
            self.db.execute("""CREATE TABLE IF NOT EXISTS investigation_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                dataset_id TEXT NOT NULL, alert_id TEXT NOT NULL,
                status TEXT NOT NULL, notes TEXT NOT NULL, saved_at TEXT NOT NULL)""")
            self.db.execute("""CREATE INDEX IF NOT EXISTS investigation_history_case
                ON investigation_history (dataset_id, alert_id, id)""")
            sample_files = {f"{identifier}.jsonl" for identifier in SAMPLE_IDS}
            legacy = self.db.execute(
                "SELECT id, name, created_at, events, errors FROM datasets WHERE event_count IS NULL").fetchall()
            for identifier, name, created, events, errors in legacy:
                self.db.execute(
                    "UPDATE datasets SET event_count=?, error_count=?, source=COALESCE(source, ?), "
                    "last_opened_at=COALESCE(last_opened_at, ?) WHERE id=?",
                    (len(json.loads(events)), len(json.loads(errors)),
                     "sample" if name in sample_files else "upload", created, identifier))
            self.db.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
            self.db.execute("COMMIT")
        except BaseException:
            self.db.execute("ROLLBACK")
            raise

    def close(self) -> None:
        with self.lock:
            self.db.close()

    # --------------------------------------------------------------- metadata
    def meta(self, key, fallback=None):
        row = self.db.execute("SELECT value FROM metadata WHERE key=?", (key,)).fetchone()
        return json.loads(row[0]) if row else fallback

    def set_meta(self, key, value) -> None:
        self.db.execute("INSERT OR REPLACE INTO metadata VALUES (?,?)", (key, json.dumps(value)))

    def settings(self) -> dict:
        try:
            return validate_settings(self.meta("settings", DEFAULT_SETTINGS))
        except ValueError:
            return dict(DEFAULT_SETTINGS)  # A hand-edited database must not lock the analyst out.

    def save_settings(self, overrides) -> dict:
        settings = validate_settings(overrides)
        with self.db:
            self.set_meta("settings", settings)
        return settings

    # --------------------------------------------------------------- analysis
    def analysis(self) -> dict:
        """Active dataset, its events and alerts; cached per (dataset, settings)."""
        settings = self.settings()
        active = self.meta("active")
        key = (active, tuple(sorted(settings.items())))
        if key == self._cache_key:
            return self._cache
        row = None
        if active:
            row = self.db.execute("SELECT events, errors FROM datasets WHERE id=?", (active,)).fetchone()
        events = json.loads(row[0]) if row else []
        errors = json.loads(row[1]) if row else []
        self._cache = {"active": active if row else None, "events": events, "errors": errors,
                       "alerts": detect(events, settings), "settings": settings}
        self._cache_key = key
        return self._cache

    def preview(self, overrides) -> dict:
        """Alert counts for proposed settings, without saving them."""
        current = self.analysis()
        proposed = detect(current["events"], validate_settings(overrides))
        def count(alerts):
            return {rule["id"]: sum(a["rule_id"] == rule["id"] for a in alerts) for rule in rule_catalog()}

        return {"proposed": count(proposed), "current": count(current["alerts"]),
                "proposed_total": len(proposed), "current_total": len(current["alerts"])}

    def state(self) -> dict:
        current = self.analysis()
        dataset, investigations = None, {}
        if current["active"]:
            dataset = self.dataset(current["active"])
            dataset["errors"] = current["errors"]
            investigations = self.investigations(current["active"])
        return {
            "version": __version__,
            "dataset": dataset,
            "events": current["events"],
            "alerts": current["alerts"],
            "settings": current["settings"],
            "defaults": dict(DEFAULT_SETTINGS),
            "rules": rule_catalog(),
            "samples": SAMPLES,
            "datasets": self.datasets(),
            "investigations": investigations,
            "stats": summarize(current["events"]),
            "limits": {"max_upload_bytes": MAX_UPLOAD_BYTES, "max_lines": MAX_LINES,
                       "max_line_bytes": MAX_LINE_BYTES, "max_notes": MAX_NOTES},
        }

    # --------------------------------------------------------------- datasets
    _DATASET_COLUMNS = "id, name, created_at, last_opened_at, event_count, error_count, size_bytes, source"

    @staticmethod
    def _dataset_dict(row, active=None) -> dict:
        keys = ("id", "name", "created_at", "last_opened_at", "event_count", "error_count", "size_bytes", "source")
        record = dict(zip(keys, row, strict=True))
        if active is not None:
            record["active"] = record["id"] == active
        return record

    def dataset(self, identifier) -> dict | None:
        row = self.db.execute(f"SELECT {self._DATASET_COLUMNS} FROM datasets WHERE id=?", (identifier,)).fetchone()
        return self._dataset_dict(row) if row else None

    def datasets(self) -> list:
        active = self.meta("active")
        # opened_seq is monotonic, so ordering never depends on clock resolution.
        rows = self.db.execute(f"SELECT {self._DATASET_COLUMNS} FROM datasets "
                               "ORDER BY opened_seq IS NULL, opened_seq DESC, created_at DESC")
        return [self._dataset_dict(row, active or "") for row in rows]

    def ingest(self, content: bytes, name, source: str = "upload") -> str:
        """Validate and store a JSONL file, make it active and return its SHA-256 identity."""
        if len(content) > MAX_UPLOAD_BYTES:
            raise APIError("File exceeds the 2 MiB upload limit.", 413)
        if physical_line_count(content) > MAX_LINES:
            raise APIError("File exceeds the 10,000 physical-line limit.", 413)
        if content.startswith((b"\xff\xfe", b"\xfe\xff")):
            raise APIError("This file is UTF-16 encoded, as PowerShell's > redirection produces. "
                           "Save it as UTF-8 JSONL; the current dataset was not changed.")
        body = content[len(UTF8_BOM):] if content.startswith(UTF8_BOM) else content
        try:
            body.decode("utf-8")
        except UnicodeError as exc:
            raise APIError("File is not valid UTF-8. "
                           "Save it as UTF-8 JSONL; the current dataset was not changed.") from exc
        try:
            parsed = parse_jsonl(body)
        except (UnicodeError, ValueError) as exc:
            raise APIError(str(exc)) from exc
        # Content-addressed identity restores notes when the exact file is loaded again.
        identifier = sha256(content).hexdigest()
        now = utc_now()
        with self.db:
            self.db.execute(
                "INSERT OR IGNORE INTO datasets (id, name, created_at, events, errors, event_count, "
                "error_count, size_bytes, source, last_opened_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                (identifier, clean_name(name), now, json.dumps(parsed["events"]), json.dumps(parsed["errors"]),
                 len(parsed["events"]), len(parsed["errors"]), len(content), source, now))
            self.db.execute("UPDATE datasets SET size_bytes=COALESCE(size_bytes, ?) WHERE id=?",
                            (len(content), identifier))
            self._touch(identifier)
            self.set_meta("active", identifier)
        return identifier

    def load_sample(self, identifier: str) -> str:
        if identifier not in SAMPLE_IDS:
            raise APIError("Unknown training dataset.", 404)
        content = (sample_dir() / f"{identifier}.jsonl").read_bytes()
        return self.ingest(content, f"{identifier}.jsonl", source="sample")

    def _touch(self, identifier) -> None:
        self.db.execute("UPDATE datasets SET last_opened_at=?, opened_seq=(SELECT COALESCE(MAX(opened_seq), 0) + 1 "
                        "FROM datasets) WHERE id=?", (utc_now(), identifier))

    def _require_dataset(self, identifier) -> None:
        if not self.db.execute("SELECT 1 FROM datasets WHERE id=?", (identifier,)).fetchone():
            raise APIError("This dataset is not in the local library.", 404)

    def activate(self, identifier) -> None:
        self._require_dataset(identifier)
        with self.db:
            self._touch(identifier)
            self.set_meta("active", identifier)

    def delete(self, identifier) -> None:
        """Remove a dataset with its notes and history. Nothing else is touched."""
        self._require_dataset(identifier)
        with self.db:
            for table, column in (("datasets", "id"), ("investigations", "dataset_id"),
                                  ("investigation_history", "dataset_id")):
                self.db.execute(f"DELETE FROM {table} WHERE {column}=?", (identifier,))
            if self.meta("active") == identifier:
                self.set_meta("active", None)

    # --------------------------------------------------------- investigations
    def _history(self, dataset_id, alert_id=None) -> dict:
        query = "SELECT alert_id, status, notes, saved_at FROM investigation_history WHERE dataset_id=?"
        values = [dataset_id]
        if alert_id is not None:
            query += " AND alert_id=?"
            values.append(alert_id)
        history = {}
        for alert, status, notes, saved_at in self.db.execute(query + " ORDER BY id DESC", values):
            entries = history.setdefault(alert, [])
            if len(entries) < MAX_HISTORY:
                entries.append({"status": status, "saved_at": saved_at,
                                "notes_length": len(notes), "notes_preview": notes[:160]})
        return history

    def investigations(self, dataset_id) -> dict:
        history = self._history(dataset_id)
        rows = self.db.execute("SELECT alert_id, status, notes, updated_at FROM investigations WHERE dataset_id=?",
                               (dataset_id,))
        return {alert: {"status": status, "notes": notes, "updated_at": updated,
                        "history": history.get(alert, [])} for alert, status, notes, updated in rows}

    def save_investigation(self, alert_id: str, record) -> dict:
        current = self.analysis()
        if not current["active"] or alert_id not in {alert["id"] for alert in current["alerts"]}:
            raise APIError("This alert is not in the current detection results.", 404)
        if (not isinstance(record, dict) or set(record) != {"status", "notes"}
                or not isinstance(record.get("status"), str) or record["status"] not in STATUSES):
            raise APIError("Supply notes and status: open, investigating or closed.")
        notes = record["notes"]
        if not isinstance(notes, str) or len(notes) > MAX_NOTES:
            raise APIError("Analyst notes must be text of at most 20,000 characters.")
        try:
            notes.encode("utf-8")
        except UnicodeError as exc:
            raise APIError("Analyst notes must contain valid Unicode text.") from exc
        dataset_id, now = current["active"], utc_now()
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO investigations (dataset_id, alert_id, status, notes, updated_at) "
                            "VALUES (?,?,?,?,?)", (dataset_id, alert_id, record["status"], notes, now))
            last = self.db.execute("SELECT status, notes FROM investigation_history WHERE dataset_id=? AND alert_id=? "
                                   "ORDER BY id DESC LIMIT 1", (dataset_id, alert_id)).fetchone()
            if last != (record["status"], notes):
                self.db.execute("INSERT INTO investigation_history (dataset_id, alert_id, status, notes, saved_at) "
                                "VALUES (?,?,?,?,?)", (dataset_id, alert_id, record["status"], notes, now))
        return {"status": record["status"], "notes": notes, "updated_at": now,
                "history": self._history(dataset_id, alert_id).get(alert_id, [])}
