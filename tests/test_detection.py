"""Positive, negative and boundary tests without a third-party test runner."""
from collections import Counter
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import random
import subprocess
import sys
import unittest

from bluelens.detection import DEFAULT_SETTINGS, MAX_LINE_BYTES, detect, parse_jsonl, validate_settings

ROOT = Path(__file__).resolve().parents[1]
BASE = datetime(2026, 1, 15, 8, tzinfo=timezone.utc)


def row(seconds=0, user="aya.demo", source_ip="192.0.2.10", result="failure", **extra):
    return {"timestamp": (BASE + timedelta(seconds=seconds)).isoformat(),
            "host": "lab-auth-01", "user": user, "source_ip": source_ip,
            "event_type": "authentication", "result": result, **extra}


def parse(rows):
    return parse_jsonl("\n".join(json.dumps(r) for r in rows).encode())


def alerts(rows, rule=None, settings=None):
    result = parse(rows)
    assert not result["errors"], result["errors"]
    found = detect(result["events"], settings)
    return [a for a in found if a["rule_id"] == rule] if rule else found


class ParsingTests(unittest.TestCase):
    def test_timezone_normalization_and_raw_preservation(self):
        original = row(timestamp="2026-01-15T13:00:00+05:00", note={"hello": "<script>alert(1)</script>"})
        raw = "  " + json.dumps(original, ensure_ascii=False)
        result = parse_jsonl(("\n" + raw + "\r\n").encode())
        self.assertEqual([], result["errors"])
        event = result["events"][0]
        self.assertEqual(2, event["id"])
        self.assertEqual(2, event["line_number"])
        self.assertEqual("2026-01-15T08:00:00Z", event["timestamp"])
        self.assertEqual(original, event["raw"])
        self.assertEqual(raw, event["raw_line"])

    def test_ipv6_is_normalized_without_changing_original(self):
        item = row(source_ip="2001:0db8:0000:0000:0000:0000:0000:0001")
        event = parse([item])["events"][0]
        self.assertEqual("2001:db8::1", event["source_ip"])
        self.assertEqual(item["source_ip"], event["raw"]["source_ip"])

    def test_empty_and_whitespace(self):
        for raw in (b"", b"\n\n", b" \t\r\n "):
            with self.subTest(raw=raw):
                self.assertEqual({"events": [], "errors": []}, parse_jsonl(raw))

    def test_invalid_timestamps(self):
        values = ["2026-01-15T08:00:00", "2026-01-15", "2026-01-15 08:00:00Z",
                  "2026-01-15T08:00:00-00:00", "2026-01-15T08:00:00+24:00",
                  "2026-02-30T08:00:00Z", "2026-01-15T25:00:00Z",
                  "2026-01-15T08:00:00.1234567Z", "0001-01-01T00:00:00+05:00"]
        for value in values:
            with self.subTest(value=value):
                result = parse([row(timestamp=value)])
                self.assertEqual(0, len(result["events"]))
                self.assertIn("timestamp", result["errors"][0]["message"])

    def test_valid_fractional_seconds_and_negative_offset(self):
        result = parse([row(timestamp="2026-01-15T05:00:00.000001-03:00")])
        self.assertEqual("2026-01-15T08:00:00.000001Z", result["events"][0]["timestamp"])

    def test_required_fields_and_field_types(self):
        for key in row():
            missing = row()
            del missing[key]
            for item in (missing, {**row(), key: 123}, {**row(), key: " "}):
                with self.subTest(key=key, item=item):
                    result = parse([item])
                    self.assertFalse(result["events"])
                    self.assertIn(key, result["errors"][0]["message"])

    def test_bad_ip_enum_length_control_characters(self):
        examples = [row(source_ip="999.1.2.3"), row(source_ip="2001:db8::1%eth0"),
                    row(source_ip="192.000.2.1"), row(event_type="logout"), row(result="ok"),
                    row(user="x" * 256), row(host="lab\x00host"), row(user="line\nbreak")]
        for item in examples:
            with self.subTest(item=item):
                self.assertEqual(1, len(parse([item])["errors"]))

    def test_invalid_json_duplicate_keys_and_nonfinite_numbers(self):
        values = [b"[]", b"null", b'{"a":1,"a":2}', b'{"note":NaN}',
                  b'{"note":Infinity}', b'{"note":1e400}', b'{"note":"\\ud800"}', b"{oops"]
        for value in values:
            with self.subTest(value=value):
                result = parse_jsonl(value)
                self.assertFalse(result["events"])
                self.assertEqual(1, len(result["errors"]))

    def test_partial_damage_retains_original_line_numbers(self):
        content = json.dumps(row()).encode() + b"\n{oops\n\xff\n" + json.dumps(row(10)).encode()
        result = parse_jsonl(content)
        self.assertEqual([1, 4], [e["id"] for e in result["events"]])
        self.assertEqual([2, 3], [e["line_number"] for e in result["errors"]])
        self.assertIn("UTF-8", result["errors"][1]["message"])

    def test_large_line_and_deep_nesting_are_errors(self):
        self.assertIn("exceeds", parse_jsonl(b"x" * (MAX_LINE_BYTES + 1))["errors"][0]["message"])
        result = parse_jsonl(b'[' * 1500 + b']' * 1500)
        self.assertEqual(1, len(result["errors"]))


