# Architecture

BlueLens SOC is a single-process local application. Python serves a browser-native interface and a JSON HTTP API. SQLite preserves the investigation workspace. It has no runtime dependency on an external API, AI model, or hosted database.

```mermaid
flowchart TB
    User["Browser: upload, filter, investigate"] --> API["Local Python HTTP API"]
    API --> Parser["JSONL validation and UTC normalization"]
    Parser --> Rules["Three deterministic detectors"]
    API <--> DB["SQLite: datasets, settings, notes, status"]
    Rules --> API
    API --> Report["Escaped HTML investigation report"]
```

## Responsibilities

| Area | Responsibility |
| --- | --- |
| `bluelens/static/` | Accessible browser UI, event filters, data-derived timelines, investigation editing |
| `bluelens/detection.py` | Input validation, source preservation, event ordering, explainable deterministic rules |
| Python HTTP layer | Bounded request handling, API dispatch, persistence, static assets and report delivery |
| SQLite | Local durable workspace; no external database service |
| `data/` | Synthetic inputs and separate expected results |
| `scripts/generate_data.py` | Reproducible training fixtures |
| `tests/` | Automated rule and application verification |

## Data lifecycle

An import receives a dataset identity and stores accepted events with their physical source-line numbers. Each accepted event contains normalized fields plus the original JSON object and original line text. Invalid rows remain visible as validation errors; they are not detector input. Replacing the current dataset, including with an empty file, replaces the active event population rather than appending to it.

Detection sorts valid events by normalized time. Threshold and window changes recalculate results over those events. Each alert includes its rule, explanation, interval, source IP, users, ATT&CK context and concrete evidence IDs. Those IDs resolve to original lines. Analyst state is stored separately from generated detection output so an analysis run does not silently turn a hypothesis into source evidence.

Statistics and timeline bins are calculated from accepted current events. Expected training outcomes are test/documentation fixtures and have no role in alert generation.

## HTTP contract

| Method and route | Purpose |
| --- | --- |
| `GET /api/state` | Current dataset, events, validation errors, alerts, settings, statistics and investigation state |
| `POST /api/upload?name=example.jsonl` | Import a raw UTF-8 request body |
| `POST /api/samples/{id}` | Load a built-in synthetic dataset |
| `PUT /api/settings` | Validate settings and recalculate alerts |
| `PUT /api/investigations/{alert_id}` | Save analyst notes and investigation status |
| `GET /api/reports/{alert_id}` | Download an HTML investigation report |

The upload body is raw file bytes, not multipart form data. Public API error messages should describe the input issue without leaking stack traces or local paths.

## Boundaries and tradeoffs

The standard-library implementation minimizes setup and makes the offline runtime easy to inspect. A production deployment would need a production server, authentication, authorization, stronger isolation and resource budgets, operational monitoring, migrations, backup policy and retention policy. These are deliberately outside this first version.

Log strings are untrusted data. The UI renders them as text, and exported HTML escapes them. SQL values are parameterized. The application accepts a bounded upload rather than fetching arbitrary remote locations. It never contacts the source addresses present in the logs.

The dataset cap bounds memory and interactive processing costs; this is a file-analysis teaching tool, not a streaming SIEM. A source IP can represent many people behind NAT, and a username may refer to different accounts on different hosts. Grouping without a tenant/domain field is therefore an explicit simplification.
