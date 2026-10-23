"""Offline tests for the real Windows Security-log adapter.

XML here is deliberately fictional test input. These checks do not claim that
PowerShell or a live Windows Security log was executed in the Linux build.
"""

from __future__ import annotations

import base64
import contextlib
import io
import json
from pathlib import Path
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from xml.sax.saxutils import escape, quoteattr

from bluelens.detection import detect, parse_jsonl
from bluelens import windows_import
from bluelens.windows_import import SkippedEvent, convert_event, export_xml_events


def event_xml(*, event_id="4625", logon_type="3", ip="192.0.2.10",
              user="aya.demo", domain="LAB", host="lab-laptop.example",
              timestamp="2026-10-23T08:00:00.1234567Z", record_id="1101",
              provider="Microsoft-Windows-Security-Auditing", channel="Security",
              reverse_fields=False, omit=(), extra=""):
    fields = [
        ("SubjectUserName", "SYSTEM"), ("SubjectDomainName", "NT AUTHORITY"),
        ("TargetUserName", user), ("TargetDomainName", domain),
        ("LogonType", logon_type), ("IpAddress", ip),
        ("Status", "0xc000006d"), ("SubStatus", "0xc000006a"),
        ("WorkstationName", "lab-client"), ("AuthenticationPackageName", "NTLM"),
    ]
    if reverse_fields:
        fields.reverse()
    data = "".join(f"<Data Name={quoteattr(name)}>{escape(value)}</Data>" for name, value in fields if name not in omit)
    return (
        '<Event xmlns="http://schemas.microsoft.com/win/2004/08/events/event">'
        '<System>'
        f'<Provider Name={quoteattr(provider)} Guid="{{54849625-5478-4994-A5BA-3E3B0328C30D}}"/>'
        f'<EventID>{escape(event_id)}</EventID><Version>2</Version>'
        f'<TimeCreated SystemTime={quoteattr(timestamp)}/>'
        f'<EventRecordID>{escape(record_id)}</EventRecordID>'
        f'<Channel>{escape(channel)}</Channel><Computer>{escape(host)}</Computer>'
        f'</System><EventData>{data}{extra}</EventData></Event>'
    )


