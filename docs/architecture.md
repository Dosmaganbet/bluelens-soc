# Architecture

BlueLens SOC is a single-process local application. Python serves a browser interface and a JSON HTTP API, and SQLite keeps the workspace. Nothing at runtime depends on a third-party package, an external API, an AI model or a hosted database.

```mermaid
flowchart TB
    Browser["Browser: index.html, styles.css, i18n.js, app.js"] -->|JSON over loopback HTTP| Server["server.py: routes, security headers, Host and Origin checks"]
    Server --> Store["store.py: SQLite workspace and migrations"]
    Store --> Parser["detection.py: JSONL validation, UTC normalisation"]
    Parser --> Rules["detection.py: three deterministic rules"]
    Server --> Reports["reports.py: HTML reports, CSV exports"]
    Reports --> Guidance["guidance.py: explanations, hypotheses, next steps (EN/RU)"]
    Server -->|Windows only, on request| Importer["windows_import.py: read-only Security log export"]
```

## Modules

| Module | Responsibility |
| --- | --- |
| `bluelens/__main__.py` | Command line: options, a friendly message for a busy port, clean shutdown on `Ctrl+C` and SIGTERM. |
| `bluelens/server.py` | `ThreadingHTTPServer` with a route table. Applies request size limits, the CSP and other security headers, the Host allowlist (DNS-rebinding defence) and same-origin checks on every state-changing request. Serves static assets from an explicit list. |
| `bluelens/store.py` | The SQLite workspace: dataset library, active dataset, settings, case records and their history. Schema migrations run through `PRAGMA user_version`. Handles upload checks (size, line count, UTF-8, BOM, UTF-16 detection) and the training samples. |
| `bluelens/detection.py` | JSONL parsing and validation; normalising timestamps to UTC; the rule catalogue; the three detectors; statistics. Detection is a pure function of events and settings. |
| `bluelens/guidance.py` | One source for rule names, explanations, competing hypotheses and next steps in English and Russian, used by both the interface and the reports. |
| `bluelens/reports.py` | Self-contained HTML reports (one case, or the whole dataset) with escaped content and their own CSP; event and alert CSV exports with formula neutralisation. |
| `bluelens/windows_import.py` | Read-only export of Windows Security events 4624/4625 (logon types 3 and 10) through PowerShell `Get-WinEvent`, converted to BlueLens JSONL. Used by the command line and by the in-app import. |
| `bluelens/static/` | The interface. `i18n.js` holds every interface string in English and Russian and applies the stored language and theme before the first paint. `app.js` is the application: router, views, drawers, dialogs, chart, keyboard handling. |
| `data/` | Synthetic training datasets and their expected results. They ship as `bluelens/samples` when installed with pip. |
| `scripts/` | `generate_data.py` (reproducible fixtures), `check_frontend.mjs` (text keys, unsafe APIs and colour contrast), `browser_check.mjs` (end-to-end check and screenshots), `shrink_screenshots.py`. |
| `tests/` | Unit and HTTP integration tests against real servers on ephemeral ports with temporary databases. |

## Data lifecycle

**Import.** An upload is the raw file body, not multipart form data. It is checked in order: size (2 MiB), physical line count (10,000), UTF-16 byte-order marks (refused with an explanation), and UTF-8 validity, after removing an optional UTF-8 BOM. Each line is then parsed. Accepted events keep their normalised fields, the parsed object (`raw`), the original line text (`raw_line`) and their 1-based line number, which also serves as the event ID. Rejected lines become validation errors with a line number and a reason. They are shown to the analyst but never reach the detectors.

**Identity and library.** A dataset is identified by the SHA-256 of its exact bytes. Loading the same file again reopens the same dataset with its notes, statuses and history; nothing is duplicated. The library lists every dataset, most recently opened first. Deleting a dataset removes its events, notes and history, and nothing else.

**Detection.** The rules run over the active dataset's valid events, sorted by normalised time, using the saved settings. Alerts are derived, never stored. They are kept in memory under the dataset's identity and the settings. A dataset's events never change for a given SHA-256, so the cache cannot go stale: a settings change or a different dataset always produces a fresh result. Each alert carries its rule, severity, interval, source IP, accounts, hosts, ATT&CK context, `evidence_ids` and `witness_ids`. The witness is the qualifying window with the highest count, so the threshold can be checked within the configured window even when a consolidated alert spans longer. An alert's ID is its rule name plus a SHA-256 digest of the rule and its evidence. This is why notes reappear when restored settings produce the same alert again.

**Analyst record.** Status and notes are stored per dataset and alert ID, separately from generated detections, so analysis never rewrites evidence. Each save that changes something adds an entry to an append-only history.

**Migrations.** `PRAGMA user_version` tracks the schema. Version 0 is the 1.0 layout; version 2 adds library metadata, save times and the history table. Migrations only add tables and columns inside one transaction. A database from a newer release is refused unchanged.

