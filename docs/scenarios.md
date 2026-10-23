# Reproducible training scenarios

All identities and hosts are fictional. Fixture timestamps use a fixed starting date, **2026-10-15**, and the boundary fixture uses the fixed shuffle seed `20261015`. The generator uses Python's standard library and does not import detector code:

```bash
python scripts/generate_data.py
```

Run it from the project root. It regenerates the five JSONL inputs and a separate, manually specified expectation file, `data/expected.json`. The application and detector do not read that file. Tests compare actual output with it.

Fixture addresses are taken from the documentation ranges `192.0.2.0/24`, `198.51.100.0/24` and `203.0.113.0/24`, designated in [RFC 5737](https://www.rfc-editor.org/rfc/rfc5737). IPv6 examples in the schema use `2001:db8::/32`, designated in [RFC 3849](https://www.rfc-editor.org/rfc/rfc3849). No scenario requires contacting those addresses.

## Expected outcomes with default settings

| Input file | Accepted events | Invalid rows | Repeated failures | Possible spray | Success after failures |
| --- | ---: | ---: | ---: | ---: | ---: |
| `normal.jsonl` | 40 | 0 | 0 | 0 | 0 |
| `suspicious.jsonl` | 55 | 0 | 1 | 1 | 1 |
| `boundary.jsonl` | 36 | 0 | 1 | 1 | 1 |
| `empty.jsonl` | 0 | 0 | 0 | 0 | 0 |
| `malformed.jsonl` | 1 | 7 | 0 | 0 | 0 |

These are labeled test expectations, not a source of displayed statistics. Changing the inputs or settings changes the actual result.

## Normal activity

Eight fictional users log in over a normal session. Most attempts succeed; a few isolated failures model typing mistakes. Events are spread across two lab hosts, and some timestamps use `+05:00` while others use UTC. No default rule should fire.

Investigation lesson: a failure is an observation, not an incident. Low thresholds may flag normal mistakes, so lowering a threshold is a tradeoff that should be measured.

## Suspicious activity

The normal baseline is followed by three deliberately separate episodes:

| Episode | Evidence pattern in UTC | Plausible benign explanation |
| --- | --- | --- |
| Repeated failures | `service.demo`, `198.51.100.23`: six failures from 09:12:00 through 09:13:15 | A service retained an old password after rotation. |
| Possible spraying | `203.0.113.44`: failures for five different accounts from 09:20:00 through 09:21:20 | A shared NAT/proxy or a broken application combined unrelated users. |
| Success after failures | `ops.demo`, `192.0.2.70`: three failures from 09:31:00, then success at 09:32:00 | The real user corrected a typo or found the correct password. |

Each default alert must link to the exact rows responsible for that episode. Ask what evidence would distinguish the malicious interpretation from its benign alternative: source ownership, expected service behavior, password changes, MFA outcome, and later session activity are useful leads.

## Boundaries and ordering

The boundary dataset deliberately shuffles input order and includes timezone offsets. It contains positive and near-miss versions of each rule:

- Single-account failures on `192.0.2.101` span exactly 300 seconds and qualify. The `192.0.2.102` version spans 301 seconds, leaving too few events in any 300-second window.
- Four distinct users on `198.51.100.101` fit exactly within 300 seconds. The `.102` version misses that boundary by one second.
- Three failures followed by success on `203.0.113.101` fit exactly within 600 seconds. The `.102` version's first failure falls outside the 600-second lookback.
- Three failures and a success at one identical timestamp on `203.0.113.103` do not establish a chronological failure-then-success sequence and should not trigger that rule.
- Intervening successes on `203.0.113.104` reset the sequence; failures on opposite sides of a success must not be combined.

Investigation lesson: establish time semantics before tuning a rule. UTC normalization fixes offset comparison, but does not resolve inaccurate clocks or unknown ordering within the same timestamp.

## Empty input

The zero-byte file replaces the active dataset with no events. All counts and timeline buckets should reflect that empty population, and the interface should show a useful empty state. Previous dataset counts must not remain visible.

## Damaged rows

The malformed sample contains one valid success followed by seven independent problems: invalid JSON, a missing timezone, an invalid IP address, a missing user field, a JSON array instead of an object, a duplicate key, and an unsupported result value.

Only the valid row is analyzed. Each rejected line needs its own readable error and original line number. In a real investigation, missing data can hide both failures and successes; document that uncertainty instead of treating the accepted subset as a complete record.

## Suggested manual experiment

Load `suspicious.jsonl`, inspect the three alerts and save a note. Raise all three thresholds above the episode sizes, then confirm the alerts disappear. Restore defaults and confirm the same evidence produces the original detections. Load `normal.jsonl`, then `empty.jsonl`, and confirm all statistics change with the current input. Export an investigation from the suspicious sample and verify its line references against the JSONL file.
