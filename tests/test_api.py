"""End-to-end HTTP checks using the real server and isolated SQLite databases.

Run with ``python -m unittest discover -s tests -v``. No network services or
third-party packages are required; requests stay on an ephemeral loopback port.
"""

from __future__ import annotations

import http.client
import json
from pathlib import Path
import re
import tempfile
import threading
import unittest

from bluelens.server import create_server

ROOT = Path(__file__).resolve().parents[1]


def event(minute: int = 0, *, user: str = "student.alma", result: str = "failure", host: str = "lab-auth-01") -> dict:
    return {
        "timestamp": f"2026-01-12T08:{minute:02d}:00+00:00",
        "host": host,
        "user": user,
        "source_ip": "192.0.2.44",
        "event_type": "authentication",
        "result": result,
    }


def jsonl(events: list[dict]) -> bytes:
    return ("\n".join(json.dumps(row, ensure_ascii=False) for row in events) + ("\n" if events else "")).encode("utf-8")


class HTTPTests(unittest.TestCase):
    def setUp(self) -> None:
        self.directory = tempfile.TemporaryDirectory()
        self.db = str(Path(self.directory.name) / "test.sqlite3")
        self.start_server()

    def start_server(self) -> None:
        self.server = create_server(host="127.0.0.1", port=0, db_path=self.db)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.port = self.server.server_address[1]

    def stop_server(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)

    def tearDown(self) -> None:
        self.stop_server()
        self.directory.cleanup()

    def request(self, method: str, path: str, body: bytes | dict | None = None, headers: dict | None = None):
        request_headers = dict(headers or {})
        if isinstance(body, dict):
            body = json.dumps(body).encode("utf-8")
            request_headers.setdefault("Content-Type", "application/json")
        elif body is not None:
            request_headers.setdefault("Content-Type", "application/octet-stream")
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            connection.request(method, path, body=body, headers=request_headers)
            response = connection.getresponse()
            data = response.read()
            return response.status, dict(response.getheaders()), data
        finally:
            connection.close()

    def api(self, method: str, path: str, body=None, status: int = 200, headers=None):
        actual, _, data = self.request(method, path, body, headers)
        self.assertEqual(actual, status, data[:1000].decode("utf-8", errors="replace"))
        return json.loads(data)

    def upload(self, rows: list[dict]):
        return self.api("POST", "/api/upload?name=practice.jsonl", jsonl(rows))

    def suspicious(self, host: str = "lab-auth-01"):
        return self.upload([event(i, host=host) for i in range(5)] + [event(5, result="success", host=host)])

    def test_empty_initial_state_and_empty_upload(self):
        initial = self.api("GET", "/api/state")
        self.assertEqual(initial["events"], [])
        self.assertEqual(initial["alerts"], [])
        self.assertEqual(initial["stats"]["total"], 0)
        self.suspicious()
        state = self.upload([])
        self.assertEqual(state["events"], [])
        self.assertEqual(state["alerts"], [])
        self.assertEqual(state["stats"]["total"], 0)
        self.assertEqual(state["stats"]["success"], 0)
        self.assertEqual(state["stats"]["failure"], 0)

    def test_complete_investigation_flow_and_restart(self):
        state = self.suspicious()
        self.assertEqual(state["stats"]["total"], 6)
        self.assertEqual(state["stats"]["failure"], 5)
        self.assertEqual(state["stats"]["success"], 1)
        self.assertTrue(state["alerts"])
        by_id = {row["id"]: row for row in state["events"]}
        for alert in state["alerts"]:
            self.assertTrue(alert["evidence_ids"])
            for identifier in alert["evidence_ids"]:
                self.assertIn(identifier, by_id)
                self.assertIn("raw", by_id[identifier])
                self.assertIn("raw_line", by_id[identifier])
                self.assertGreater(by_id[identifier]["line_number"], 0)
        alert = state["alerts"][0]
        note = {"status": "investigating", "notes": "Hypothesis: a stale lab password. Verify with the account owner."}
        saved = self.api("PUT", f"/api/investigations/{alert['id']}", note)
        self.assertEqual(saved["status"], note["status"])
        self.assertEqual(saved["notes"], note["notes"])
        self.stop_server()
        self.start_server()
        reopened = self.api("GET", "/api/state")
        self.assertEqual(reopened["dataset"]["id"], state["dataset"]["id"])
        self.assertEqual(reopened["investigations"][alert["id"]]["notes"], note["notes"])
        self.assertEqual(reopened["investigations"][alert["id"]]["status"], "investigating")
        status, headers, body = self.request("GET", f"/api/reports/{alert['id']}")
        self.assertEqual(status, 200)
        self.assertIn("text/html", headers.get("Content-Type", ""))
        self.assertIn("attachment", headers.get("Content-Disposition", ""))
        report = body.decode("utf-8")
        for required in ("Evidence", "Timeline", "Hypotheses", "Limitations", "Next steps", note["notes"]):
            self.assertIn(required.lower(), report.lower())
        self.assertIn("192.0.2.44", report)

    def test_settings_recalculate_and_retain_notes(self):
        state = self.suspicious()
        identifier = state["alerts"][0]["id"]
        self.api("PUT", f"/api/investigations/{identifier}", {"status": "closed", "notes": "Reviewed."})
        settings = dict(state["settings"])
        raised = dict(settings, brute_force_threshold=20, spray_threshold=20, success_threshold=20)
        result = self.api("PUT", "/api/settings", raised)
        self.assertEqual(result["alerts"], [])
        self.assertEqual(result["stats"]["total"], 6)
        restored = self.api("PUT", "/api/settings", settings)
        self.assertIn(identifier, [alert["id"] for alert in restored["alerts"]])
        self.assertEqual(restored["investigations"][identifier]["notes"], "Reviewed.")
        self.stop_server()
        self.start_server()
        self.assertEqual(self.api("GET", "/api/state")["settings"], settings)

    def test_changed_data_changes_findings(self):
        suspicious = self.suspicious()
        self.assertTrue(suspicious["alerts"])
        normal = self.upload([event(0, result="success")])
        self.assertEqual(normal["alerts"], [])
        self.assertEqual(normal["stats"]["total"], 1)

    def test_notes_are_isolated_by_dataset(self):
        first = self.suspicious()
        identifier = first["alerts"][0]["id"]
        self.api("PUT", f"/api/investigations/{identifier}", {"status": "closed", "notes": "First import only."})
        other = self.suspicious(host="different-host")
        self.assertNotEqual(other["dataset"]["id"], first["dataset"]["id"])
        for record in other["investigations"].values():
            self.assertNotEqual(record.get("notes"), "First import only.")

    def test_malformed_rows_preserve_good_rows_and_source_lines(self):
        body = jsonl([event(0)]) + b'{broken JSON}\n' + jsonl([event(1, result="success")])
        state = self.api("POST", "/api/upload?name=mixed.jsonl", body)
        self.assertEqual(len(state["events"]), 2)
        self.assertEqual([row["line_number"] for row in state["events"]], [1, 3])
        errors = state["dataset"]["errors"]
        self.assertEqual(len(errors), 1)
        self.assertEqual(errors[0]["line_number"], 2)
        self.assertTrue(errors[0]["message"])
        self.assertEqual(errors[0]["raw_line"], "{broken JSON}")

    def test_invalid_utf8_rejected_without_replacing_data(self):
        state = self.suspicious()
        self.api("POST", "/api/upload?name=invalid.jsonl", b"\xff\xfe\xff", status=400)
        after = self.api("GET", "/api/state")
        self.assertEqual(after["dataset"]["id"], state["dataset"]["id"])

    def test_oversized_declared_body_rejected_before_read(self):
        # A safe server rejects from the header; it must not wait for 2 MiB.
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
        try:
            connection.putrequest("POST", "/api/upload?name=too-large.jsonl")
            connection.putheader("Content-Type", "application/octet-stream")
            connection.putheader("Content-Length", str(2 * 1024 * 1024 + 1))
            connection.endheaders()
            response = connection.getresponse()
            self.assertEqual(response.status, 413)
            response.read()
        finally:
            connection.close()

    def test_physical_line_limit(self):
        status, _, _ = self.request("POST", "/api/upload?name=too-many-lines.jsonl", b"\n" * 10001)
        self.assertIn(status, (400, 413))

    def test_maximum_event_count_has_complete_evidence(self):
        # The maximum permitted line count remains below the independent byte
        # limit. Identical source rows count separately by documented design.
        body = jsonl([event(0)]) * 10000
        self.assertLessEqual(len(body), 2 * 1024 * 1024)
        state = self.api("POST", "/api/upload?name=maximum.jsonl", body)
        self.assertEqual(state["stats"]["total"], 10000)
        self.assertEqual(len(state["alerts"]), 1)
        alert = state["alerts"][0]
        self.assertEqual(alert["rule_id"], "brute_force")
        self.assertEqual(set(alert["evidence_ids"]), set(range(1, 10001)))
        status, _, report = self.request("GET", f"/api/reports/{alert['id']}")
        self.assertEqual(status, 200)
        self.assertIn(b'Original line 10000', report)
        self.assertEqual(report.count(b'<article id="line-'), 10000)

    def test_missing_content_length_and_chunked_rejected(self):
        for chunked in (False, True):
            with self.subTest(chunked=chunked):
                connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
                try:
                    connection.putrequest("POST", "/api/upload?name=stream.jsonl")
                    if chunked:
                        connection.putheader("Transfer-Encoding", "chunked")
                    connection.endheaders()
                    response = connection.getresponse()
                    self.assertIn(response.status, (400, 411, 501))
                    response.read()
                finally:
                    connection.close()

    def test_invalid_lengths_rejected(self):
        for value in ("-1", "not-a-number"):
            with self.subTest(value=value):
                status, _, _ = self.request("POST", "/api/upload", b"", {"Content-Length": value})
                self.assertEqual(status, 400)

    def test_invalid_settings_are_atomic(self):
        before = self.api("GET", "/api/state")["settings"]
        for patch in ({"brute_force_threshold": 0}, {"spray_threshold": -1}, {"success_threshold": True}, {"success_window_seconds": "60"}, {"unknown": 42}):
            with self.subTest(patch=patch):
                self.api("PUT", "/api/settings", dict(before, **patch), status=400)
                self.assertEqual(self.api("GET", "/api/state")["settings"], before)

    def test_invalid_json_body(self):
        self.api("PUT", "/api/settings", b"{", status=400, headers={"Content-Type": "application/json"})
        self.api("PUT", "/api/settings", b"[]", status=400, headers={"Content-Type": "application/json"})

    def test_invalid_investigation_and_unknown_alert(self):
        alert = self.suspicious()["alerts"][0]
        self.api("PUT", f"/api/investigations/{alert['id']}", {"status": "hacked", "notes": ""}, status=400)
        self.api("PUT", f"/api/investigations/{alert['id']}", {"status": [], "notes": ""}, status=400)
        self.api("PUT", f"/api/investigations/{alert['id']}", {"status": "open", "notes": {"unexpected": "object"}}, status=400)
        self.api("PUT", f"/api/investigations/{alert['id']}", {"status": "open", "notes": "\ud800"}, status=400)
        self.api("PUT", f"/api/investigations/{alert['id']}", {"status": "open", "notes": "x" * 20001}, status=400)
        self.api("PUT", "/api/investigations/not-an-alert", {"status": "open", "notes": ""}, status=404)
        self.api("GET", "/api/reports/not-an-alert", status=404)

    def test_report_orders_fractional_timestamps_chronologically(self):
        rows = [event(0) for _ in range(5)]
        stamps = ["2026-01-12T08:00:00.500Z", "2026-01-12T08:00:00Z", "2026-01-12T08:00:00.750Z", "2026-01-12T08:00:01Z", "2026-01-12T08:00:02Z"]
        for row, stamp in zip(rows, stamps, strict=True):
            row["timestamp"] = stamp
        alert = self.upload(rows)["alerts"][0]
        status, _, body = self.request("GET", f"/api/reports/{alert['id']}")
        self.assertEqual(status, 200)
        report = body.decode("utf-8")
        positions = [report.index(f'href="#line-{line}"') for line in (2, 1, 3, 4, 5)]
        self.assertEqual(positions, sorted(positions))

    def test_malformed_origin_is_a_client_error(self):
        status, _, _ = self.request("POST", "/api/upload", b"", {"Origin": "http://[malformed"})
        self.assertIn(status, (400, 403))

    def test_report_escapes_log_fields_and_analyst_notes(self):
        hostile = '<img src=x onerror="alert(1)"> & <script>alert(2)</script>'
        state = self.upload([event(i, user=hostile) for i in range(5)])
        alert = state["alerts"][0]
        self.api("PUT", f"/api/investigations/{alert['id']}", {"status": "investigating", "notes": hostile})
        status, headers, body = self.request("GET", f"/api/reports/{alert['id']}")
        self.assertEqual(status, 200)
        report = body.decode("utf-8")
        self.assertNotIn("<img src=x", report)
        self.assertNotIn("<script>alert(2)</script>", report)
        self.assertIn("&lt;img", report)
        self.assertIn("&lt;script&gt;", report)
        self.assertEqual(headers.get("X-Content-Type-Options"), "nosniff")

    def test_cross_origin_mutation_and_foreign_host_rejected(self):
        for origin in ("https://evil.example", "null"):
            with self.subTest(origin=origin):
                status, _, _ = self.request("POST", "/api/upload", b"", {"Origin": origin})
                self.assertEqual(status, 403)
        status, _, _ = self.request("GET", "/api/state", headers={"Host": "attacker.invalid"})
        self.assertIn(status, (400, 403))
        self.api("POST", "/api/upload", b"", headers={"Origin": f"http://127.0.0.1:{self.port}"})

    def test_static_ui_headers_unknown_paths_and_traversal(self):
        status, headers, body = self.request("GET", "/")
        self.assertEqual(status, 200)
        self.assertIn(b"BlueLens", body)
        self.assertIn("text/html", headers.get("Content-Type", ""))
        self.assertEqual(headers.get("X-Content-Type-Options"), "nosniff")
        self.assertIn("default-src", headers.get("Content-Security-Policy", ""))
        self.api("GET", "/api/not-a-route", status=404)
        for path in ("/../server.py", "/%2e%2e/server.py", "/data/test.sqlite3"):
            with self.subTest(path=path):
                self.assertEqual(self.request("GET", path)[0], 404)

    def test_built_in_samples_and_no_unknown_sample(self):
        samples = self.api("GET", "/api/state")["samples"]
        sample_ids = {sample["id"] for sample in samples}
        self.assertTrue({"normal", "suspicious", "boundary", "empty", "malformed"}.issubset(sample_ids))
        self.assertTrue(self.api("POST", "/api/samples/suspicious", b"")["alerts"])
        empty = self.api("POST", "/api/samples/empty", b"")
        self.assertEqual(empty["events"], [])
        self.assertEqual(empty["alerts"], [])
        self.api("POST", "/api/samples/unknown", b"", status=404)