class DetectorTests(unittest.TestCase):
    def test_brute_force_positive_and_consolidated_evidence(self):
        found = alerts([row(n * 10) for n in range(8)], "brute_force")
        self.assertEqual(1, len(found))
        self.assertEqual(list(range(1, 9)), found[0]["evidence_ids"])
        self.assertEqual(8, found[0]["peak_count"])

    def test_brute_force_below_threshold(self):
        self.assertFalse(alerts([row(n * 10) for n in range(4)], "brute_force"))

    def test_brute_force_window_exact_and_one_microsecond_outside(self):
        for end, count in ((300, 1), (300.000001, 0)):
            with self.subTest(end=end):
                self.assertEqual(count, len(alerts([row(t) for t in (0, 60, 120, 180, end)], "brute_force")))

    def test_brute_force_pairs_do_not_cross_ip_or_username(self):
        rows = [row(n, user=f"u{n}.demo") for n in range(5)]
        rows += [row(10 + n, source_ip=f"192.0.2.{20+n}") for n in range(5)]
        self.assertFalse(alerts(rows, "brute_force"))

    def test_brute_force_counts_across_hosts(self):
        rows = [row(n, host=f"host-{n}") for n in range(5)]
        self.assertEqual(1, len(alerts(rows, "brute_force")))

    def test_nonoverlapping_bursts_produce_separate_alerts(self):
        rows = [row(n) for n in range(5)] + [row(1000 + n) for n in range(5)]
        self.assertEqual(2, len(alerts(rows, "brute_force")))

    def test_merged_bursts_keep_a_valid_threshold_witness(self):
        rows = [row(n * 60) for n in range(20)]
        alert = alerts(rows, "brute_force")[0]
        self.assertEqual(20, len(alert["evidence_ids"]))
        events = {e["id"]: e for e in parse(rows)["events"]}
        witness = [events[i] for i in alert["witness_ids"]]
        duration = datetime.fromisoformat(witness[-1]["timestamp"]) - datetime.fromisoformat(witness[0]["timestamp"])
        self.assertGreaterEqual(len(witness), DEFAULT_SETTINGS["brute_force_threshold"])
        self.assertLessEqual(duration.total_seconds(), DEFAULT_SETTINGS["brute_force_window_seconds"])

    def test_spray_positive_distinct_accounts(self):
        found = alerts([row(n * 60, user=f"u{n}.demo") for n in range(5)], "password_spray")
        self.assertEqual(1, len(found))
        self.assertEqual(5, len(found[0]["users"]))
        self.assertEqual("T1110.003", found[0]["mitre"]["id"])

    def test_spray_counts_unique_users_not_attempts(self):
        self.assertFalse(alerts([row(n, user=f"u{n%3}.demo") for n in range(30)], "password_spray"))

    def test_spray_window_exact_and_outside(self):
        for end, count in ((300, 1), (301, 0)):
            with self.subTest(end=end):
                rows = [row(t, user=f"u{n}.demo") for n, t in enumerate((0, 100, 200, end))]
                self.assertEqual(count, len(alerts(rows, "password_spray")))

    def test_spray_does_not_cross_source_ips_or_count_successes(self):
        rows = [row(n, user=f"u{n}.demo", source_ip=f"192.0.2.{n+10}") for n in range(10)]
        rows += [row(n, user=f"s{n}.demo", result="success") for n in range(10)]
        self.assertFalse(alerts(rows, "password_spray"))

    def test_success_after_failures_positive(self):
        found = alerts([row(0), row(10), row(20), row(30, result="success")], "success_after_failures")
        self.assertEqual(1, len(found))
        self.assertEqual([1, 2, 3, 4], found[0]["evidence_ids"])
        self.assertEqual("high", found[0]["severity"])

    def test_success_after_failures_negative(self):
        cases = [[], [row()], [row(0), row(10), row(20)],
                 [row(0), row(10), row(20, result="success")],
                 [row(0), row(10), row(20), row(30, result="success", user="other.demo")],
                 [row(0), row(10), row(20), row(30, result="success", source_ip="192.0.2.11")]]
        for rows in cases:
            with self.subTest(rows=rows):
                self.assertFalse(alerts(rows, "success_after_failures"))

    def test_success_window_exact_and_outside(self):
        for end, count in ((600, 1), (600.000001, 0)):
            with self.subTest(end=end):
                rows = [row(0), row(200), row(400), row(end, result="success")]
                self.assertEqual(count, len(alerts(rows, "success_after_failures")))

    def test_success_resets_previous_failures(self):
        rows = [row(i * 10, result="success" if i in (2, 5) else "failure") for i in range(6)]
        self.assertFalse(alerts(rows, "success_after_failures"))

    def test_equal_timestamp_failures_do_not_imply_order(self):
        rows = [row(0), row(0), row(0), row(0, result="success"), row(10, result="success")]
        self.assertFalse(alerts(rows, "success_after_failures"))
        rows.reverse()
        self.assertFalse(alerts(rows, "success_after_failures"))

    def test_same_success_is_not_reused_for_next_sequence(self):
        rows = [row(0), row(10), row(20), row(30, result="success"), row(40, result="success")]
        self.assertEqual(1, len(alerts(rows, "success_after_failures")))

    def test_offsets_and_shuffled_order_do_not_change_detections(self):
        rows = [row(n * 20) for n in range(5)] + [row(120, result="success")]
        rows[0]["timestamp"] = "2026-01-15T13:00:00+05:00"
        rows[2]["timestamp"] = "2026-01-15T05:00:40-03:00"
        before = Counter(a["rule_id"] for a in alerts(rows))
        random.Random(27).shuffle(rows)
        self.assertEqual(before, Counter(a["rule_id"] for a in alerts(rows)))
        self.assertEqual({"brute_force": 1, "success_after_failures": 1}, dict(before))

    def test_settings_change_and_data_change_recompute(self):
        rows = [row(n) for n in range(5)]
        self.assertEqual(1, len(alerts(rows, "brute_force")))
        self.assertFalse(alerts(rows, "brute_force", {"brute_force_threshold": 6}))
        self.assertFalse(alerts(rows[:-1], "brute_force"))
        self.assertFalse(alerts(rows, "brute_force", {"brute_force_window_seconds": 1}))

    def test_alert_ids_are_deterministic_for_same_input(self):
        rows = [row(n) for n in range(5)]
        self.assertEqual(alerts(rows), alerts(rows))

    def test_empty_input_zero_alerts(self):
        self.assertEqual([], detect([]))

    def test_settings_validation(self):
        for overrides in ({"extra": 1}, {"brute_force_threshold": True},
                          {"spray_threshold": 0}, {"success_threshold": 10001},
                          {"success_window_seconds": 86401}, {"spray_threshold": 4.0}, []):
            with self.subTest(overrides=overrides):
                with self.assertRaises(ValueError):
                    validate_settings(overrides)
        self.assertEqual(DEFAULT_SETTINGS, validate_settings())


