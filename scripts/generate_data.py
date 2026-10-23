#!/usr/bin/env python3
"""Rebuild deterministic, fictional training logs (no detector imports)."""
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import random

ROOT = Path(__file__).resolve().parents[1]
BASE = datetime(2026, 10, 15, 8, tzinfo=timezone.utc)


def event(seconds, user="aya.demo", ip="192.0.2.10", result="failure", offset=0, host="lab-auth-01"):
    stamp = (BASE + timedelta(seconds=seconds)).astimezone(timezone(timedelta(hours=offset)))
    return {"timestamp": stamp.isoformat(), "host": host, "user": user,
            "source_ip": ip, "event_type": "authentication", "result": result}


def encode(events):
    return "".join(json.dumps(e, ensure_ascii=False, separators=(",", ":")) + "\n" for e in events)


def main():
    destination = ROOT / "data"
    destination.mkdir(exist_ok=True)
    names = ["aya.demo", "bek.demo", "dana.demo", "eli.demo", "farah.demo", "gali.demo", "hana.demo", "iman.demo"]
    normal = [event(i * 90, names[i % 8], f"192.0.2.{10 + i % 8}",
                    "failure" if i % 11 == 7 else "success", offset=5 if i % 3 == 0 else 0,
                    host="lab-auth-02" if i % 4 == 0 else "lab-auth-01") for i in range(40)]
    suspicious = normal + [event(4320 + n * 15, "service.demo", "198.51.100.23") for n in range(6)]
    suspicious += [event(4800 + n * 20, name, "203.0.113.44") for n, name in enumerate(names[:5])]
    suspicious += [event(5460 + n * 20, "ops.demo", "192.0.2.70") for n in range(3)]
    suspicious += [event(5520, "ops.demo", "192.0.2.70", "success")]
    boundary = []
    for suffix, last in ((101, 300), (102, 301)):
        boundary += [event(t, f"boundary{suffix}.demo", f"192.0.2.{suffix}", offset=5 if t == last else 0)
                     for t in (0, 60, 120, 180, last)]
        boundary += [event(1000 + t, f"spray{i}.demo", f"198.51.100.{suffix}", offset=-3 if i == 2 else 0)
                     for i, t in enumerate((0, 100, 200, last))]
        boundary += [event(2000 + t, "sequence.demo", f"203.0.113.{suffix}") for t in (0, 200, 400)]
        boundary += [event(2000 + (600 if suffix == 101 else 601), "sequence.demo", f"203.0.113.{suffix}", "success")]
    boundary += [event(3000, "tied.demo", "203.0.113.103") for _ in range(3)]
    boundary += [event(3000, "tied.demo", "203.0.113.103", "success")]
    boundary += [event(4000 + i * 10, "reset.demo", "203.0.113.104", "success" if i in (2, 5) else "failure") for i in range(6)]
    random.Random(20261015).shuffle(boundary)
    malformed = encode([event(0, result="success")])
    malformed += '{"timestamp":\n'
    malformed += json.dumps({**event(1), "timestamp": "2026-10-15T08:00:01"}) + "\n"
    malformed += json.dumps({**event(2), "source_ip": "999.1.2.3"}) + "\n"
    malformed += json.dumps({k: v for k, v in event(3).items() if k != "user"}) + "\n"
    malformed += "[]\n"
    malformed += '{"user":"a","user":"b"}\n'
    malformed += json.dumps({**event(4), "result": "unknown"}) + "\n"
    for name, text in {"normal": encode(normal), "suspicious": encode(suspicious), "boundary": encode(boundary),
                       "empty": "", "malformed": malformed}.items():
        (destination / f"{name}.jsonl").write_text(text, encoding="utf-8")
    expected = {
        "description": "Hand-authored expectations; never imported by the application or detectors.",
        "settings": {"brute_force_threshold": 5, "brute_force_window_seconds": 300,
                     "spray_threshold": 4, "spray_window_seconds": 300,
                     "success_threshold": 3, "success_window_seconds": 600},
        "datasets": {
            "normal": {"events": 40, "errors": 0, "alerts": {"brute_force": 0, "password_spray": 0, "success_after_failures": 0}},
            "suspicious": {"events": 55, "errors": 0, "alerts": {"brute_force": 1, "password_spray": 1, "success_after_failures": 1}},
            "boundary": {"events": 36, "errors": 0, "alerts": {"brute_force": 1, "password_spray": 1, "success_after_failures": 1}},
            "empty": {"events": 0, "errors": 0, "alerts": {"brute_force": 0, "password_spray": 0, "success_after_failures": 0}},
            "malformed": {"events": 1, "errors": 7, "alerts": {"brute_force": 0, "password_spray": 0, "success_after_failures": 0}},
        },
    }
    (destination / "expected.json").write_text(json.dumps(expected, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
