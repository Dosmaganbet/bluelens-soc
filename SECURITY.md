# Security policy

## Scope

BlueLens SOC is a local, single-user teaching lab. It is designed to run on the analyst's own computer, listening on `127.0.0.1`, and to analyse files the analyst chooses. It has no accounts and no TLS. It is not hardened for exposure to a network or for several users.

| Version | Supported |
| --- | --- |
| 2.0.x | Yes |
| 1.0.x | No. Upgrade: the workspace database migrates automatically. |

## Threat model

### What BlueLens defends against

**Hostile log content.** Every value in an uploaded file is treated as untrusted:

- The interface inserts log values as text nodes only. There is no `innerHTML`, `eval` or inline code, and `scripts/check_frontend.mjs` enforces this.
- The page runs under a Content-Security-Policy that allows only the application's own scripts and styles (`default-src 'none'; script-src 'self'; style-src 'self'`).
- Downloaded reports escape every value and carry their own policy, which allows no scripts at all.
- CSV cells that a spreadsheet could run as a formula are prefixed with `'`.
- SQL values are always passed as parameters.

**Other websites open in the same browser:**

- Requests that change anything must come from the application's own origin. A foreign `Origin` header or `Sec-Fetch-Site: cross-site` is refused.
- Requests for an unexpected `Host` are refused, which blocks DNS rebinding.
- The page cannot be framed (`frame-ancestors 'none'`, `X-Frame-Options: DENY`).
- Responses set `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy` to `same-origin`, `Referrer-Policy: no-referrer` and `X-Content-Type-Options: nosniff`.

**Oversized or malformed input:**

- An upload is limited to 2 MiB and 10,000 lines, a row to 64 KiB, and a JSON request body to 100 KB. Chunked bodies are refused.
- Within a row, the parser rejects duplicate keys, non-finite numbers, excessive nesting and unpaired surrogates.

**Leaking internals.** Errors return a readable message, never a stack trace or a local path.

### What BlueLens does not defend against

- **People who can use your computer or account.** The workspace is an unencrypted SQLite file, and the application has no login.
- **Network exposure.** `--host 0.0.0.0` and `--allow-host` exist for previews and containers on trusted networks. Anyone who can reach the port can read and change the workspace.
- **What you share.** Exported reports and CSV files contain usernames, addresses, raw events and analyst notes. Review them before sending them to anyone.

### Privacy

BlueLens makes no network requests of its own: no telemetry, no update checks, no reputation lookups. It never contacts the addresses that appear in logs. The Windows importer reads the local Security log read-only. It writes only the output file you name, or imports straight into your local workspace.

## Reporting a vulnerability

Please report suspected vulnerabilities privately, not in a public issue:

- If the repository is public, use GitHub's private vulnerability reporting: **Security → Report a vulnerability**.
- Otherwise, contact the maintainer through their GitHub profile, [Dosmaganbet](https://github.com/Dosmaganbet).

Include the version (`python -m bluelens --version`), your operating system and browser, the steps to reproduce, and the impact you expect. Use synthetic data in the report. Never send real logs that contain personal information.

Confirmed issues are recorded in the [changelog](CHANGELOG.md) when they are fixed.
