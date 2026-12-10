# Changelog

All notable changes to BlueLens SOC are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## 2.0.0 — 2026-12-10

A redesign of the whole workspace. A database created by 1.0.0 is migrated in place on first start and keeps every dataset, note, status and setting. The 1.0 HTTP API still works, and alert IDs are unchanged.

### Added

- **Analyst workspace:**
  - Overview with key figures and an activity chart that marks alert spans.
  - Filterable investigations queue.
  - Paginated events explorer with pivots by IP address and account.
  - Built-in analyst guide.
  - Navigation by sidebar on desktop and a bottom bar on phones. Hash URLs make filters, cases and evidence lines bookmarkable.
- **Case drawer:**
  - The qualifying window and the facts.
  - The evidence timeline with each original line.
  - Malicious and benign hypotheses, and next steps.
  - Case status and notes with their saved history.
- **Dataset library.** Every imported file is kept and identified by its SHA-256. Datasets can be reopened or deleted. Loading the same file again reopens it with its notes.
- **Case history.** Each saved change of status or notes is appended with its time.
- **Rule tuning with preview.** See how many alerts proposed thresholds would produce before saving them.
- **Reports and exports:**
  - A summary report for the whole dataset, besides the per-case report.
  - Reports in English or Russian.
  - CSV export of the filtered events and of the alerts with their case records.
- **English and Russian interface** with proper plural forms; dark and light themes that follow the system until the analyst chooses one.
- **Keyboard shortcuts** for navigation, search, triage and drawers; `?` lists them.
- **Windows Security log import from the interface** on Windows (Datasets → Windows Security log → Import from this PC). The log is read without blocking the workspace.
- **Command line:**
  - New options: `--open`, `--version`, `--allow-host` and `--access-log`.
  - A clear message when the port is busy, including Windows' "access forbidden" error for reserved ports.
  - SIGTERM from a service manager or container stops the server cleanly, like `Ctrl+C`.
- **Packaging.** `pip install .` provides the `bluelens` and `bluelens-windows-import` commands, with the training datasets bundled.
- **Checks:**
  - Ruff lint.
  - The frontend contract (`scripts/check_frontend.mjs`): scripts compile; text keys, plurals and placeholders match in both languages; no unsafe DOM APIs; WCAG AA colour contrast.
  - An 18-step Chromium check of the whole analyst workflow (`scripts/browser_check.mjs`). It also captures the README screenshots.
  - CI on Ubuntu (Python 3.11–3.13) and Windows, including package installation and a real Security-log export on the Windows runner.
- **Documentation:**
  - A [security policy](SECURITY.md) and this changelog.
  - The updated [architecture](docs/architecture.md) and [verification record](docs/verification.md).
  - Example reports in both languages.

### Changed

- The interface was rebuilt as `i18n.js` (all text, applied before first paint) and `app.js`, still with no inline code and only text nodes for log data.
- The Content-Security-Policy no longer allows inline styles. Responses add Cross-Origin-Opener-Policy, Cross-Origin-Resource-Policy and Permissions-Policy headers.
- The server is organised as a route table. It answers unsupported methods with 405, and can bind to IPv6.
- The database schema is versioned with `PRAGMA user_version` (version 2). Migrations only add tables and columns, and a database from a newer release is refused unchanged.
- Alerts also report their duration, the hosts involved, outcome counts and peak count. Results are cached per dataset and settings.
- The case report was redesigned for screen and print. Rule logic, counts and intervals read naturally in both languages.
- Upload bodies are read before the workspace lock is taken.

### Fixed

- A file saved with a UTF-8 byte-order mark (as Windows Notepad does) is accepted. A UTF-16 file, as PowerShell's `>` redirection writes, is refused with an explanation instead of a generic encoding error.
- The upload line limit counts lines exactly as the parser does. A lone carriage return no longer counts as a line break.

## 1.0.0 — 2026-10-23

First release: a local, offline lab for investigating authentication logs.

- Strict JSONL ingestion with per-line validation, UTC normalisation and preserved original evidence.
- Three deterministic rules with MITRE ATT&CK context: repeated failures for one account, possible password spraying, and a success after repeated failures. Overlapping windows are consolidated, and each alert keeps a qualifying witness window.
- Browser dashboard with evidence, analyst notes and status, persisted in SQLite across restarts.
- Escaped, self-contained HTML investigation report.
- Security baseline:
  - Content-Security-Policy and no unsafe DOM sinks.
  - Host allowlist and same-origin checks on changes.
  - Bounded uploads.
- Read-only Windows Security log exporter (`python -m bluelens.windows_import`).
- Synthetic training datasets with separately stored expectations.
- 86 automated tests, run in CI on Ubuntu and Windows.
