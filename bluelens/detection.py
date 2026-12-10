"""Strict JSONL ingestion and deterministic authentication hypotheses.

No detector reads expected fixture outputs. All time windows include their left
boundary. Brute-force/spray windows sharing evidence are consolidated; the alert
includes a qualifying ``witness_ids`` window so the threshold is auditable even
when the consolidated interval exceeds the configured window.
"""
from __future__ import annotations

from collections import Counter, defaultdict, deque
from datetime import UTC, datetime
from hashlib import sha256
import ipaddress
import json
import math
import re

DEFAULT_SETTINGS = {
    "brute_force_threshold": 5,
    "brute_force_window_seconds": 300,
    "spray_threshold": 4,
    "spray_window_seconds": 300,
    "success_threshold": 3,
    "success_window_seconds": 600,
}
#: Inclusive bounds for every setting; ``*_seconds`` keys are time windows.
THRESHOLD_LIMITS = (1, 10_000)
WINDOW_LIMITS = (1, 86_400)
MAX_LINE_BYTES = 65536
REQUIRED_FIELDS = (("timestamp", 40), ("host", 255), ("user", 255),
                   ("source_ip", 45), ("event_type", 32), ("result", 16))
_TIMESTAMP = re.compile(
    r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?"
    r"(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$"
)

#: Public rule catalog. The API exposes it so the interface and reports never
#: duplicate rule metadata, defaults or bounds.
RULES = (
    {
        "id": "brute_force",
        "name": "Repeated failures for one account",
        "short_name": "Repeated failures",
        "severity": "medium",
        "grouping": ["source_ip", "user"],
        "metric": "failures",
        "threshold_setting": "brute_force_threshold",
        "window_setting": "brute_force_window_seconds",
        "description": ("Repeated failed authentications for the same source IP and account "
                        "within a sliding time window."),
        "mitre": {"id": "T1110.001", "name": "Password Guessing",
                  "url": "https://attack.mitre.org/techniques/T1110/001/"},
    },
    {
        "id": "password_spray",
        "name": "Possible password spraying",
        "short_name": "Password spraying",
        "severity": "medium",
        "grouping": ["source_ip"],
        "metric": "distinct_users",
        "threshold_setting": "spray_threshold",
        "window_setting": "spray_window_seconds",
        "description": ("One source IP failing authentication across several distinct accounts "
                        "within a sliding time window."),
        "mitre": {"id": "T1110.003", "name": "Password Spraying",
                  "url": "https://attack.mitre.org/techniques/T1110/003/"},
    },
    {
        "id": "success_after_failures",
        "name": "Successful login after repeated failures",
        "short_name": "Success after failures",
        "severity": "high",
        "grouping": ["source_ip", "user"],
        "metric": "prior_failures",
        "threshold_setting": "success_threshold",
        "window_setting": "success_window_seconds",
        "description": ("A successful authentication preceded by failed attempts from the same "
                        "source IP against the same account."),
        "mitre": {"id": "T1110.001", "name": "Password Guessing",
                  "url": "https://attack.mitre.org/techniques/T1110/001/"},
    },
)
_RULES = {rule["id"]: rule for rule in RULES}


def rule_catalog() -> list[dict]:
    """Rule metadata with defaults and accepted bounds, safe to serialize."""
    catalog = []
    for rule in RULES:
        entry = json.loads(json.dumps(rule))
        entry["defaults"] = {"threshold": DEFAULT_SETTINGS[rule["threshold_setting"]],
                             "window_seconds": DEFAULT_SETTINGS[rule["window_setting"]]}
        entry["limits"] = {"threshold": list(THRESHOLD_LIMITS), "window_seconds": list(WINDOW_LIMITS)}
        catalog.append(entry)
    return catalog


def validate_settings(overrides: dict | None = None) -> dict:
    """Return defaults plus validated overrides; never silently coerce values."""
    if overrides is not None and not isinstance(overrides, dict):
        raise ValueError("Settings must be a JSON object.")
    result = dict(DEFAULT_SETTINGS)
    for key, value in (overrides or {}).items():
        if key not in result:
            raise ValueError(f"Unknown setting: {key}.")
        minimum, maximum = WINDOW_LIMITS if key.endswith("_seconds") else THRESHOLD_LIMITS
        if type(value) is not int or not minimum <= value <= maximum:
            raise ValueError(f"{key} must be an integer from {minimum} to {maximum}.")
        result[key] = value
    return result


def _object(pairs):
    value = {}
    for key, item in pairs:
        if key in value:
            raise ValueError(f"Duplicate JSON key: {key}.")
        value[key] = item
    return value


def _nonfinite(value):
    raise ValueError(f"Non-standard JSON number {value} is not allowed.")


