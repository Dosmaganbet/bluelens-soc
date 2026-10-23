# BlueLens SOC

A local authentication-log investigation lab for a final-year Cybersecurity student at Astana IT University. Import JSONL, inspect explainable detections, follow evidence to its original line, and keep an analyst's investigation record.

**Every alert is a suspicion that needs verification.** BlueLens does not establish account compromise or attribute an attacker.

**Validation status:** all 86 local automated tests passed, including the Windows event converter. The original 56-test release also [passed GitHub Actions on Python 3.11, 3.12 and 3.13](https://github.com/Dosmaganbet/bluelens-soc/actions/runs/39922436070); native Windows export has a separate CI check. Interactive browser checks and real screenshots remain pending because the managed preview service was unavailable; Docker was also unavailable. See the [verification record](docs/verification.md) and [remaining verification steps](docs/CONTINUE.md).

## Run locally

Requires **Python 3.11 or later** with SQLite support. There are no third-party runtime packages, frontend builds, accounts, API keys, or internet calls. Clone the private repository using an account with access:

```bash
git clone https://github.com/Dosmaganbet/bluelens-soc.git
cd bluelens-soc
python -m bluelens
```

Open **http://127.0.0.1:8765**. On systems where Python is named `python3`, substitute `python3` in these commands. Alternatively, extract the downloaded project archive and run the last two commands. Once downloaded, the application runs without a GitHub account or internet access.

The terminal shows the database location. Keep that SQLite file to retain datasets, detector settings, notes, and statuses between runs. Stop with `Ctrl+C`.

```bash
python -m bluelens --port 8766 --db ./practice.sqlite3
```

The default bind address is loopback. This is a single-user learning application, not an internet-facing SOC service; it has no multi-user authentication or authorization. Do not expose it to an untrusted network.

[Краткая инструкция на русском](docs/README.ru.md)

## Analyze your own Windows logs

Use the [step-by-step Windows guide in Russian](docs/real-windows-logs.ru.md) to download the current version, export existing local Security events 4624/4625, and upload the resulting JSONL. The one-shot importer reads network/remote logons with usable source IPs; it does not change Windows auditing settings or collect events continuously. An empty export is not evidence that the computer is safe.

## First investigation

1. Choose the **suspicious activity** training dataset, or upload a UTF-8 `.jsonl` file.
2. Review the import summary. Valid rows are analyzed; rejected rows show their original line numbers and explanations.
3. Open an alert and inspect its interval, rule explanation, source IP, users, and supporting events.
4. Follow evidence to the original JSON line. Compare benign and malicious explanations before drawing a conclusion.
5. Write a note, set an investigation status, and save. Export the HTML report for an evidence-based write-up.
6. Change a threshold or time window in detection settings. Alerts are recalculated from the current dataset.

See a [real exported report from the synthetic training scenario](docs/example-report.html).

## Detection rules

| Rule | Default trigger | Grouping | ATT&CK context |
| --- | --- | --- | --- |
| Repeated login failures | At least 5 failures within 300 seconds | Source IP + user | [T1110.001 — Password Guessing](https://attack.mitre.org/techniques/T1110/001/) |
| Possible password spraying | Failures for at least 4 distinct users within 300 seconds | Source IP | [T1110.003 — Password Spraying](https://attack.mitre.org/techniques/T1110/003/) |
| Success after failures | Success after at least 3 prior failures within 600 seconds | Source IP + user | [T1110.001 — Password Guessing](https://attack.mitre.org/techniques/T1110/001/) |

All six thresholds/window values are configurable. Window boundaries are inclusive; timestamps are compared in UTC. Overlapping qualifying failure windows are consolidated into investigations, so one episode does not create an alert per row. A success resets the failure sequence for the success-after-failures rule. Hosts are preserved as evidence but are not part of the grouping key.

ATT&CK mappings were checked against the official pages on **2026-10-23**. They describe relevant behavior, not a confirmed technique. The logs do not contain attempted passwords, so BlueLens cannot prove password reuse across accounts. A success after failures is not sufficient evidence to label Valid Accounts abuse.

## Input and training data

One JSON object per physical line:

```json
{"timestamp":"2026-10-20T09:15:00+05:00","host":"lab-auth-01","user":"student.alina","source_ip":"192.0.2.10","event_type":"authentication","result":"failure"}
```

See the [field contract and validation rules](docs/schema.md) and [JSON Schema](schema/auth-event.schema.json). Each accepted event retains the original parsed object, original line text, and 1-based line number. Input files are limited to **2 MiB and 10,000 physical lines**. Empty input replaces the current dataset with zero events and zero alerts.

Training data uses fictional identities and documentation-only IP ranges. The [scenario guide](docs/scenarios.md) explains normal, suspicious, boundary, empty, and malformed examples. Expected outcomes are stored separately in `data/expected.json`; the detector never reads them.

```bash
python scripts/generate_data.py
```

## Verify the project

```bash
python -m unittest discover -s tests -v
```

Tests cover detector positives, negatives and boundaries; timezone normalization and shuffled inputs; validation; persistence; report escaping; and HTTP workflow behavior. See [the verification record](docs/verification.md) for checks actually executed in the build environment and any unavailable checks. The included GitHub Actions workflow is configured to run the automated test suite on pushes and pull requests. Its hosted result must be checked against the specific commit in [GitHub Actions](https://github.com/Dosmaganbet/bluelens-soc/actions); it is separate from the 56 passing local tests.

## Design and learning

- [Architecture and data flow](docs/architecture.md)
- [Detector learning guide and three extension exercises](docs/learning-guide.md)
- [Training scenarios and false positives](docs/scenarios.md)
- [JSONL schema](docs/schema.md)

The implementation deliberately uses **Python's standard library, SQLite, and browser-native HTML/CSS/JavaScript**. This is a simpler alternative to FastAPI and React/TypeScript: it removes dependency installation and frontend compilation from the first-run experience. The tradeoff is a smaller component and middleware ecosystem and more manual HTTP/UI handling. It is not presented as a React or FastAPI application.

## Scope and limitations

BlueLens analyzes bounded uploaded files. It does not collect logs in real time, scan systems, contact IP reputation services, use external AI, or send log contents to third parties. Counts and timelines are computed from the current valid events.

Threshold rules can miss slow or distributed attacks and can flag shared NAT addresses, stale saved passwords, service retries, or ordinary typing mistakes. Missing events, duplicated source records, inaccurate source clocks, and account-name collisions affect interpretation. Duplicate JSON keys are rejected; separate identical event lines remain separate evidence records. Data is stored locally in plaintext SQLite. Exported reports may contain usernames, addresses, raw events, and analyst notes: review them before sharing.

Licensed under [MIT](LICENSE).
