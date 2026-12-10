# Verification record

This record separates what was executed, and where, from what was not. A workflow file is not evidence of a successful run; the run links are.

## Release 2.0.0

Verified on **2026-12-10** (UTC).

### Rerun the checks

```sh
python -m unittest discover -s tests -v      # unit and HTTP integration tests
ruff check .                                 # lint (CI pins ruff 0.16.9)
node scripts/check_frontend.mjs              # frontend contract
npm install --no-save playwright@1
npx playwright install chromium
node scripts/browser_check.mjs               # 18-step browser check
```

The tests use only Python's standard library, ephemeral loopback ports and temporary SQLite databases. Node.js and Playwright are needed only for the last two checks.

### Local results

Environment: Linux x86-64, Python 3.13.18, Node.js 22.23.5, Playwright 1.63.0 with Chromium 158.0.8127.88.

| Check | Result |
| --- | --- |
| Unit and HTTP integration suite | **120 tests passed** in 23.3 seconds. [Captured output](results/v2.0-unit-tests.txt). |
| Lint | `ruff check .` with ruff 0.16.9: no findings. |
| Frontend contract | Passed. 2 scripts compile, and 379 text keys are present in English and Russian with matching plurals and placeholders. No unsafe DOM APIs. 304 colour pairs meet WCAG AA, the lowest at 4.67:1. |
| Python compilation | `python -m compileall -q bluelens tests scripts` passed. |
| Browser check | **All 18 checks passed** in Chromium against a real server that is restarted midway. [Captured output](results/v2.0-browser-check.txt). |
| Package | `pip install .` into a fresh virtual environment. Started outside the repository, the installed `bluelens` command served the interface and loaded the bundled suspicious sample: 55 events, 3 alerts. |

The browser check covers the whole analyst workflow:

- Uploading a file through the file chooser.
- Investigation filters, and every alert drawer with its timeline and qualifying window.
- Evidence lines and pivots; event filters, paging and filtered CSV export.
- Case notes surviving a reload and a server restart.
- Report downloads and rule previews.
- All five training datasets, and refusal of oversized and UTF-16 files.
- Hostile file names and values staying inert.
- The dataset library.
- Keyboard shortcuts and focus, language and theme persistence, and a phone-sized screen.

Any console error, uncaught exception, CSP violation or 5xx response fails the run.

One early run failed a single check, the `u` shortcut's file chooser. The fault was in the test, not the application: Playwright enables file-chooser interception asynchronously, and the key press came first. The check now registers its listener before acting, and every run since has passed.

### Hosted CI