## HTTP API

All responses are JSON unless stated otherwise. State-changing requests must come from the same origin: a foreign `Origin` header or `Sec-Fetch-Site: cross-site` is refused with 403. Requests whose `Host` is not loopback, the bind address, or an `--allow-host` name are refused.

| Method and route | Purpose |
| --- | --- |
| `GET /api/state` | The complete workspace for the interface: version, active dataset and its validation errors, events, alerts, settings and defaults, rule catalogue, guidance, samples, library, case records with history, statistics, limits and capabilities. |
| `GET /api/health` | Liveness and version. |
| `GET /api/datasets` | The library only. |
| `POST /api/upload?name=file.jsonl` | Import the raw request body and make it the active dataset. |
| `POST /api/samples/{id}` | Load a built-in training dataset. |
| `POST /api/datasets/{sha256}/activate` | Reopen a dataset from the library. |
| `DELETE /api/datasets/{sha256}` | Delete a dataset with its notes and history. |
| `PUT /api/settings` | Validate and save the six rule settings; alerts are recalculated. |
| `POST /api/settings/preview` | Count the alerts that proposed settings would produce, per rule, without saving. |
| `PUT /api/investigations/{alert_id}` | Save a case status and notes; a change adds a history entry. |
| `GET /api/reports/{alert_id}?lang=en\|ru` | Download the HTML report for one case. |
| `GET /api/reports/summary?lang=en\|ru` | Download the HTML summary of every case in the dataset. |
| `GET /api/export/events.csv` | Events as CSV. Takes the same `q`, `result`, `linked`, `ip` and `user` filters as the events page. |
| `GET /api/export/alerts.csv` | Alerts as CSV, with case status and notes. |
| `POST /api/windows/import` | Windows only: export recent Security events (`hours`, `max_events`) and import them. The log is read without holding the workspace lock. |

Error responses carry a readable `error` message; stack traces and local paths are never sent to the browser.

## Interface

The interface is classic scripts, not modules, served under `script-src 'self'` with no inline code and no `eval`. Every element is built with DOM methods, and every log value is inserted as a text node. Styles are set through the CSSOM because the CSP has no `'unsafe-inline'`. The two scripts have different roles:

- `i18n.js` loads first, blocking, so the page never flashes the wrong language or theme.
- `app.js` loads deferred.

Navigation is hash-based (`#/events?result=failure&ip=…`), so filters, open cases and evidence lines are bookmarkable. Back closes a drawer. Rendering is idempotent: each change re-renders only the page or the drawer that changed, keeping scroll and focus where the analyst left them.

Accessibility is part of the design:

- Skip link and landmarks.
- Labelled controls.
- Focus moves to the page title after keyboard navigation, is trapped inside dialogs and drawers, and returns to the row that opened a drawer.
- Every text and badge colour meets WCAG AA contrast in both themes. The frontend contract measures all 304 pairs.
- Animations are disabled under reduced-motion preferences.

## Testing layers

1. **Unit and HTTP tests** (`python -m unittest`). They cover:
   - Detector behaviour at boundaries.
   - Parsing and validation.
   - Migrations.
   - Every endpoint against a real server.
   - Restart persistence, escaping, headers, and the Host and Origin checks.
   - The Windows conversion, with the native process boundary mocked.
   - The command line.
2. **Frontend contract** (`node scripts/check_frontend.mjs`). Checks that the scripts compile, that every text key used by `app.js` exists in both languages with matching plural forms and placeholders, and that no unsafe DOM API appears. It also measures every text colour token against every surface, and badge text against its tinted background, in both themes, failing below WCAG AA (4.5:1).
3. **Browser check** (`node scripts/browser_check.mjs`). Runs 18 steps of the analyst workflow in Chromium against a real server, including a restart. It fails on console errors, uncaught exceptions, CSP violations and 5xx responses.
4. **CI.** Runs all of the above on Ubuntu (Python 3.11–3.13) and Windows, installs the package, and exports real Security events on the Windows runner.

## Boundaries and trade-offs

The standard-library implementation keeps setup to one command and the whole system easy to inspect.

A production SOC deployment would need more than this lab provides:

- A production web server.
- Authentication and authorization.
- Encryption at rest.
- Resource isolation and monitoring.
- Backup and retention policies.
- Streaming ingestion.

These are deliberately out of scope for a single-user lab.

Log strings are untrusted data. The interface renders them as text; reports escape them; CSV cells that a spreadsheet could execute are prefixed with `'`. SQL values are always parameterised. The application only accepts bounded uploads and never fetches remote locations or contacts the addresses that appear in the logs.

The upload cap bounds memory use and interactive processing cost. This is a file-analysis teaching tool, not a SIEM. Grouping by source IP and username is an explicit simplification: one IP address can represent many people behind NAT, and one username can mean different accounts on different hosts or domains.
