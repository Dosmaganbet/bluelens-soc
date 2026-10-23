# Complete the remaining verification

The project is configured for the private repository
[`Dosmaganbet/bluelens-soc`](https://github.com/Dosmaganbet/bluelens-soc).
Repository access is available. **All 56 local automated tests passed.** The
remaining development-environment gaps are interactive browser verification,
real screenshots, and optional Docker verification. Hosted CI results are checked
separately against the exact uploaded commit.

See [verification.md](verification.md) for the executed checks and their limits.

## 1. Restore the supported browser preview

The cloud development environment returned this exact failure for both
`sites-preview start` and `sites-preview status`:

```text
sites-previewd mailbox is unavailable at /tmp/sites-previewd/requests
```

Restore the managed preview supervisor. In that environment, use the supported
supervisor to start the project and open its cloud-browser preview; do not replace
it with an unsupported browser/server path. On an ordinary local machine, clone
the repository and use the documented Python launch command:

```bash
git clone https://github.com/Dosmaganbet/bluelens-soc.git
cd bluelens-soc
python -m bluelens
```

Open `http://127.0.0.1:8765`. Use the same SQLite database across restarts when
checking persistence. The runtime does not require Node.js, a cloud account or
internet access after download.

## 2. Execute the browser checklist

Record actual outcomes, browser/version, viewport sizes and the tested commit.
Source inspection and HTTP tests do not replace browser execution.

1. Load `data/suspicious.jsonl` through the file picker. Confirm 55 valid events and three default alerts; verify the timeline and counters come from those events.
2. Open each alert. Check rule explanation, interval, ATT&CK context, concrete evidence IDs and original line text. Follow an evidence reference into the event explorer.
3. Change a filter and confirm the event table changes. Confirm all displayed timestamps clearly state UTC.
4. Save an analyst note and change the status. Refresh, then restart the application with the same database and verify persistence.
5. Export an investigation report. Open the downloaded HTML and inspect description, timeline, evidence, hypotheses, limitations and next steps. Confirm it contains the saved note/status.
6. Raise thresholds above the synthetic episode sizes and confirm the alerts change; restore defaults. Load normal activity, then the empty file, and confirm the empty dataset shows zero events and zero alerts.
7. Load the malformed fixture and confirm one accepted event, seven readable line errors, and no alerts. Confirm an oversized upload displays an error and does not replace the current dataset.
8. Exercise malicious-looking strings as inert log and note text. Confirm no script executes and the raw evidence/report remains safely displayed.
9. Check keyboard navigation, focus, loading/error states, and a small-screen viewport. Resolve any clipped controls or unusable tables.

## 3. Add real screenshots

After the checklist succeeds, capture the running application as:

- `docs/screenshots/overview.png`
- `docs/screenshots/investigation.png`

Use synthetic training data. Do not substitute mockups for screenshots. Add the
README image links, remove only the limitations that have actually been resolved,
and update the verification record with the real outcomes.

## 4. Optional Docker verification

Docker was unavailable in the development environment, so no unverified Compose
setup is included. The Python launch remains the supported route. If Docker is
available in a later environment, a Compose addition should be tested for startup,
loopback access, upload, restart persistence and report export before being
advertised as supported.

## 5. Save and verify follow-up changes

Run the relevant checks after changes:

```bash
python -m unittest discover -s tests -v
python -m compileall -q bluelens tests scripts
```

If Node.js is available, also run `node --check bluelens/static/app.js`. Node is
optional for development syntax checking and is not a runtime requirement.

Commit the verified changes and push to the project repository without force.
Verify the new remote commit and files through GitHub, then check the
[Actions run](https://github.com/Dosmaganbet/bluelens-soc/actions) for that exact
SHA. Record the actual result; a workflow configuration or a passing local suite
is not proof of hosted CI success. Preserve the repository's private visibility
and do not alter unrelated repositories.
