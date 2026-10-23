# Verification record

Verification date: **2026-10-23** (UTC).

This record distinguishes checks performed in the cloud development environment
from checks the environment could not execute. A CI configuration is not evidence
of a successful GitHub Actions run.

## Automated checks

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

## Executed results

The environment used **Python 3.12.14**, **Node.js 24.19.0**, and Linux x86-64.

| Check | Actual result |
| --- | --- |
| Final full unit and HTTP integration suite | **56 tests passed**, 11.878 seconds, after integration and qualifying-witness report updates. See [captured output](test-results.txt). |
| Targeted maximum-size event-count regression | **1 test passed**, 1.053 seconds: 10,000 valid events were accepted, all 10,000 were linked to the alert, and all original records appeared in the downloaded report. This test is included in the full-suite count. |
| Targeted rerun after backend fixes | **5 tests passed**, 2.569 seconds: invalid UTF-8 preservation, investigation validation, malformed Origin, fractional timestamp report ordering, and early oversized-body rejection. These reruns are included in the full-suite count, not additional tests. |
| Frontend safe-rendering source check | Passed: no `innerHTML`/`outerHTML` assignment, `insertAdjacentHTML`, `eval`, or `document.write` rendering sink. This test is included in the full-suite count. |
| Python compilation | `python -m compileall -q bluelens tests scripts` passed. |
| JavaScript syntax | `node --check bluelens/static/app.js` passed. |
| Training-data reproducibility | Passed within the full suite; regeneration preserved the fixture bytes. |

The repository contains **56 automated tests**, all executed in the final full
run. The complete HTTP
workflow was exercised against real local server instances and temporary SQLite
databases: upload → alert → linked evidence → note/status save → restart → HTML
export. The maximum-count test completed within each request's five-second
timeout; this is a smoke check, not a performance benchmark or production SLA.

The documented `python -m bluelens` CLI was also started with an ephemeral port
and a temporary database. It served the initial API state with zero events and
zero alerts. A synthetic investigation was loaded, annotated and exported through
real HTTP requests into [example-report.html](example-report.html).

Independent review found and regression tests now cover the corrected fractional
timestamp report order, malformed-Origin handling, non-string investigation
statuses, invalid Unicode notes, and invalid UTF-8 uploads. Frontend event and
evidence ordering preserves microsecond precision; chart bins use JavaScript
millisecond resolution. Reports escape hostile log fields and analyst notes.

## Checks not executed

- **Interactive browser end-to-end and responsive-layout checks:** the managed
  preview supervisor could not start; its request mailbox was unavailable.
  Source inspection and HTTP tests do not replace browser execution.
- **Screenshots of the running application:** not captured because the browser
  preview could not be started. No mockup is presented as a runtime screenshot.
- **Docker Compose:** Docker was unavailable. No unverified Compose setup is
  included.

## Environment limitations

The project has no Docker dependency and runs without internet access after
download. The local application is a bounded, single-user educational tool, not
an audited production SOC server. Passing the checks above does not establish
that every browser or operating system has been tested.

Before marking the remaining browser criteria complete, execute the browser flow
and capture genuine screenshots. See [CONTINUE.md](CONTINUE.md) for the exact
checklist. Keep browser results separate from this local automated verification
record.

## GitHub verification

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
