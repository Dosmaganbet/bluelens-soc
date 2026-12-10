"""Read a bounded snapshot of local Windows network logons for BlueLens.

Run ``py -m bluelens.windows_import`` on Windows. No audit settings, accounts,
services, firewall rules or Windows events are changed. No network calls occur.
"""
from __future__ import annotations

import argparse
import base64
from collections import Counter
from datetime import datetime, timezone
import ipaddress
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET

from .detection import MAX_LINE_BYTES, parse_jsonl

NS = "{http://schemas.microsoft.com/win/2004/08/events/event}"
PROVIDER = "Microsoft-Windows-Security-Auditing"
MAX_FILE_BYTES = 2 * 1024 * 1024
MAX_XML_BYTES = 128 * 1024
_WINDOWS_TIME = re.compile(
    r"^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?"
    r"(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$"
)


class SkippedEvent(ValueError):
    """An event cannot provide the evidence required by these IP-based rules."""

    def __init__(self, reason: str):
        self.reason = reason
        super().__init__(reason)


def _required(value: str | None, name: str) -> str:
    if value is None or not value.strip() or value == "-":
        raise ValueError(f"Missing {name}.")
    return value


def convert_event(xml_text: str) -> dict:
    """Convert one original ToXml() record, preserving its original evidence."""
    if not isinstance(xml_text, str):
        raise ValueError("Windows event must be an XML string.")
    if len(xml_text.encode("utf-8")) > MAX_XML_BYTES:
        raise SkippedEvent("oversized_xml")
    if "<!DOCTYPE" in xml_text.upper() or "<!ENTITY" in xml_text.upper():
        raise ValueError("DTD and entity declarations are not supported.")
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError as exc:
        raise ValueError("Malformed Windows event XML.") from exc
    if root.tag != NS + "Event":
        raise ValueError("Expected a Windows Event XML element and namespace.")
    system = root.find(NS + "System")
    event_data = root.find(NS + "EventData")
    if system is None or event_data is None:
        raise ValueError("Missing System or EventData element.")
    provider = system.find(NS + "Provider")
    if provider is None or provider.get("Name") != PROVIDER:
        raise SkippedEvent("unsupported_provider")
    if system.findtext(NS + "Channel") != "Security":
        raise SkippedEvent("unsupported_channel")
    event_id = system.findtext(NS + "EventID")
    if event_id not in ("4624", "4625"):
        raise SkippedEvent("unsupported_event_id")
    fields = {}
    for node in event_data.findall(NS + "Data"):
        name = node.get("Name")
        if not name or name in fields:
            raise ValueError("EventData must have unique named fields.")
        fields[name] = node.text or ""
    logon_type = fields.get("LogonType")
    if logon_type not in ("3", "10"):
        raise SkippedEvent("not_network_or_remote_logon")
    original_ip = fields.get("IpAddress", "").strip()
    if not original_ip or original_ip == "-":
        raise SkippedEvent("missing_source_ip")
    try:
        if "%" in original_ip:
            raise ValueError()
        address = ipaddress.ip_address(original_ip)
    except ValueError as exc:
        raise SkippedEvent("invalid_source_ip") from exc
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped:
        address = address.ipv4_mapped
    if address.is_loopback or address.is_unspecified or address.is_multicast:
        raise SkippedEvent("non_remote_source_ip")

    user = _required(fields.get("TargetUserName"), "TargetUserName")
    domain = fields.get("TargetDomainName", "")
    if domain.strip() and domain != "-":
        user = domain + "\\" + user
    computer = _required(system.findtext(NS + "Computer"), "Computer")
    record_id = _required(system.findtext(NS + "EventRecordID"), "EventRecordID")
    if not re.fullmatch(r"[0-9]{1,20}", record_id) or int(record_id) > 2**64 - 1:
        raise ValueError("EventRecordID must be an unsigned 64-bit integer.")
    time_node = system.find(NS + "TimeCreated")
    original_time = _required(
        time_node.get("SystemTime") if time_node is not None else None,
        "TimeCreated SystemTime",
    )
    match = _WINDOWS_TIME.fullmatch(original_time)
    if not match or original_time.endswith("-00:00"):
        raise ValueError("Invalid Windows timestamp or unknown timezone.")
    # Windows can record 100 ns precision; BlueLens uses microseconds. Keep the
    # original timestamp in evidence, and floor finer precision without rounding.
    start, fraction, zone = match.groups()
    timestamp = start + ("." + fraction[:6] if fraction else "") + zone
    try:
        timestamp = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
        timestamp = timestamp.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
    except (ValueError, OverflowError) as exc:
        raise ValueError("Invalid Windows timestamp.") from exc
    event = {
        "timestamp": timestamp,
        "host": computer,
        "user": user,
        "source_ip": str(address),
        "event_type": "authentication",
        "result": "success" if event_id == "4624" else "failure",
        "windows_event": {
            "record_id": record_id,
            "event_id": int(event_id),
            "logon_type": int(logon_type),
            "provider": PROVIDER,
            "channel": "Security",
            "source_ip_original": original_ip,
            "timestamp_original": original_time,
            "status": fields.get("Status"),
            "sub_status": fields.get("SubStatus"),
            "xml": xml_text,
        },
    }
    encoded = json.dumps(event, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(encoded) > MAX_LINE_BYTES:
        raise SkippedEvent("oversized_jsonl_line")
    parsed = parse_jsonl(encoded)
    if parsed["errors"]:
        raise ValueError(parsed["errors"][0]["message"])
    return event


def build_export(xml_strings, *, max_file_bytes=MAX_FILE_BYTES,
                 collection_limited=False) -> tuple[bytes, dict]:
    """Convert records into uploadable JSONL bytes plus a summary; writes nothing."""
    skipped = Counter()
    events = []
    examined = 0
    for xml_text in xml_strings:
        examined += 1
        if examined > 10000:
            raise ValueError("More than 10,000 records supplied; reduce --max-events.")
        try:
            events.append(convert_event(xml_text))
        except SkippedEvent as exc:
            skipped[exc.reason] += 1
        except (ValueError, UnicodeError):
            skipped["malformed_event"] += 1
    events.sort(key=lambda event: (
        datetime.fromisoformat(event["timestamp"].replace("Z", "+00:00")),
        int(event["windows_event"]["record_id"]),
    ))
    content = b"".join(
        json.dumps(event, ensure_ascii=False, separators=(",", ":")).encode("utf-8") + b"\n"
        for event in events
    )
    if len(content) > max_file_bytes:
        raise ValueError(
            f"Export is {len(content)} bytes; upload limit is {max_file_bytes}. "
            "Use a smaller --hours or --max-events value, for example --max-events 100. "
            "The previous output file was not changed."
        )
    return content, {
        "examined": examined,
        "exported": len(events),
        "skipped": dict(sorted(skipped.items())),
        "limited": bool(collection_limited),
    }


def export_xml_events(xml_strings, output: Path, *, max_file_bytes=MAX_FILE_BYTES,
                      collection_limited=False) -> dict:
    """Write an uploadable JSONL snapshot atomically; never write partial output."""
    output = Path(output)
    content, summary = build_export(xml_strings, max_file_bytes=max_file_bytes,
                                    collection_limited=collection_limited)
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="wb", dir=output.parent, delete=False) as stream:
            temporary = Path(stream.name)
            stream.write(content)
        temporary.replace(output)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
    return {**summary, "output": str(output.resolve())}