class WindowsConversionTests(unittest.TestCase):
    def test_success_and_failure_keep_original_evidence_and_record_identity(self):
        for identifier, outcome in (("4624", "success"), ("4625", "failure")):
            with self.subTest(event_id=identifier):
                xml = event_xml(event_id=identifier)
                result = convert_event(xml)
                self.assertEqual(result["result"], outcome)
                self.assertEqual(result["event_type"], "authentication")
                self.assertEqual(result["host"], "lab-laptop.example")
                self.assertEqual(result["user"].casefold(), "lab\\aya.demo")
                self.assertEqual(result["source_ip"], "192.0.2.10")
                meta = result["windows_event"]
                self.assertEqual(str(meta["event_id"]), identifier)
                self.assertEqual(str(meta["record_id"]), "1101")
                self.assertEqual(str(meta["logon_type"]), "3")
                self.assertEqual(meta["provider"], "Microsoft-Windows-Security-Auditing")
                self.assertEqual(meta["channel"], "Security")
                self.assertEqual(meta["xml"], xml)
                self.assertEqual(meta["source_ip_original"], "192.0.2.10")
                self.assertEqual(meta["timestamp_original"], "2026-10-23T08:00:00.1234567Z")
                parsed = parse_jsonl((json.dumps(result) + "\n").encode())
                self.assertEqual(parsed["errors"], [])
                self.assertEqual(len(parsed["events"]), 1)
                self.assertEqual(parsed["events"][0]["raw"]["windows_event"]["xml"], xml)

    def test_named_fields_are_order_independent_and_use_target_identity(self):
        ordinary = convert_event(event_xml())
        reordered = convert_event(event_xml(reverse_fields=True))
        for key in ("timestamp", "host", "user", "source_ip", "event_type", "result"):
            self.assertEqual(ordinary[key], reordered[key])
        self.assertNotIn("SYSTEM", ordinary["user"])

    def test_remote_network_and_rdp_logon_types_are_supported(self):
        for kind in ("3", "10"):
            with self.subTest(logon_type=kind):
                self.assertEqual(str(convert_event(event_xml(logon_type=kind))["windows_event"]["logon_type"]), kind)

    def test_non_remote_logon_types_are_explicitly_skipped(self):
        for kind in ("2", "4", "5", "7", "8", "9", "11"):
            with self.subTest(logon_type=kind):
                with self.assertRaises(SkippedEvent) as caught:
                    convert_event(event_xml(logon_type=kind))
                self.assertIsInstance(caught.exception.reason, str)
                self.assertTrue(caught.exception.reason)

    def test_missing_local_and_unspecified_addresses_are_never_fabricated(self):
        for address in ("", "-", "127.0.0.1", "127.2.3.4", "::1", "0.0.0.0", "::", "::ffff:127.0.0.1", "::ffff:0.0.0.0"):
            with self.subTest(address=address):
                with self.assertRaises(SkippedEvent) as caught:
                    convert_event(event_xml(ip=address))
                self.assertTrue(caught.exception.reason)
        with self.assertRaises(SkippedEvent):
            convert_event(event_xml(omit=("IpAddress",)))

    def test_invalid_ip_is_rejected_and_lan_ip_is_supported(self):
        for address in ("not-an-address", "192.0.2.999", "192.0.2.1:443", "fe80::1%12"):
            with self.subTest(address=address):
                with self.assertRaises(ValueError):
                    convert_event(event_xml(ip=address))
        self.assertEqual(convert_event(event_xml(ip="10.20.30.40"))["source_ip"], "10.20.30.40")

    def test_ipv4_mapped_ipv6_normalizes_without_losing_source(self):
        original = "::ffff:192.0.2.10"
        converted = convert_event(event_xml(ip=original))
        self.assertEqual(converted["source_ip"], "192.0.2.10")
        self.assertEqual(converted["windows_event"]["source_ip_original"], original)
        self.assertEqual(convert_event(event_xml(ip="2001:0db8:0:0:0:0:0:12"))["source_ip"], "2001:db8::12")

    def test_fractional_timestamp_is_truncated_without_rounding(self):
        converted = convert_event(event_xml(timestamp="2026-10-23T08:00:00.9999999Z"))
        parsed = parse_jsonl(json.dumps(converted).encode())
        self.assertEqual(parsed["errors"], [])
        self.assertEqual(parsed["events"][0]["timestamp"], "2026-10-23T08:00:00.999999Z")

    def test_invalid_timestamp_or_missing_timezone_is_rejected(self):
        for stamp in ("2026-10-23T08:00:00", "2026-15-99T08:00:00Z", "2026-10-23T08:00:00+01:60", "not-a-time"):
            with self.subTest(timestamp=stamp):
                with self.assertRaises(ValueError):
                    convert_event(event_xml(timestamp=stamp))

    def test_missing_target_account_or_host_is_not_replaced_with_subject(self):
        for xml in (event_xml(omit=("TargetUserName",)), event_xml(user=""), event_xml(host="")):
            with self.subTest(xml=xml):
                with self.assertRaises(ValueError):
                    convert_event(xml)

    def test_unsupported_event_provider_and_channel_are_rejected(self):
        for xml in (event_xml(event_id="4776"), event_xml(provider="Unrelated-Provider"), event_xml(channel="Application")):
            with self.subTest(xml=xml):
                with self.assertRaises(ValueError):
                    convert_event(xml)

    def test_duplicate_named_fields_and_malformed_xml_are_rejected(self):
        for xml in ("<Event>", "not XML", event_xml(extra='<Data Name="IpAddress">198.51.100.9</Data>')):
            with self.subTest(xml=xml):
                with self.assertRaises(ValueError):
                    convert_event(xml)

    def test_dtd_and_entities_are_rejected(self):
        xml = '<!DOCTYPE Event [<!ENTITY source "192.0.2.10">]>' + event_xml().replace("192.0.2.10", "&source;")
        with self.assertRaises(ValueError):
            convert_event(xml)

    def test_same_name_in_different_domains_stays_distinct(self):
        first = convert_event(event_xml(domain="LAB-A"))
        second = convert_event(event_xml(domain="LAB-B"))
        self.assertNotEqual(first["user"], second["user"])

    def test_xml_text_content_remains_data(self):
        username = 'ая.demo <img src=x onerror="alert(1)"> & student'
        xml = event_xml(user=username)
        converted = convert_event(xml)
        self.assertIn(username, converted["user"])
        self.assertEqual(converted["windows_event"]["xml"], xml)
        parsed = parse_jsonl(json.dumps(converted, ensure_ascii=False).encode("utf-8"))
        self.assertEqual(parsed["errors"], [])


class WindowsExportTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.output = Path(self.directory.name) / "windows-real.jsonl"

    def tearDown(self):
        self.directory.cleanup()

    def test_exported_records_are_real_input_and_detectable(self):
        xml = [event_xml(timestamp=f"2026-10-23T08:00:{n:02d}.1234567Z", record_id=str(n + 1)) for n in range(5)]
        xml.append(event_xml(event_id="4624", timestamp="2026-10-23T08:00:10.1234567Z", record_id="6", ip="::ffff:192.0.2.10"))
        summary = export_xml_events(xml, self.output)
        self.assertEqual(summary["examined"], 6)
        self.assertEqual(summary["exported"], 6)
        self.assertEqual(sum(summary["skipped"].values()), 0)
        self.assertFalse(summary["limited"])
        self.assertEqual(Path(summary["output"]).resolve(), self.output.resolve())
        parsed = parse_jsonl(self.output.read_bytes())
        self.assertEqual(parsed["errors"], [])
        self.assertEqual(len(parsed["events"]), 6)
        self.assertEqual({a["rule_id"] for a in detect(parsed["events"])}, {"brute_force", "success_after_failures"})
        self.assertEqual([e["raw"]["windows_event"]["xml"] for e in parsed["events"]], xml)

    def test_skips_have_counted_reasons_and_no_synthetic_substitute(self):
        summary = export_xml_events([event_xml(), event_xml(ip="-"), event_xml(logon_type="2")], self.output)
        self.assertEqual(summary["examined"], 3)
        self.assertEqual(summary["exported"], 1)
        self.assertEqual(sum(summary["skipped"].values()), 2)
        self.assertTrue(all(isinstance(reason, str) and reason for reason in summary["skipped"]))
        self.assertEqual(len(parse_jsonl(self.output.read_bytes())["events"]), 1)

    def test_empty_collection_and_all_skipped_export_empty_files(self):
        for xml in ([], [event_xml(ip="-"), event_xml(logon_type="2")]):
            with self.subTest(input_count=len(xml)):
                summary = export_xml_events(xml, self.output)
                self.assertEqual(summary["exported"], 0)
                self.assertEqual(self.output.read_bytes(), b"")
                self.assertEqual(parse_jsonl(self.output.read_bytes())["events"], [])

    def test_over_limit_export_preserves_preexisting_output(self):
        previous = b"previous useful export\n"
        self.output.write_bytes(previous)
        with self.assertRaises(ValueError):
            export_xml_events([event_xml()], self.output, max_file_bytes=1)
        self.assertEqual(self.output.read_bytes(), previous)

    def test_exact_byte_limit_is_accepted_and_one_byte_less_is_rejected(self):
        xml = [event_xml(user="учебный.demo")]
        export_xml_events(xml, self.output)
        contents = self.output.read_bytes()
        self.assertFalse(contents.startswith(b"\xef\xbb\xbf"))
        summary = export_xml_events(xml, self.output, max_file_bytes=len(contents))
        self.assertEqual(summary["exported"], 1)
        self.assertEqual(self.output.read_bytes(), contents)
        with self.assertRaises(ValueError):
            export_xml_events(xml, self.output, max_file_bytes=len(contents) - 1)
        self.assertEqual(self.output.read_bytes(), contents)

    def test_collection_cap_is_explicit_in_summary(self):
        summary = export_xml_events([event_xml()], self.output, collection_limited=True)
        self.assertTrue(summary["limited"])
        self.assertEqual(summary["exported"], 1)

    def test_malformed_and_oversized_rows_have_counted_reasons(self):
        too_large = event_xml(extra='<Data Name="Extra">' + "x" * 70000 + '</Data>')
        summary = export_xml_events([event_xml(), "<malformed>", too_large], self.output)
        self.assertEqual(summary["exported"], 1)
        self.assertEqual(summary["skipped"]["malformed_event"], 1)
        self.assertEqual(sum(summary["skipped"].values()), 2)
        self.assertEqual(parse_jsonl(self.output.read_bytes())["errors"], [])

    def test_equal_timestamp_record_ids_have_numeric_order(self):
        export_xml_events([event_xml(record_id="10"), event_xml(record_id="2")], self.output)
        rows = [json.loads(line) for line in self.output.read_text().splitlines()]
        self.assertEqual([str(row["windows_event"]["record_id"]) for row in rows], ["2", "10"])


