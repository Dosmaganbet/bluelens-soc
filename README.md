# BlueLens SOC

[![BlueLens checks](https://github.com/Dosmaganbet/bluelens-soc/actions/workflows/ci.yml/badge.svg)](https://github.com/Dosmaganbet/bluelens-soc/actions/workflows/ci.yml)

**A local, offline lab for investigating authentication logs.** Import a JSONL file or your own Windows Security events, review explainable detections, follow every alert back to the original log lines, and record what you concluded and why.

**Every alert is a suspicion that needs verification.** BlueLens never claims that an account was compromised or names an attacker.

![BlueLens overview: authentication KPIs, sign-in activity with alert spans, case status and detections by rule](docs/screenshots/overview.png)

## Highlights

- **Explainable detections.** Three deterministic rules: repeated failures, password spraying, and success after failures. Each alert shows the qualifying window that crossed its threshold. MITRE ATT&CK mappings are given as context, not as a verdict.
- **Evidence first.** Each alert lists its events on a timeline. Each event opens to its original line exactly as uploaded, plus the parsed JSON. Windows events also show the logon type, status codes and the event XML.
- **A real case workflow.**
  - A priority queue with filters, search and keyboard triage (`j`/`k`).
  - Case status and notes, with a saved history.
  - Competing hypotheses and suggested next steps.
  - HTML reports for one case or the whole dataset, in English or Russian.
- **Tuning you can preview.** Change thresholds and windows and see how many alerts each rule would produce before you save. Notes come back when the same evidence raises the same alert again.
- **A dataset library.** Uploaded files are kept and identified by SHA-256; you can reopen or delete them, notes included. Five training datasets cover normal, suspicious, boundary, empty and malformed input.
- **Your own Windows logs.** A one-time, read-only export of Security events 4624/4625 (network and remote logons), run from the interface on Windows or from a terminal.
- **Comfortable to use.**
  - English and Russian interface.
  - Dark and light themes.
  - Keyboard shortcuts and drag-and-drop upload.
  - A layout that works on a phone.
- **Private and hardened.** BlueLens has no accounts, makes no internet connections, and runs no third-party code. By default it listens only on your own computer. Defences:
  - A strict Content-Security-Policy.
  - Log data is rendered only as text.
  - Protection against DNS rebinding and cross-site requests.
  - Escaped reports, and neutralised spreadsheet formulas in CSV exports.

  See [SECURITY.md](SECURITY.md).

| Investigation | Evidence explorer |
| --- | --- |
| ![Investigation panel with the qualifying window, facts and evidence timeline](docs/screenshots/investigation.png) | ![Events table filtered to failed sign-ins](docs/screenshots/events.png) |
| **Rule tuning with a live preview** | **Russian interface, light theme** |
| ![Detection rules with a changed threshold and its preview](docs/screenshots/rules.png) | ![Overview in Russian with the light theme](docs/screenshots/overview-light-ru.png) |

<p align="center">
  <img src="docs/screenshots/mobile-overview.png" width="250" alt="Overview on a phone, with the bottom navigation">
  &nbsp;&nbsp;
  <img src="docs/screenshots/mobile-investigation.png" width="250" alt="An investigation on a phone">
</p>

## Quick start

Requires only **Python 3.11 or later**: no packages, build step or internet connection.

```bash
git clone https://github.com/Dosmaganbet/bluelens-soc.git
cd bluelens-soc
python -m bluelens
```

Open **http://127.0.0.1:8765**, or add `--open` to launch the browser. Use `python3` or `py` if that is your Python's name. From a downloaded ZIP: extract it, open a terminal in the folder with `README.md`, and run the same command.

Datasets, settings, notes and statuses are saved in the SQLite file printed at startup. By default this is `./.bluelens/bluelens.sqlite3`. Stop with `Ctrl+C`.

| Option | Purpose |
| --- | --- |
| `--port 8766` | Use another port; `0` picks a free one. |
| `--db ./practice.sqlite3` | Use another database file. |
| `--open` | Open the interface in the default browser. |
| `--host ADDRESS`, `--allow-host NAME` | Listen on another address, or accept another Host name such as a preview proxy. The default is your own computer only. There is no login, so never expose BlueLens to an untrusted network. |
| `--access-log` | Print each request. |

`pip install .` installs the `bluelens` and `bluelens-windows-import` commands with the training datasets.

[Инструкция на русском](docs/README.ru.md)

## A first investigation

1. Open **Datasets** and load **Suspicious activity**, or drop your own `.jsonl` file anywhere on the page.
2. The **Overview** shows the mix of events, the failure rate, open cases, and a timeline. Coloured lines on the timeline mark when alerts were active; click a bar to see its events.
3. Open **Investigations**. The queue is sorted by priority, so start with the first case.
4. Read the explanation and the **qualifying window**, then walk through the **evidence timeline**. Open a line to see the original text. The pivot buttons show everything from the same IP address or account.
5. Weigh the **competing hypotheses**: one malicious explanation and several benign ones. Set the status, write your notes, and save with `Ctrl+Enter`. **Insert template** gives your notes a structure.
6. Use **Export report** for a self-contained HTML write-up, or download the summary report and CSV files.
7. In **Detection rules**, raise a threshold and check the preview before you save. **Restore defaults** brings back the original cases with your notes.

The in-app **Analyst guide** and the [learning guide](docs/learning-guide.md) explain the rules and their blind spots. Example reports from the training scenario: [one case](docs/example-report.html) and [the whole dataset](docs/example-summary.html), also in Russian ([case](docs/example-report.ru.html), [summary](docs/example-summary.ru.html)). GitHub shows HTML as source code; download a file and open it in a browser.

## Analyze your own Windows logs

When BlueLens runs on Windows, **Datasets → Windows Security log → Import from this PC** opens your recent sign-ins as a dataset. It reads Security events 4624 and 4625 for network logons (type 3) and remote interactive logons (type 10) that have a usable source IP address. The same export also runs from a terminal:

```powershell
py -m bluelens.windows_import --hours 168 --output .bluelens/windows-real.jsonl
```

The import reads existing records once and changes nothing: no audit policy, no remote access, no background collector. Reading the Security log can require administrator rights. An empty export does not show that the computer is safe. For step-by-step instructions (in Russian), see [real-windows-logs.ru.md](docs/real-windows-logs.ru.md).

## Detection rules

| Rule | Default trigger | Grouped by | ATT&CK context |
| --- | --- | --- | --- |
| Repeated failures for one account | At least 5 failures within 300 seconds | Source IP + account | [T1110.001 Password Guessing](https://attack.mitre.org/techniques/T1110/001/) |
| Possible password spraying | Failures for at least 4 distinct accounts within 300 seconds | Source IP | [T1110.003 Password Spraying](https://attack.mitre.org/techniques/T1110/003/) |
| Successful login after repeated failures | A success after at least 3 failures within 600 seconds | Source IP + account | [T1110.001 Password Guessing](https://attack.mitre.org/techniques/T1110/001/) |

All six thresholds and windows can be changed. Window boundaries are inclusive, and timestamps are compared in UTC. Overlapping qualifying windows are merged into a single case, so one episode never produces an alert per row. A success resets the failure sequence for the success-after-failures rule. Hosts are kept as evidence but are not part of the grouping key.

The ATT&CK mappings were checked against the official pages on **2026-10-23**. They describe relevant behaviour, not a confirmed technique. The logs contain no attempted passwords, so BlueLens cannot prove that one password was reused across accounts. A success after failures is not enough evidence to call it misuse of a valid account.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `g`, then `o` `i` `e` `d` `r` `h` | Go to Overview, Investigations, Events, Datasets, Rules or Guide |
| `/` | Search the current list |
| `j` / `k` | Next / previous case while a case is open |
| `Ctrl` + `Enter` | Save the assessment |
| `u` | Upload a file |
| `t` | Switch between dark and light themes |
| `Esc` | Close the panel or dialog |
| `?` | Show every shortcut |

## Input format

Each physical line holds one JSON object:

```json
{"timestamp":"2026-10-20T09:15:00+05:00","host":"lab-auth-01","user":"student.alina","source_ip":"192.0.2.10","event_type":"authentication","result":"failure"}
```

Field rules are in the [JSONL contract](docs/schema.md) and the [JSON Schema](schema/auth-event.schema.json). Each accepted event keeps its parsed object, its original line text, and its 1-based line number. Rejected lines are listed with their line number and the reason.

Files are limited to **2 MiB and 10,000 lines**. A UTF-8 byte-order mark is accepted. UTF-16 files, which PowerShell's `>` redirection produces, are refused with an explanation, and the current dataset stays as it was.

The training data uses fictional identities and documentation-only IP address ranges. The [scenario guide](docs/scenarios.md) explains each dataset. Expected outcomes are kept separately in `data/expected.json`, and the detectors never read them. Regenerate the data with `python scripts/generate_data.py`.

## How it is verified

| Check | Command | Covers |
| --- | --- | --- |
| 120 unit and HTTP integration tests | `python -m unittest discover -s tests -v` | <ul><li>Each rule: positives, negatives and boundaries</li><li>Time zones, validation and database migrations</li><li>Dataset library, case history, reports and CSV exports</li><li>Security headers and Host and Origin checks</li><li>Windows importer and command line</li></ul> |
| Lint | `ruff check .` | pyflakes, pycodestyle, bugbear, pyupgrade, import order |
| Frontend contract | `node scripts/check_frontend.mjs` | <ul><li>Both scripts compile</li><li>All 379 text keys exist in English and Russian, with matching plurals and placeholders</li><li>No unsafe DOM APIs</li><li>All 304 text and badge colour pairs meet WCAG AA contrast in both themes</li></ul> |
| 18-step browser check | `npm install --no-save playwright`<br>`npx playwright install chromium`<br>`node scripts/browser_check.mjs` | <ul><li>The whole analyst workflow in Chromium, against a real server that is restarted midway</li><li>Fails on any console error, CSP violation or server error</li></ul> |

GitHub Actions runs these checks on every push: tests on Ubuntu (Python 3.11–3.13) and Windows, where the job also exports real Security events, plus package installation and the browser check. Results are recorded in [docs/verification.md](docs/verification.md). Node.js is needed only for these checks, not for BlueLens.

`node scripts/browser_check.mjs --screenshots docs/screenshots` regenerates the screenshots above from a fresh workspace.

## Project layout

```text
bluelens/
  __main__.py        command line: python -m bluelens
  server.py          HTTP routes, security headers, Host and Origin checks
  store.py           SQLite workspace: datasets, settings, cases, history, migrations
  detection.py       JSONL validation, UTC normalisation and the three rules
  guidance.py        rule explanations, hypotheses and next steps in English and Russian
  reports.py         HTML reports and CSV exports
  windows_import.py  read-only export of the Windows Security log
  static/            index.html, styles.css, i18n.js (all interface text), app.js
data/                synthetic training datasets and their expected results
docs/                guides, schema, architecture, verification record, screenshots
schema/              JSON Schema for one event
scripts/             data generator, frontend and browser checks, screenshot helper
tests/               unit and HTTP integration tests
```

## Design and learning

- [Architecture, data flow and HTTP API](docs/architecture.md)
- [Learning guide and three extension exercises](docs/learning-guide.md)
- [Training scenarios and false positives](docs/scenarios.md)
- [JSONL contract](docs/schema.md)
- [Changelog](CHANGELOG.md)

BlueLens uses only **Python's standard library, SQLite and plain HTML, CSS and JavaScript**, with no frameworks, so there is nothing to install or build. The cost is more hand-written HTTP and UI code, which the tests and the browser check cover.

## Scope and limitations

BlueLens analyzes bounded files that you upload. It does not collect logs in real time, scan systems, query IP reputation services, use external AI, or send log contents to anyone. Counts and timelines are computed from the current valid events.

Threshold rules have blind spots:

- They can miss slow or distributed attacks.
- They can flag benign activity, such as shared NAT addresses, stale saved passwords, service retries, or ordinary typing mistakes.

Results are also affected by missing events, duplicated records, inaccurate clocks and account names shared across systems. Duplicate JSON keys are rejected, but identical event lines are kept as separate evidence. Data is stored locally in unencrypted SQLite. Exported reports can contain usernames, addresses, raw events and analyst notes, so review them before sharing.

Licensed under [MIT](LICENSE).