GitHub Actions [run 48622321615](https://github.com/Dosmaganbet/bluelens-soc/actions/runs/48622321615) completed with **success** for commit `b10251d2a2cd1f5531e5a1dd855164768c792c6f`, the last code change. Commit hashes were rewritten afterwards to correct the author; file contents are unchanged, so the run page shows the earlier hash.

| Job | Result |
| --- | --- |
| Lint and frontend contract | Passed |
| Tests on Ubuntu, Python 3.11, 3.12 and 3.13 | 120 tests passed on each version. The package was installed and checked outside the repository. |
| Tests on Windows, Python 3.13 | 119 tests passed and 1 was skipped: the SIGTERM test needs POSIX signals. The package was installed and checked, and a real Security-log export ran. |
| Browser end-to-end check | All 18 checks passed, on the runner's Chromium 159.0.8154.6 |

The Windows job ran the real exporter on its disposable runner:

```text
python -m bluelens.windows_import --hours 168 --max-events 25 --output .bluelens/windows-ci.jsonl
Windows Security snapshot: last 168 hours; network/remote logons only.
Examined: 4; exported: 4.
File: D:\a\bluelens-soc\bluelens-soc\.bluelens\windows-ci.jsonl
Open BlueLens, click Upload JSONL and select this file. No data was sent anywhere.
```

These were real records on a GitHub-hosted machine, not the user's computer, and the file stayed on the runner. Each run gets a fresh machine, so the counts vary. [Run 48621225455](https://github.com/Dosmaganbet/bluelens-soc/actions/runs/48621225455) examined and exported 25 records and reported that its 25-record limit was reached.

Earlier runs on this branch found three real problems, each fixed and confirmed by a later run. Two earlier runs failed on Windows, and commit `9cd0daf` fixed both causes:

- Binding a busy port there fails with WinError 10013, which the friendly message did not recognise.
- A test left a SQLite connection open, and Windows refuses to delete an open file during temporary-folder cleanup.

[Run 48616366772](https://github.com/Dosmaganbet/bluelens-soc/actions/runs/48616366772) confirmed the fix on every job.

[Run 48621687073](https://github.com/Dosmaganbet/bluelens-soc/actions/runs/48621687073) failed once on Ubuntu with Python 3.11; its other five jobs passed. The SIGTERM test exited with -15. The startup banner was printed before the SIGTERM handler was installed, so a signal sent the moment the banner appeared could still meet the default action. Commit `616b614` installs the handler first and keeps the banner inside the same `try`. Locally, a stress run sent SIGTERM the moment the banner appeared. The old code exited uncleanly in 2 of 60 runs; the fixed code stopped cleanly in 300 of 300.

Documentation-only commits after the last code change have their own runs in Actions.

### Screenshots and example reports

The README screenshots are captures of the running application, not mockups. `node scripts/browser_check.mjs --screenshots docs/screenshots` took them on a fresh workspace with synthetic data. `scripts/shrink_screenshots.py` then reduced them to a 256-colour palette.

The [example case report](example-report.html), its [Russian version](example-report.ru.html), the [summary](example-summary.html) and the [Russian summary](example-summary.ru.html) were downloaded from a running server. Before the download, the suspicious sample was loaded and a case status and note were saved through the HTTP API. Rendered in Chromium at 1,100 and 390 pixels wide, they showed no horizontal page overflow and no console errors. Reports with 255-character hostile values stayed within the page.

### Not executed

- **Other browsers.** Only Chromium was run; Firefox and WebKit (Safari) were not tested.
- **Assistive technology.** No screen-reader session was carried out. Keyboard operation and focus are covered by the browser check, and colour contrast by the frontend contract.
- **In-app Windows import on a physical PC.** The Windows endpoint is tested with its native process boundary mocked, and the command-line exporter ran for real on the CI runner. The in-app button has not been used on a real Windows desktop.
- **Docker.** Docker was unavailable, so no container setup is included or claimed.
- **Performance.** The size-limit tests are smoke checks, not benchmarks.

## Release 1.0.0

Verified on **2026-10-23** (UTC). The record is kept as written then. Only the links to captured outputs, which moved to `docs/results/`, were updated, and resolved follow-ups are marked.

### Automated checks

Run from the repository root:

```sh
python -m unittest discover -s tests -v
python -m compileall -q bluelens tests scripts
node --check bluelens/static/app.js
```

Node is optional for development syntax checking; running the application only
requires Python. The tests use Python's standard library and ephemeral loopback
ports with temporary SQLite databases.

Coverage includes:

- Positive, negative and boundary cases for each detector; inclusive windows,
  timezone normalization and shuffled event order.
- Empty input, invalid rows, source line preservation and malformed UTF-8.
- Real HTTP upload, derived statistics, alert evidence, analyst notes, restart
  persistence and HTML report export.
- Settings recalculation, unchanged-data note retention and changed-data results.
- Per-dataset investigation isolation.
- Request size and physical-line limits; invalid or absent content length and
  unsupported chunked request bodies.
- Validation of settings and investigation data, unknown routes and traversal.
- HTML escaping of malicious log content and analyst notes, response security
  headers and a static check for unsafe DOM rendering sinks.
- Cross-origin mutation rejection and untrusted Host rejection.

### Original-release executed results

The environment used **Python 3.12.14**, **Node.js 24.19.0**, and Linux x86-64.

| Check | Actual result |
| --- | --- |
| Final full unit and HTTP integration suite | **56 tests passed**, 11.878 seconds, after integration and qualifying-witness report updates. See [captured output](results/v1.0-original-release-tests.txt). |
| Targeted maximum-size event-count regression | **1 test passed**, 1.053 seconds: 10,000 valid events were accepted, all 10,000 were linked to the alert, and all original records appeared in the downloaded report. This test is included in the full-suite count. |
| Targeted rerun after backend fixes | **5 tests passed**, 2.569 seconds: invalid UTF-8 preservation, investigation validation, malformed Origin, fractional timestamp report ordering, and early oversized-body rejection. These reruns are included in the full-suite count, not additional tests. |
| Frontend safe-rendering source check | Passed: no `innerHTML`/`outerHTML` assignment, `insertAdjacentHTML`, `eval`, or `document.write` rendering sink. This test is included in the full-suite count. |
| Python compilation | `python -m compileall -q bluelens tests scripts` passed. |
| JavaScript syntax | `node --check bluelens/static/app.js` passed. |
| Training-data reproducibility | Passed within the full suite; regeneration preserved the fixture bytes. |

The original release contained **56 automated tests**, all executed in that full
run. The complete HTTP
workflow was exercised against real local server instances and temporary SQLite
databases: upload → alert → linked evidence → note/status save → restart → HTML
export. The maximum-count test completed within each request's five-second
timeout; this is a smoke check, not a performance benchmark or production SLA.

The documented `python -m bluelens` CLI was also started with an ephemeral port
and a temporary database. It served the initial API state with zero events and
zero alerts. A synthetic investigation was loaded, annotated and exported through
real HTTP requests into an example report (replaced in 2.0.0 by a newly exported one).

Independent review found and regression tests now cover the corrected fractional
timestamp report order, malformed-Origin handling, non-string investigation
statuses, invalid Unicode notes, and invalid UTF-8 uploads. Frontend event and
evidence ordering preserves microsecond precision; chart bins use JavaScript
millisecond resolution. Reports escape hostile log fields and analyst notes.

### Checks not executed

- **Interactive browser end-to-end and responsive-layout checks:** the managed
  preview supervisor could not start; its request mailbox was unavailable.
  Source inspection and HTTP tests do not replace browser execution.
  *Resolved in 2.0.0: see the browser check above.*
- **Screenshots of the running application:** not captured because the browser
  preview could not be started. No mockup is presented as a runtime screenshot.
  *Resolved in 2.0.0: the README screenshots are real captures.*
- **Docker Compose:** Docker was unavailable. No unverified Compose setup is
  included.

### Environment limitations

The project has no Docker dependency and runs without internet access after
download. The local application is a bounded, single-user educational tool, not
an audited production SOC server. Passing the checks above does not establish
that every browser or operating system has been tested.

The browser flow and genuine screenshots requested here were completed in 2.0.0.

### Windows import extension

The read-only `python -m bluelens.windows_import` command exports existing local
Windows Security events 4624/4625, restricted to network/remote logon types 3/10
with usable source IPs. It preserves original XML and record IDs. It does not
modify auditing, enable remote access, or start a live collector.

The extended suite contains **86 tests: all passed in 12.546 seconds** in the
Linux development environment. See [captured output](results/v1.0-with-windows-import-tests.txt).
The 30 new tests cover field mapping, evidence retention, IPv4-mapped IPv6,
local/missing IP exclusion, timestamps and ordering, size limits, atomic output,
malformed XML, zero events, and PowerShell failure handling. They include mocked
native process boundaries; passing them alone does not prove Windows execution.
Python compilation and JavaScript syntax checks also passed after integration.

Hosted [run 39941470707](https://github.com/Dosmaganbet/bluelens-soc/actions/runs/39941470707)
completed with **success** for commit
`cb5e9dfb293cceb4c0f51ce099965697dbeeb6e6`. All 86 tests, Python compilation and
JavaScript syntax passed on Ubuntu/Python 3.11, 3.12 and 3.13 and on
Windows/Python 3.13. The Windows suite completed in 16.365 seconds.

The Windows job also executed the actual local Security-log command:

```text
python -m bluelens.windows_import --hours 168 --max-events 25 --output .bluelens/windows-ci.jsonl
Windows Security snapshot: last 168 hours; network/remote logons only.
Examined: 5; exported: 5.
```

These were real records on the disposable GitHub-hosted Windows machine, not
synthetic fixtures and not events from the user's laptop. The JSONL was kept
on that runner and was not committed or uploaded as an artifact. This verifies
the native query, XML conversion and file creation on that runner; it does not
prove every Windows permission, audit policy or authentication protocol is covered.
The development container has no PowerShell; running the importer there correctly
reports that Windows is required.

All **36 tracked files** in the source snapshot were verified through the GitHub
tree API against local Git blob hashes. Its tree is
`cbc648b372f3a3719ab8c49f5479dd5f3495b2f1`. Later documentation-only commits record
these observations; consult Actions for their individual run results.

See the [real Windows logs guide](real-windows-logs.ru.md) for steps and coverage
limits. A zero-row snapshot does not establish safety. Account spelling/domain
differences and timestamp precision reduction can affect correlations.

### Original-release GitHub verification

The project was uploaded to the private repository
[`Dosmaganbet/bluelens-soc`](https://github.com/Dosmaganbet/bluelens-soc).
GitHub confirmed the owner and private visibility. Five remote milestone commits
were inspected, and all **32 tracked files** were verified against the local
source using their Git blob hashes. The verified source snapshot is commit
[`61bea8a1f3a77a780fd17dd152c23ed5a4b2ac29`](https://github.com/Dosmaganbet/bluelens-soc/commit/61bea8a1f3a77a780fd17dd152c23ed5a4b2ac29),
with tree `7e41321b769d76e40c25a7117bf8ee61d6690a73`.

Hosted [GitHub Actions run 39922436070](https://github.com/Dosmaganbet/bluelens-soc/actions/runs/39922436070)
completed with **success** for that exact commit. All three jobs on **Python
3.11, 3.12 and 3.13** passed Python compilation, JavaScript syntax checking and the
56-test unit/HTTP integration suite. This remote result is separate from the local
Python 3.12 run above. Later documentation-only commits record this result;
consult Actions for the result associated with each later SHA.

The cloud upload used GitHub's file/tree/commit APIs. Remote commit IDs differ
from the earlier local checkpoints; file contents were verified byte-for-byte
through Git object hashes. No unrelated repository was modified.
