# Reproducible training data

Run `python scripts/generate_data.py` from the project root. It uses a fixed
date and random seed, imports no detection code, and overwrites only these
fixture files plus the separately stored, hand-authored `expected.json`.
All usernames and hosts are fictional. IPv4 addresses use the documentation
networks 192.0.2.0/24, 198.51.100.0/24 and 203.0.113.0/24 (RFC 5737).

| Dataset | Purpose | Default result |
| --- | --- | --- |
| `normal.jsonl` | 40 ordinary logins, occasional isolated typos and timezone offsets | No alerts |
| `suspicious.jsonl` | Baseline plus repeated single-account failures, multi-account failures, and failures followed by success | One suspicion for each rule |
| `boundary.jsonl` | Exact window limits, one-second-outside near misses, shuffled order, UTC offsets, tied timestamps and sequence resets | One suspicion for each rule |
| `empty.jsonl` | Empty input | Zero events, zero alerts |
| `malformed.jsonl` | One valid event plus seven independently damaged lines | One accepted event, seven line errors, zero alerts |

## Investigation prompts and possible false positives

- **Repeated failures:** `service.demo` from `198.51.100.23` fails six times
  between 09:12:00 and 09:13:15 UTC. A stale service password or a user retrying
  a recently changed password can create the same pattern.
- **Possible spraying:** `203.0.113.44` fails against five distinct demo accounts
  between 09:20:00 and 09:21:20 UTC. Shared NAT/proxy addresses, a lab exercise,
  or a broken application can explain multiple users behind one source IP.
  These logs do not contain passwords, so they cannot prove password reuse.
- **Success after failures:** `ops.demo` from `192.0.2.70` fails three times
  from 09:31:00 and succeeds at 09:32:00 UTC. A legitimate user correcting a
  typo can look identical; verify identity, MFA and surrounding activity.
- **Boundary file:** `.101` IPs meet each inclusive window exactly; `.102`
  IPs miss by one second. Three failures and a success at the exact same
  timestamp are not treated as proven chronological order. An intervening
  success resets the series used by the success-after-failures detector.

Expected outputs are test assertions only. Changing the input, thresholds or
windows changes detection results; fixture labels never drive the application.