class FrontendSafetyTests(unittest.TestCase):
    STATIC = ROOT / "bluelens" / "static"

    def test_no_unsafe_dom_rendering_sinks(self):
        # This static check supplements, but does not replace, browser QA
        # (scripts/check_frontend.mjs and scripts/browser_check.mjs).
        scripts = sorted(self.STATIC.glob("*.js"))
        self.assertGreaterEqual(len(scripts), 2)
        for path in scripts:
            with self.subTest(script=path.name):
                source = path.read_text(encoding="utf-8")
                self.assertNotRegex(source, r"\.(?:innerHTML|outerHTML)\b")
                self.assertNotRegex(source, r"\b(?:eval|document\.write)\s*\(")
                self.assertNotRegex(source, r"new\s+Function\b")
                self.assertNotIn("insertAdjacentHTML", source)
                # The CSP has no 'unsafe-inline' for styles: style only through the CSSOM.
                self.assertNotRegex(source, r"setAttribute\(\s*['\"]style['\"]")

    def test_page_has_no_inline_code(self):
        page = (self.STATIC / "index.html").read_text(encoding="utf-8")
        self.assertNotRegex(page, r"<script(?![^>]*\bsrc=)[^>]*>")  # every script is an external file
        self.assertNotRegex(page, r"\sstyle\s*=")
        self.assertNotRegex(page, r"\son[a-z]+\s*=")
        # i18n.js must run before app.js, which reads what it defines.
        self.assertLess(page.index('src="/i18n.js"'), page.index('src="/app.js"'))
        for name in re.findall(r'(?:src|href)="/([^"]+)"', page):
            self.assertTrue((self.STATIC / name).is_file(), name)


if __name__ == "__main__":
    unittest.main()
