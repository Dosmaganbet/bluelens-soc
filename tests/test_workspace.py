"""Workspace features added in 2.0: migrations, library, exports, history, reports.

Every HTTP check runs against a real server on an ephemeral loopback port with a
temporary SQLite database; nothing here needs network access or extra packages.
"""
from __future__ import annotations

import contextlib
import csv
import http.client
import io
import json
import os
from pathlib import Path
import signal
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from bluelens import __main__ as cli
from bluelens import server as server_module
from bluelens.detection import DEFAULT_SETTINGS, RULES, detect, parse_jsonl
from bluelens.guidance import GUIDANCE, explanation
from bluelens.reports import csv_cell, duration, plural
from bluelens.server import create_server
from bluelens.store import SCHEMA_VERSION, Store, clean_name, physical_line_count

try:
    from test_windows_import import event_xml
except ImportError:  # Run as ``python -m unittest tests.test_workspace``.
    from tests.test_windows_import import event_xml

ROOT = Path(__file__).resolve().parents[1]


def event(minute=0, *, user="student.alma", result="failure", host="lab-auth-01", ip="192.0.2.44"):
    return {"timestamp": f"2026-01-12T08:{minute:02d}:00+00:00", "host": host, "user": user,
            "source_ip": ip, "event_type": "authentication", "result": result}


def jsonl(rows):
    return ("\n".join(json.dumps(row, ensure_ascii=False) for row in rows) + ("\n" if rows else "")).encode("utf-8")


SUSPICIOUS = [event(i) for i in range(5)] + [event(5, result="success")]


class ServerCase(unittest.TestCase):
    allowed_hosts = ()

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.db = str(Path(self.directory.name) / "workspace.sqlite3")
        self.start_server()

    def start_server(self):
        self.server = create_server(host="127.0.0.1", port=0, db_path=self.db, allowed_hosts=self.allowed_hosts)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.port = self.server.server_address[1]

    def stop_server(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)

    def tearDown(self):
        self.stop_server()
        self.directory.cleanup()

    def request(self, method, path, body=None, headers=None):
        headers = dict(headers or {})
        if isinstance(body, dict):
            body = json.dumps(body).encode()
            headers.setdefault("Content-Type", "application/json")
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            connection.request(method, path, body=body, headers=headers)
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            connection.close()

    def api(self, method, path, body=None, status=200, headers=None):
        actual, _, data = self.request(method, path, body, headers)
        self.assertEqual(actual, status, data[:600].decode("utf-8", "replace"))
        return json.loads(data)

    def upload(self, rows, name="practice.jsonl"):
        return self.api("POST", f"/api/upload?name={name}", jsonl(rows))