class FixtureTests(unittest.TestCase):
    def test_independent_expected_outputs_and_evidence_links(self):
        expected = json.loads((ROOT / "data/expected.json").read_text())
        for name, prediction in expected["datasets"].items():
            with self.subTest(dataset=name):
                parsed = parse_jsonl((ROOT / "data" / f"{name}.jsonl").read_bytes())
                found = detect(parsed["events"], expected["settings"])
                counts = Counter(a["rule_id"] for a in found)
                self.assertEqual(prediction["events"], len(parsed["events"]))
                self.assertEqual(prediction["errors"], len(parsed["errors"]))
                self.assertEqual(prediction["alerts"], {rule: counts[rule] for rule in prediction["alerts"]})
                identifiers = {e["id"] for e in parsed["events"]}
                for alert in found:
                    self.assertTrue(set(alert["evidence_ids"]) <= identifiers)
                    self.assertTrue(set(alert["witness_ids"]) <= set(alert["evidence_ids"]))
                    self.assertIn("hypothesis", alert["explanation"])

    def test_generator_is_reproducible(self):
        paths = sorted((ROOT / "data").glob("*.json*"))
        before = {p.name: p.read_bytes() for p in paths}
        subprocess.run([sys.executable, "scripts/generate_data.py"], cwd=ROOT, check=True)
        self.assertEqual(before, {p.name: p.read_bytes() for p in paths})


if __name__ == "__main__":
    unittest.main()