CLI_ACCESS_HINT = ("If access is denied, open PowerShell with Run as administrator "
                   "and retry the export only. No output was replaced.")


def _collect_windows_events(hours: int, max_events: int, *, access_hint: str = CLI_ACCESS_HINT) -> dict:
    """Read matching Security records through Windows PowerShell; changes nothing."""
    if type(hours) is not int or not 1 <= hours <= 720:
        raise ValueError("--hours must be between 1 and 720.")
    if type(max_events) is not int or not 1 <= max_events <= 10000:
        raise ValueError("--max-events must be between 1 and 10000.")
    if os.name != "nt":
        raise RuntimeError("This command reads the local Windows Security log. Run it on Windows.")
    powershell = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    executable = str(powershell) if powershell.is_file() else shutil.which("powershell.exe")
    if not executable:
        raise RuntimeError("Windows PowerShell was not found.")
    # All interpolated values are validated integers. No user-supplied strings
    # or event data are evaluated as shell commands.
    query = (
        "*[System[Provider[@Name='Microsoft-Windows-Security-Auditing'] and "
        "(EventID=4624 or EventID=4625) and "
        f"TimeCreated[timediff(@SystemTime) <= {hours * 3600000}]] and "
        "EventData[Data[@Name='LogonType']='3' or Data[@Name='LogonType']='10']]"
    )
    command = f"""
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$OutputEncoding = [Console]::OutputEncoding
$query = @'
{query}
'@
try {{
    $records = @(Get-WinEvent -LogName Security -FilterXPath $query -MaxEvents {max_events + 1} -ErrorAction Stop)
}} catch {{
    if ($_.FullyQualifiedErrorId -like 'NoMatchingEventsFound*') {{
        $records = @()
    }} else {{
        [Console]::Error.WriteLine('Cannot read the Windows Security log: ' + $_.Exception.Message)
        exit 2
    }}
}}
$events = @($records | Select-Object -First {max_events} | ForEach-Object {{ $_.ToXml() }})
@{{ events = $events; limited = ($records.Count -gt {max_events}) }} | ConvertTo-Json -Depth 4 -Compress
"""
    encoded = base64.b64encode(command.encode("utf-16-le")).decode("ascii")
    try:
        completed = subprocess.run(
            [executable, "-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=120, check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError("Windows log query timed out. Try a smaller --hours value.") from exc
    if completed.returncode:
        detail = completed.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"Could not read Windows Security events. {access_hint}\n{detail}".strip())
    try:
        result = json.loads(completed.stdout.decode("utf-8-sig"))
    except (ValueError, UnicodeError) as exc:
        raise RuntimeError("PowerShell returned invalid output; no export was written.") from exc
    if (not isinstance(result, dict) or not isinstance(result.get("events"), list)
            or type(result.get("limited")) is not bool
            or len(result["events"]) > max_events
            or any(not isinstance(item, str) for item in result["events"])):
        raise RuntimeError("PowerShell returned an unexpected event payload.")
    return result


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hours", type=int, default=168, help="Look back 1..720 hours (default: 168 / 7 days).")
    parser.add_argument("--max-events", type=int, default=250, help="Newest 1..10000 matching records (default: 250).")
    parser.add_argument("--output", type=Path, default=Path(".bluelens/windows-real.jsonl"))
    args = parser.parse_args(argv)
    try:
        collected = _collect_windows_events(args.hours, args.max_events)
        summary = export_xml_events(collected["events"], args.output,
                                    collection_limited=collected["limited"])
    except (ValueError, RuntimeError, OSError) as exc:
        print(f"Export failed: {exc}", file=sys.stderr)
        return 1
    print(f"Windows Security snapshot: last {args.hours} hours; network/remote logons only.")
    print(f"Examined: {summary['examined']}; exported: {summary['exported']}.")
    for reason, count in summary["skipped"].items():
        print(f"Skipped {reason}: {count}")
    if summary["limited"]:
        print(f"LIMIT REACHED: only the newest {args.max_events} matching records were read; older activity is omitted.")
    if not summary["exported"]:
        print("No usable network/remote logons with source IPs were found. This is not proof that the computer is safe.")
        print("Local keyboard/unlock events, missing IPs and events not recorded by Windows are outside this snapshot.")
    print(f"File: {summary['output']}")
    print("Open BlueLens, click Upload JSONL and select this file. No data was sent anywhere.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