class MigrationTests(unittest.TestCase):
    def test_version_1_database_keeps_datasets_notes_and_settings(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "v1.sqlite3"
            parsed = parse_jsonl(jsonl(SUSPICIOUS))
            alert = detect(parsed["events"])[0]
            legacy = sqlite3.connect(path)
            legacy.executescript("""
                CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                CREATE TABLE datasets (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL,
                                       events TEXT NOT NULL, errors TEXT NOT NULL);
                CREATE TABLE investigations (dataset_id TEXT NOT NULL, alert_id TEXT NOT NULL,
                                             status TEXT NOT NULL, notes TEXT NOT NULL,
                                             PRIMARY KEY (dataset_id, alert_id));
            """)
            legacy.execute("INSERT INTO datasets VALUES (?,?,?,?,?)",
                           ("a" * 64, "suspicious.jsonl", "2026-10-23T10:00:00+00:00",
                            json.dumps(parsed["events"]), json.dumps([{"line_number": 9, "message": "x", "raw_line": "x"}])))
            legacy.execute("INSERT INTO investigations VALUES (?,?,?,?)", ("a" * 64, alert["id"], "closed", "Kept from 1.0."))
            legacy.execute("INSERT INTO metadata VALUES (?,?)", ("active", json.dumps("a" * 64)))
            legacy.execute("INSERT INTO metadata VALUES (?,?)", ("settings", json.dumps(dict(DEFAULT_SETTINGS, spray_threshold=6))))
            legacy.commit()
            legacy.close()

            store = Store(path)
            try:
                self.assertEqual(store.db.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
                state = store.state()
                self.assertEqual(state["dataset"]["id"], "a" * 64)
                self.assertEqual(state["dataset"]["event_count"], len(parsed["events"]))
                self.assertEqual(state["dataset"]["error_count"], 1)
                self.assertEqual(state["dataset"]["source"], "sample")
                self.assertEqual(state["dataset"]["last_opened_at"], "2026-10-23T10:00:00+00:00")
                self.assertEqual(state["settings"]["spray_threshold"], 6)
                record = state["investigations"][alert["id"]]
                self.assertEqual((record["status"], record["notes"], record["history"]), ("closed", "Kept from 1.0.", []))
            finally:
                store.close()
            # Re-opening a migrated database is a no-op.
            Store(path).close()

    def test_newer_schema_is_refused_without_changes(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "future.sqlite3"
            future = sqlite3.connect(path)
            future.execute(f"PRAGMA user_version = {SCHEMA_VERSION + 1}")
            future.close()
            with self.assertRaisesRegex(RuntimeError, "newer"):
                Store(path)

    def test_invalid_stored_settings_fall_back_to_defaults(self):
        store = Store(":memory:")
        try:
            with store.db:
                store.set_meta("settings", {"brute_force_threshold": 0})
            self.assertEqual(store.state()["settings"], DEFAULT_SETTINGS)
        finally:
            store.close()


class HelperTests(unittest.TestCase):
    def test_physical_line_count_matches_parser_splitting(self):
        for content, expected in ((b"", 0), (b"a", 1), (b"a\n", 1), (b"a\nb", 2), (b"a\r\nb\r\n", 2), (b"a\rb", 1)):
            with self.subTest(content=content):
                self.assertEqual(physical_line_count(content), expected)

    def test_clean_name_strips_paths_and_control_characters(self):
        self.assertEqual(clean_name("C:\\Users\\me\\logs\\auth.jsonl"), "auth.jsonl")
        self.assertEqual(clean_name("../../etc/pass\x00wd\x1b[31m.jsonl"), "passwd[31m.jsonl")
        self.assertEqual(clean_name("   "), "upload.jsonl")

    def test_csv_cells_neutralize_formulas_but_keep_numbers(self):
        self.assertEqual(csv_cell("=HYPERLINK(\"http://x\")"), "'=HYPERLINK(\"http://x\")")
        for value in ("+1", "-cmd", "@SUM(A1)", "\tx"):
            self.assertTrue(csv_cell(value).startswith("'"))
        self.assertEqual(csv_cell(-5), "-5")
        self.assertEqual(csv_cell("lab-auth-01"), "lab-auth-01")
        self.assertEqual(csv_cell(None), "")

    def test_duration_is_readable_in_both_languages(self):
        self.assertEqual(duration(45), "45 s")
        self.assertEqual(duration(300), "5 min")
        self.assertEqual(duration(75), "1 min 15 s")
        self.assertEqual(duration(86400), "24 h")
        self.assertEqual(duration(300, "ru"), "5 мин")

    def test_plural_forms_follow_english_and_russian_rules(self):
        english = {"one": "{n} line", "other": "{n} lines"}
        russian = {"one": "{n} строка", "few": "{n} строки", "many": "{n} строк"}
        self.assertEqual([plural("en", n, english) for n in (0, 1, 2)], ["0 lines", "1 line", "2 lines"])
        self.assertEqual([plural("ru", n, russian) for n in (1, 2, 5, 11, 12, 21, 22, 25, 111)],
                         ["1 строка", "2 строки", "5 строк", "11 строк", "12 строк", "21 строка", "22 строки",
                          "25 строк", "111 строк"])
        self.assertEqual(plural("en", 0, {"zero": "none", "one": "{n} x", "other": "{n} xs"}), "none")

    def test_guidance_covers_every_rule_and_matches_detector_text(self):
        for lang in ("en", "ru"):
            self.assertEqual(set(GUIDANCE[lang]["rules"]), {rule["id"] for rule in RULES})
        for name in ("suspicious", "boundary"):
            parsed = parse_jsonl((ROOT / "data" / f"{name}.jsonl").read_bytes())
            for alert in detect(parsed["events"]):
                self.assertEqual(explanation(alert, "en"), alert["explanation"])
                self.assertIn("гипотеза", explanation(alert, "ru"))


class LibraryTests(ServerCase):
    def test_state_exposes_catalog_limits_and_capabilities(self):
        state = self.api("GET", "/api/state")
        self.assertEqual([rule["id"] for rule in state["rules"]], [rule["id"] for rule in RULES])
        self.assertEqual(state["defaults"], DEFAULT_SETTINGS)
        for rule in state["rules"]:
            self.assertEqual(rule["defaults"]["threshold"], DEFAULT_SETTINGS[rule["threshold_setting"]])
        self.assertEqual(state["limits"]["max_upload_bytes"], 2 * 1024 * 1024)
        self.assertIn("windows_import", state["capabilities"])
        self.assertEqual(set(state["guidance"]), {"en", "ru"})
        self.assertEqual(state["datasets"], [])
        self.assertEqual(self.api("GET", "/api/health")["status"], "ok")

    def test_switch_between_imported_datasets_and_keep_notes(self):
        first = self.upload(SUSPICIOUS, "first.jsonl")
        alert_id = first["alerts"][0]["id"]
        self.api("PUT", f"/api/investigations/{alert_id}", {"status": "investigating", "notes": "First dataset note."})
        second = self.upload([event(0, result="success")], "second.jsonl")
        self.assertEqual(second["dataset"]["name"], "second.jsonl")
        library = second["datasets"]
        self.assertEqual([item["name"] for item in library], ["second.jsonl", "first.jsonl"])
        self.assertEqual([item["active"] for item in library], [True, False])
        self.assertEqual(library[1]["event_count"], 6)
        self.assertEqual(library[1]["source"], "upload")
        self.assertEqual(library[1]["size_bytes"], len(jsonl(SUSPICIOUS)))
        reopened = self.api("POST", f"/api/datasets/{first['dataset']['id']}/activate", b"")
        self.assertEqual(reopened["dataset"]["id"], first["dataset"]["id"])
        self.assertEqual(reopened["investigations"][alert_id]["notes"], "First dataset note.")
        self.assertEqual(self.api("GET", "/api/datasets")[0]["id"], first["dataset"]["id"])

    def test_delete_dataset_removes_its_notes_only(self):
        first = self.upload(SUSPICIOUS, "first.jsonl")
        alert_id = first["alerts"][0]["id"]
        self.api("PUT", f"/api/investigations/{alert_id}", {"status": "closed", "notes": "Delete me."})
        second = self.upload(SUSPICIOUS + [event(9)], "second.jsonl")
        self.api("PUT", f"/api/investigations/{second['alerts'][0]['id']}", {"status": "open", "notes": "Keep me."})
        after = self.api("DELETE", f"/api/datasets/{first['dataset']['id']}")
        self.assertEqual(after["dataset"]["id"], second["dataset"]["id"])
        self.assertEqual([item["id"] for item in after["datasets"]], [second["dataset"]["id"]])
        self.api("DELETE", f"/api/datasets/{first['dataset']['id']}", status=404)
        self.api("POST", f"/api/datasets/{first['dataset']['id']}/activate", b"", status=404)
        gone = self.api("DELETE", f"/api/datasets/{second['dataset']['id']}")
        self.assertIsNone(gone["dataset"])
        self.assertEqual((gone["events"], gone["alerts"], gone["datasets"]), ([], [], []))
        again = self.upload(SUSPICIOUS, "first.jsonl")  # Same bytes, same identity: no stale notes return.
        self.assertEqual(again["investigations"], {})
        with contextlib.closing(sqlite3.connect(self.db)) as db:  # Windows cannot delete an open database file.
            rows = db.execute("SELECT COUNT(*) FROM investigation_history").fetchone()[0]
        self.assertEqual(rows, 0)

    def test_library_mutations_require_same_origin(self):
        state = self.upload(SUSPICIOUS)
        identifier = state["dataset"]["id"]
        evil = {"Origin": "https://evil.example"}
        self.api("DELETE", f"/api/datasets/{identifier}", headers=evil, status=403)
        self.api("POST", f"/api/datasets/{identifier}/activate", b"", headers=evil, status=403)
        self.api("POST", "/api/settings/preview", {"spray_threshold": 2}, headers={"Sec-Fetch-Site": "cross-site"}, status=403)
        self.assertEqual(self.api("GET", "/api/state")["dataset"]["id"], identifier)

    def test_unknown_or_malformed_routes(self):
        self.api("DELETE", "/api/datasets/not-a-hash", status=404)
        self.api("GET", "/api/upload", status=405)
        self.api("POST", "/api/state", b"", status=405)
        self.api("GET", "/api/export/events.csv", status=404)  # No dataset loaded yet.
        self.api("GET", "/api/reports/summary", status=404)

    def test_static_assets_have_types_and_strict_policy(self):
        for path, kind in (("/app.js", "text/javascript"), ("/i18n.js", "text/javascript"),
                           ("/styles.css", "text/css"), ("/favicon.svg", "image/svg+xml")):
            with self.subTest(path=path):
                status, headers, body = self.request("GET", path)
                self.assertEqual(status, 200)
                self.assertTrue(headers["Content-Type"].startswith(kind))
                self.assertTrue(body)
        _, headers, _ = self.request("GET", "/")
        policy = headers["Content-Security-Policy"]
        self.assertIn("default-src 'none'", policy)
        self.assertNotIn("unsafe-inline", policy)
        self.assertNotIn("unsafe-eval", policy)
        self.assertEqual(headers["Cross-Origin-Opener-Policy"], "same-origin")
        self.assertEqual(headers["Server"], f"BlueLens/{server_module.__version__}")


class ImportTests(ServerCase):
    def test_utf8_bom_is_accepted_and_line_numbers_are_kept(self):
        state = self.api("POST", "/api/upload?name=bom.jsonl", b"\xef\xbb\xbf" + jsonl(SUSPICIOUS))
        self.assertEqual(state["stats"]["total"], 6)
        self.assertEqual(state["dataset"]["errors"], [])
        first = state["events"][0]
        self.assertEqual(first["line_number"], 1)
        self.assertFalse(first["raw_line"].startswith("\ufeff"))

    def test_utf16_upload_gets_a_specific_message_and_changes_nothing(self):
        before = self.upload(SUSPICIOUS)
        status, _, data = self.request("POST", "/api/upload?name=utf16.jsonl", "\ufeff{}".encode("utf-16-le"))
        self.assertEqual(status, 400)
        self.assertIn("UTF-16", json.loads(data)["error"])
        self.assertEqual(self.api("GET", "/api/state")["dataset"]["id"], before["dataset"]["id"])

    def test_upload_name_is_reduced_to_a_printable_base_name(self):
        state = self.api("POST", "/api/upload?name=..%2F..%2Fsecret%0A.jsonl", jsonl(SUSPICIOUS))
        self.assertEqual(state["dataset"]["name"], "secret.jsonl")


class InvestigationTests(ServerCase):
    def test_history_records_changes_and_skips_identical_saves(self):
        alert_id = self.upload(SUSPICIOUS)["alerts"][0]["id"]
        path = f"/api/investigations/{alert_id}"
        first = self.api("PUT", path, {"status": "investigating", "notes": "Started."})
        self.assertTrue(first["updated_at"].endswith("Z"))
        self.assertEqual(len(first["history"]), 1)
        self.assertEqual(len(self.api("PUT", path, {"status": "investigating", "notes": "Started."})["history"]), 1)
        latest = self.api("PUT", path, {"status": "closed", "notes": "Benign: stale password on a lab client."})
        self.assertEqual([item["status"] for item in latest["history"]], ["closed", "investigating"])
        self.assertEqual(latest["history"][0]["notes_length"], len("Benign: stale password on a lab client."))
        self.stop_server()
        self.start_server()
        record = self.api("GET", "/api/state")["investigations"][alert_id]
        self.assertEqual(record["status"], "closed")
        self.assertEqual(len(record["history"]), 2)

    def test_settings_preview_counts_without_saving(self):
        state = self.upload(SUSPICIOUS)
        preview = self.api("POST", "/api/settings/preview", dict(state["settings"], brute_force_threshold=10, success_threshold=1))
        self.assertEqual(preview["current"]["brute_force"], 1)
        self.assertEqual(preview["proposed"]["brute_force"], 0)
        self.assertEqual(preview["proposed_total"], sum(preview["proposed"].values()))
        self.assertEqual(self.api("GET", "/api/state")["settings"], state["settings"])
        self.api("POST", "/api/settings/preview", {"brute_force_threshold": 0}, status=400)
        self.api("POST", "/api/settings/preview", {"unknown": 1}, status=400)


class ExportTests(ServerCase):
    hostile = '=HYPERLINK("http://attacker.invalid","open")'

    def rows(self, path):
        status, headers, body = self.request("GET", path)
        self.assertEqual(status, 200, body[:300])
        self.assertTrue(headers["Content-Type"].startswith("text/csv"))
        self.assertIn("attachment", headers["Content-Disposition"])
        self.assertTrue(body.startswith(b"\xef\xbb\xbf"))
        return list(csv.reader(io.StringIO(body.decode("utf-8-sig"))))

    def test_event_csv_neutralizes_formulas_and_applies_filters(self):
        state = self.upload([event(i, user=self.hostile) for i in range(5)] + [event(30, user="ok.user", result="success")])
        rows = self.rows("/api/export/events.csv")
        self.assertEqual(rows[0][:7], ["line_number", "timestamp_utc", "host", "user", "source_ip", "event_type", "result"])
        self.assertEqual(len(rows), 7)
        self.assertTrue(all(row[3].startswith("'=") for row in rows[1:6]))
        self.assertEqual(rows[1][7], state["alerts"][0]["id"])
        self.assertEqual(len(self.rows("/api/export/events.csv?result=success")), 2)
        self.assertEqual(len(self.rows("/api/export/events.csv?linked=1")), 6)
        self.assertEqual(len(self.rows("/api/export/events.csv?q=ok.user")), 2)
        self.assertEqual(len(self.rows("/api/export/events.csv?ip=198.51.100.1")), 1)

    def test_alert_csv_includes_case_status_and_notes(self):
        alert_id = self.upload(SUSPICIOUS)["alerts"][0]["id"]
        self.api("PUT", f"/api/investigations/{alert_id}", {"status": "closed", "notes": "@SUM(1+1) reviewed"})
        rows = self.rows("/api/export/alerts.csv")
        by_id = {row[0]: row for row in rows[1:]}
        self.assertEqual(by_id[alert_id][4], "closed")
        self.assertEqual(by_id[alert_id][18], "'@SUM(1+1) reviewed")


class ReportTests(ServerCase):
    def test_summary_report_lists_alerts_escapes_and_supports_russian(self):
        hostile = '<img src=x onerror="alert(1)">'
        state = self.upload([event(i, user=hostile) for i in range(5)] + [event(5, user=hostile, result="success")])
        for alert in state["alerts"]:
            self.api("PUT", f"/api/investigations/{alert['id']}", {"status": "investigating", "notes": hostile})
        status, headers, body = self.request("GET", "/api/reports/summary")
        self.assertEqual(status, 200)
        self.assertIn("attachment", headers["Content-Disposition"])
        report = body.decode("utf-8")
        self.assertNotIn("<img src=x", report)
        self.assertIn("&lt;img", report)
        self.assertNotIn("<script", report)
        for alert in state["alerts"]:
            self.assertIn(alert["rule_name"], report)
        self.assertIn("Investigating 2", report)
        russian = self.request("GET", "/api/reports/summary?lang=ru")[2].decode("utf-8")
        self.assertIn('lang="ru"', russian)
        self.assertIn("Сводка расследования", russian)
        fallback = self.request("GET", "/api/reports/summary?lang=xx")[2].decode("utf-8")
        self.assertIn('lang="en"', fallback)

    def test_alert_report_in_russian_keeps_evidence_anchors_and_history(self):
        alert = self.upload(SUSPICIOUS)["alerts"][0]
        self.api("PUT", f"/api/investigations/{alert['id']}", {"status": "closed", "notes": "Проверено."})
        report = self.request("GET", f"/api/reports/{alert['id']}?lang=ru")[2].decode("utf-8")
        self.assertIn("Хронология и доказательства", report)
        self.assertIn("История кейса", report)
        self.assertIn("Проверено.", report)
        self.assertEqual(report.count('<article id="line-'), len(alert["evidence_ids"]))
        self.assertIn("Исходная строка 1", report)


    def test_reports_state_rule_logic_and_rejected_lines_in_plain_language(self):
        state = self.api("POST", "/api/upload?name=mixed.jsonl", jsonl(SUSPICIOUS) + b"not json\n")
        alert = next(a for a in state["alerts"] if a["rule_id"] == "brute_force")
        self.api("PUT", f"/api/investigations/{alert['id']}", {"status": "investigating", "notes": "x"})
        report = self.request("GET", f"/api/reports/{alert['id']}")[2].decode("utf-8")
        self.assertIn("Failed attempts ≥ 5 within 5 min", report)
        self.assertIn("1 line was rejected in this dataset", report)
        self.assertIn("<td>1 character</td>", report)
        self.assertIn('<td class="mono nw">192.0.2.44</td>', report)
        russian = self.request("GET", f"/api/reports/{alert['id']}?lang=ru")[2].decode("utf-8")
        self.assertIn("Неудачные попытки ≥ 5 за 5 мин", russian)
        self.assertIn("отклонена 1 строка", russian)
        self.assertIn("<td>1 символ</td>", russian)
        summary = self.request("GET", "/api/reports/summary")[2].decode("utf-8")
        self.assertIn('<span class="nw">2026-01-12T08:00:00Z</span> → <span class="nw">2026-01-12T08:05:00Z</span>',
                      summary)
        self.assertIn("1 line was rejected in this dataset", summary)


class HostTests(ServerCase):
    allowed_hosts = ("preview.local",)

    def test_configured_host_is_accepted_and_others_rejected(self):
        self.api("GET", "/api/state", headers={"Host": f"preview.local:{self.port}"})
        self.api("GET", "/api/state", headers={"Host": "terminal.local"}, status=403)
        self.api("GET", "/api/state", headers={"Host": f"localhost:{self.port}"})


class WindowsEndpointTests(ServerCase):
    def test_non_windows_hosts_explain_the_manual_route(self):
        with patch.object(server_module, "os", SimpleNamespace(name="posix")):
            status, _, data = self.request("POST", "/api/windows/import", {})
        self.assertEqual(status, 400)
        self.assertIn("manual export", json.loads(data)["error"])

    def test_windows_import_ingests_real_conversion_without_the_store_lock(self):
        records = [event_xml(timestamp=f"2026-10-23T08:00:{n:02d}.1234567Z", record_id=str(n + 1)) for n in range(5)]
        lock_free = []

        def probe():  # From another thread: an RLock would let the handler thread re-enter.
            acquired = self.server.store.lock.acquire(timeout=1)
            lock_free.append(acquired)
            if acquired:
                self.server.store.lock.release()

        def collect(hours, max_events, access_hint):
            worker = threading.Thread(target=probe)
            worker.start()
            worker.join()
            self.assertEqual((hours, max_events), (24, 100))
            self.assertIn("administrator", access_hint)
            return {"events": records, "limited": True}

        with patch.object(server_module, "os", SimpleNamespace(name="nt")), \
                patch.object(server_module.windows_import, "_collect_windows_events", side_effect=collect):
            state = self.api("POST", "/api/windows/import", {"hours": 24, "max_events": 100})
        self.assertEqual(lock_free, [True])
        self.assertTrue(state["capabilities"]["windows_import"])
        self.assertEqual(state["dataset"]["source"], "windows")
        self.assertTrue(state["dataset"]["name"].startswith("windows-security-"))
        self.assertEqual(state["windows_import"]["exported"], 5)
        self.assertTrue(state["windows_import"]["limited"])
        self.assertEqual({alert["rule_id"] for alert in state["alerts"]}, {"brute_force"})

    def test_empty_windows_snapshot_keeps_the_current_dataset(self):
        before = self.upload(SUSPICIOUS)
        with patch.object(server_module, "os", SimpleNamespace(name="nt")), \
                patch.object(server_module.windows_import, "_collect_windows_events",
                             return_value={"events": [event_xml(ip="-")], "limited": False}):
            state = self.api("POST", "/api/windows/import", {})
        self.assertEqual(state["dataset"]["id"], before["dataset"]["id"])
        self.assertEqual(state["windows_import"]["exported"], 0)
        self.assertEqual(state["windows_import"]["skipped"], {"missing_source_ip": 1})

    def test_windows_import_validates_options_and_reports_read_failures(self):
        with patch.object(server_module, "os", SimpleNamespace(name="nt")):
            for options in ({"hours": 0}, {"hours": True}, {"max_events": 10001}, {"extra": 1}):
                with self.subTest(options=options):
                    self.api("POST", "/api/windows/import", options, status=400)
            with patch.object(server_module.windows_import, "_collect_windows_events",
                              side_effect=RuntimeError("Could not read Windows Security events. Access is denied")):
                status, _, data = self.request("POST", "/api/windows/import", {})
        self.assertEqual(status, 502)
        self.assertIn("Access is denied", json.loads(data)["error"])


class CommandLineTests(unittest.TestCase):
    def test_busy_port_prints_a_helpful_message(self):
        with socket.socket() as busy, tempfile.TemporaryDirectory() as directory:
            busy.bind(("127.0.0.1", 0))
            busy.listen(1)
            port = busy.getsockname()[1]
            with contextlib.redirect_stderr(io.StringIO()) as errors:
                code = cli.main(["--port", str(port), "--db", str(Path(directory) / "x.sqlite3")])
        self.assertEqual(code, 1)
        self.assertIn("already in use", errors.getvalue())
        self.assertIn(f"--port {port + 1}", errors.getvalue())

    def test_invalid_port_is_rejected_before_binding(self):
        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(cli.main(["--port", "70000"]), 2)

    @unittest.skipIf(os.name == "nt", "POSIX signals")
    def test_sigterm_stops_the_server_cleanly(self):
        root = Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as directory:
            process = subprocess.Popen([sys.executable, "-m", "bluelens", "--port", "0", "--db", str(Path(directory) / "x.sqlite3")],
                                       cwd=root, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            try:
                while "Press Ctrl+C" not in (line := process.stdout.readline()):
                    if not line:
                        self.fail(f"BlueLens did not start: {process.stderr.read()}")
                process.send_signal(signal.SIGTERM)
                output, errors = process.communicate(timeout=10)
            finally:
                if process.poll() is None:
                    process.kill()
                    process.communicate()
        self.assertEqual(process.returncode, 0, errors)
        self.assertIn("Your workspace is saved", output)


if __name__ == "__main__":
    unittest.main()