def _safe_unicode(value):
    if isinstance(value, str):
        if any(0xD800 <= ord(c) <= 0xDFFF for c in value):
            raise ValueError("Unpaired Unicode surrogate is not allowed.")
    elif isinstance(value, dict):
        for key, item in value.items():
            _safe_unicode(key)
            _safe_unicode(item)
    elif isinstance(value, list):
        for item in value:
            _safe_unicode(item)
    elif isinstance(value, float) and not math.isfinite(value):
        raise ValueError("JSON numbers must be finite.")


def parse_time(value: str) -> datetime:
    """Parse a validated RFC 3339 timestamp into an aware UTC datetime."""
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(UTC)


_time = parse_time


def _validate_event(value) -> tuple[datetime, str]:
    if not isinstance(value, dict):
        raise ValueError("Each line must contain a JSON object.")
    _safe_unicode(value)
    for key, maximum in REQUIRED_FIELDS:
        if key not in value:
            raise ValueError(f"Missing required field: {key}.")
        if not isinstance(value[key], str) or not value[key].strip():
            raise ValueError(f"{key} must be a non-empty string.")
        if len(value[key]) > maximum:
            raise ValueError(f"{key} must be at most {maximum} characters.")
        if any(ord(c) < 32 or ord(c) == 127 for c in value[key]):
            raise ValueError(f"{key} must not contain control characters.")
    stamp = value["timestamp"]
    if not _TIMESTAMP.fullmatch(stamp) or stamp.endswith("-00:00"):
        raise ValueError("timestamp must be RFC 3339 with a known timezone, e.g. 2026-01-15T09:00:00+05:00.")
    try:
        when = parse_time(stamp)
    except (ValueError, OverflowError):
        raise ValueError("timestamp contains an invalid date, time, or UTC range.") from None
    try:
        if "%" in value["source_ip"]:
            raise ValueError()
        address = str(ipaddress.ip_address(value["source_ip"]))
    except ValueError:
        raise ValueError("source_ip must be a valid IPv4 or IPv6 address without a zone ID.") from None
    if value["event_type"] != "authentication":
        raise ValueError("event_type must be authentication.")
    if value["result"] not in ("success", "failure"):
        raise ValueError("result must be success or failure.")
    return when, address


def parse_jsonl(content: bytes) -> dict:
    """Parse each physical UTF-8 line independently, retaining original evidence.

    Empty/whitespace-only lines are ignored. Malformed lines never contribute to
    detections, and valid lines in a partially damaged upload remain available.
    """
    events, errors = [], []
    for number, byte_line in enumerate(content.split(b"\n"), 1):
        if byte_line.endswith(b"\r"):
            byte_line = byte_line[:-1]
        raw_line = byte_line.decode("utf-8", errors="replace")
        if not byte_line.strip():
            continue
        try:
            if len(byte_line) > MAX_LINE_BYTES:
                raise ValueError(f"Line exceeds {MAX_LINE_BYTES} bytes.")
            raw_line = byte_line.decode("utf-8")
            value = json.loads(raw_line, object_pairs_hook=_object, parse_constant=_nonfinite)
            when, address = _validate_event(value)
            events.append({
                "id": number, "line_number": number,
                "timestamp": when.isoformat().replace("+00:00", "Z"),
                "host": value["host"], "user": value["user"],
                "source_ip": address, "event_type": value["event_type"],
                "result": value["result"], "raw": value, "raw_line": raw_line,
            })
        except (ValueError, UnicodeDecodeError, RecursionError) as exc:
            if isinstance(exc, json.JSONDecodeError):
                message = f"Invalid JSON at column {exc.colno}: {exc.msg}."
            elif isinstance(exc, UnicodeDecodeError):
                message = "Line is not valid UTF-8. Save the file as UTF-8 JSONL."
            elif isinstance(exc, RecursionError):
                message = "JSON nesting is too deep."
            else:
                message = str(exc)
            errors.append({"line_number": number, "message": message,
                           "raw_line": raw_line[:MAX_LINE_BYTES]})
    return {"events": events, "errors": errors}


def _explanation(rule: str, peak: int, threshold: int, window: int) -> str:
    if rule == "brute_force":
        text = (f"Suspected password guessing: at least {peak} failed logins "
                f"for the same IP/account within {window} seconds (threshold {threshold}).")
    elif rule == "password_spray":
        text = (f"Suspected password spraying: failures for at least {peak} distinct accounts "
                f"from one IP within {window} seconds (threshold {threshold}). "
                "Passwords are not logged, so spraying cannot be confirmed.")
    else:
        text = (f"Suspicious successful login after {peak} earlier failures for the same "
                f"IP/account within {window} seconds (threshold {threshold}).")
    if rule != "success_after_failures":
        text += " Overlapping qualifying windows are consolidated."
    return text + " This is a hypothesis requiring analyst verification, not proof of compromise."