class WindowsNativeBoundaryTests(unittest.TestCase):
    """Mock the OS process boundary; live PowerShell must be checked on Windows."""

    def setUp(self):
        # Replace only the module reference. Mutating os.name globally would
        # incorrectly make pathlib select WindowsPath on the Linux test host.
        self.os_patch = patch.object(windows_import, "os", SimpleNamespace(name="nt", environ={"SystemRoot": r"C:\Windows"}))
        self.which_patch = patch.object(windows_import.shutil, "which", return_value=r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe")
        self.os_patch.start()
        self.which_patch.start()
        self.addCleanup(self.os_patch.stop)
        self.addCleanup(self.which_patch.stop)

    def native_result(self, payload=None, *, returncode=0, stderr=b""):
        return SimpleNamespace(returncode=returncode, stdout=json.dumps(payload if payload is not None else {"events": [], "limited": False}).encode("utf-8"), stderr=stderr)

    def test_native_query_is_local_read_only_filtered_before_cap(self):
        expected = {"events": [event_xml()], "limited": True}
        with patch.object(windows_import.subprocess, "run", return_value=self.native_result(expected)) as run:
            self.assertEqual(windows_import._collect_windows_events(168, 250), expected)
        command = run.call_args.args[0]
        self.assertIn("-NonInteractive", command)
        self.assertIn("-NoProfile", command)
        self.assertFalse(run.call_args.kwargs.get("shell", False))
        self.assertGreater(run.call_args.kwargs["timeout"], 0)
        script = base64.b64decode(command[command.index("-EncodedCommand") + 1]).decode("utf-16-le")
        self.assertIn("Get-WinEvent -LogName Security -FilterXPath $query -MaxEvents 251", script)
        self.assertIn("EventID=4624 or EventID=4625", script)
        self.assertIn("Data[@Name='LogonType']='3' or Data[@Name='LogonType']='10'", script)
        self.assertIn("Microsoft-Windows-Security-Auditing", script)
        self.assertIn("NoMatchingEventsFound", script)
        self.assertNotIn("-ComputerName", script)
        self.assertNotIn("-Credential", script)
        self.assertNotIn("Clear-EventLog", script)
        self.assertNotIn("Set-", script)

    def test_no_matches_is_empty_success_but_access_error_is_failure(self):
        with patch.object(windows_import.subprocess, "run", return_value=self.native_result()):
            self.assertEqual(windows_import._collect_windows_events(168, 250), {"events": [], "limited": False})
        with patch.object(windows_import.subprocess, "run", return_value=self.native_result(returncode=2, stderr=b"Access is denied")):
            with self.assertRaisesRegex(RuntimeError, "administrator"):
                windows_import._collect_windows_events(168, 250)

    def test_invalid_native_payload_never_becomes_empty_success(self):
        payloads = [[], {}, {"events": "one XML string", "limited": False}, {"events": [4], "limited": False}, {"events": [], "limited": "false"}, {"events": [event_xml(), event_xml()], "limited": False}]
        for payload in payloads:
            with self.subTest(payload_type=type(payload).__name__):
                with patch.object(windows_import.subprocess, "run", return_value=self.native_result(payload)):
                    with self.assertRaises(RuntimeError):
                        windows_import._collect_windows_events(1, 1)
        bad_json = SimpleNamespace(returncode=0, stdout=b"not JSON", stderr=b"")
        with patch.object(windows_import.subprocess, "run", return_value=bad_json):
            with self.assertRaises(RuntimeError):
                windows_import._collect_windows_events(1, 1)

    def test_timeout_fails_with_actionable_error(self):
        with patch.object(windows_import.subprocess, "run", side_effect=subprocess.TimeoutExpired("powershell", 120)):
            with self.assertRaisesRegex(RuntimeError, "timed out"):
                windows_import._collect_windows_events(168, 250)

    def test_invalid_limits_never_launch_powershell(self):
        for hours, count in ((0, 250), (721, 250), (True, 250), (168, 0), (168, 10001), (168, True)):
            with self.subTest(hours=hours, count=count):
                with patch.object(windows_import.subprocess, "run") as run:
                    with self.assertRaises(ValueError):
                        windows_import._collect_windows_events(hours, count)
                    run.assert_not_called()

    def test_cli_native_failure_preserves_previous_export(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "previous.jsonl"
            previous = b"previous useful export\n"
            target.write_bytes(previous)
            with patch.object(windows_import, "_collect_windows_events", side_effect=RuntimeError("Access denied")):
                with contextlib.redirect_stderr(io.StringIO()) as errors:
                    code = windows_import.main(["--output", str(target)])
            self.assertEqual(code, 1)
            self.assertIn("Export failed", errors.getvalue())
            self.assertEqual(target.read_bytes(), previous)

    def test_cli_empty_export_is_explicit_and_contains_no_demo_data(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "empty.jsonl"
            with patch.object(windows_import, "_collect_windows_events", return_value={"events": [], "limited": False}):
                with contextlib.redirect_stdout(io.StringIO()) as output:
                    code = windows_import.main(["--output", str(target)])
            self.assertEqual(code, 0)
            self.assertEqual(target.read_bytes(), b"")
            self.assertIn("No usable network/remote logons", output.getvalue())
            self.assertIn("not proof", output.getvalue())


if __name__ == "__main__":
    unittest.main()
