# Where to go next

BlueLens SOC 2.0.0 is complete. Its checks are recorded in [verification.md](verification.md). This page lists optional next steps, each with what "done" means. Nothing here is needed to run or present the project.

## Before a demonstration

1. Download `main` (Code → Download ZIP) or clone it, then start the application with `python -m bluelens` (Windows: `py -m bluelens`). [README.ru.md](README.ru.md) walks through it step by step in Russian.
2. Rehearse the [first investigation](../README.md#a-first-investigation) with the suspicious training sample: open the high-severity case, save a note, export the report.
3. To show real Windows logs, export them on that PC beforehand ([guide](real-windows-logs.ru.md)). Keep the file and its reports off GitHub: they contain real usernames and addresses.

## Verification still open

| Step | How | Done when |
| --- | --- | --- |
| Firefox and Safari | `npx playwright install firefox webkit`, then `node scripts/browser_check.mjs --browser firefox` and `--browser webkit`. Or walk through the workflow by hand. | All 18 checks pass in each browser, or each difference is recorded and fixed. |
| Screen reader | NVDA on Windows or VoiceOver on macOS: overview → investigations → case drawer → save → report. | Every control has a sensible name and every state change is announced; findings are recorded. |
| In-app Windows import | On a Windows PC: Datasets → Windows Security log → Import from this PC. | The outcome is recorded in `verification.md`: events examined and imported, or the access message, and whether "Run as administrator" resolved it. |
| Docker (only if wanted) | Add a Compose file that publishes the port on `127.0.0.1` only. | Startup, upload, restart persistence and report export work in the container before the README mentions it. |

## Extending the lab

The [learning guide](learning-guide.md#8-three-extension-exercises) has three exercises with acceptance criteria: a distributed-guessing detector, scoped identities with an allowlist, and measuring threshold tuning. Other directions that fit the design:

- **Another log source.** A converter for Linux `sshd` lines from `/var/log/auth.log`, built like `bluelens/windows_import.py`: read-only, with each original line kept as evidence.
- **Per-host view.** Group alerts and failures by target host to spot one machine attacked from many sources.
- **Case export bundle.** A ZIP with the report, the evidence lines and a SHA-256 manifest, so a case can be handed over with its integrity checkable.

When you change the code, run the checks from [verification.md](verification.md#rerun-the-checks), then update the record with what was actually executed. A workflow file or a passing local suite is not proof of a hosted CI run. Link the run for the exact commit.