def _alert(rule, evidence, witness, threshold, window, peak):
    meta = _RULES[rule]
    identity = {"rule": rule,
                "evidence": [(e["id"], e["timestamp"], e["source_ip"], e["user"], e["result"]) for e in evidence]}
    digest = sha256(json.dumps(identity, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()[:20]
    results = Counter(e["result"] for e in evidence)
    start, end = evidence[0]["timestamp"], evidence[-1]["timestamp"]
    return {
        "id": f"{rule}-{digest}", "rule_id": rule, "rule_name": meta["name"],
        "explanation": _explanation(rule, peak, threshold, window),
        "start": start, "end": end,
        "duration_seconds": (parse_time(end) - parse_time(start)).total_seconds(),
        "source_ip": evidence[0]["source_ip"],
        "users": sorted({e["user"] for e in evidence}),
        "hosts": sorted({e["host"] for e in evidence}),
        "evidence_ids": [e["id"] for e in evidence],
        "witness_ids": [e["id"] for e in witness],
        "failure_count": results["failure"], "success_count": results["success"],
        "threshold": threshold, "window_seconds": window, "peak_count": peak,
        "severity": meta["severity"],
        "mitre": dict(meta["mitre"]),
    }


def _failure_windows(items, rule, threshold, window, distinct=False):
    """Two pointers plus counts; consolidate by overlapping evidence indices."""
    result = []
    left, counts = 0, Counter()
    cluster = None
    for right, (when, event) in enumerate(items):
        counts[event["user"]] += 1
        while (when - items[left][0]).total_seconds() > window:
            old = items[left][1]["user"]
            counts[old] -= 1
            if not counts[old]:
                del counts[old]
            left += 1
        metric = len(counts) if distinct else right - left + 1
        if metric < threshold:
            continue
        if cluster is not None and left > cluster[1]:
            a, b, peak, wa, wb = cluster
            result.append(_alert(rule, [e for _, e in items[a:b + 1]],
                                 [e for _, e in items[wa:wb + 1]], threshold, window, peak))
            cluster = None
        if cluster is None:
            cluster = [left, right, metric, left, right]
        else:
            cluster[1] = right
            if metric > cluster[2]:
                cluster[2:] = [metric, left, right]
    if cluster is not None:
        a, b, peak, wa, wb = cluster
        result.append(_alert(rule, [e for _, e in items[a:b + 1]],
                             [e for _, e in items[wa:wb + 1]], threshold, window, peak))
    return result


def detect(events: list, settings: dict | None = None) -> list:
    """Run the three local heuristics on validated events in UTC time order."""
    settings = validate_settings(settings)
    ordered = sorted(((parse_time(e["timestamp"]), e) for e in events),
                     key=lambda item: (item[0], item[1]["result"] != "success", item[1]["id"]))
    pairs, addresses = defaultdict(list), defaultdict(list)
    for when, event in ordered:
        pairs[(event["source_ip"], event["user"])].append((when, event))
        if event["result"] == "failure":
            addresses[event["source_ip"]].append((when, event))
    alerts = []
    for items in pairs.values():
        failures = [(t, e) for t, e in items if e["result"] == "failure"]
        alerts.extend(_failure_windows(failures, "brute_force", settings["brute_force_threshold"],
                                       settings["brute_force_window_seconds"]))
        queue = deque()
        last_success = None
        for when, event in items:
            while queue and (when - queue[0][0]).total_seconds() > settings["success_window_seconds"]:
                queue.popleft()
            if event["result"] == "failure":
                if last_success is None or when > last_success:
                    queue.append((when, event))
            else:
                prior = [e for t, e in queue if t < when]
                if len(prior) >= settings["success_threshold"]:
                    evidence = prior + [event]
                    alerts.append(_alert("success_after_failures", evidence, evidence,
                                         settings["success_threshold"], settings["success_window_seconds"], len(prior)))
                queue.clear()
                last_success = when
    for items in addresses.values():
        alerts.extend(_failure_windows(items, "password_spray", settings["spray_threshold"],
                                       settings["spray_window_seconds"], distinct=True))
    return sorted(alerts, key=lambda a: (parse_time(a["start"]), a["rule_id"], a["id"]))


def summarize(events: list) -> dict:
    """Population statistics computed only from accepted events."""
    results = Counter(e["result"] for e in events)
    times = [parse_time(e["timestamp"]) for e in events]
    iso = lambda moment: moment.isoformat().replace("+00:00", "Z")  # noqa: E731
    return {
        "total": len(events), "success": results["success"], "failure": results["failure"],
        "users": len({e["user"] for e in events}),
        "source_ips": len({e["source_ip"] for e in events}),
        "hosts": len({e["host"] for e in events}),
        "first_seen": iso(min(times)) if times else None,
        "last_seen": iso(max(times)) if times else None,
    }
