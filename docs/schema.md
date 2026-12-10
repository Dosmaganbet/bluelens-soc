# Authentication JSONL contract

The machine-readable schema is [auth-event.schema.json](../schema/auth-event.schema.json). The Python parser is authoritative for byte-level and semantic validation; a JSON Schema validator alone cannot detect duplicate source keys or enforce file-size limits.

## Input format

Use UTF-8 text containing **one JSON object per physical line**. LF and CRLF are accepted. Empty and whitespace-only lines are ignored but retain their place in physical line numbering. A trailing newline is permitted. A completely empty file is valid and produces zero events, zero alerts and zero validation errors.

```json
{"timestamp":"2026-10-20T09:15:00+05:00","host":"lab-auth-01","user":"student.alina","source_ip":"192.0.2.10","event_type":"authentication","result":"failure"}
{"timestamp":"2026-10-20T04:16:00Z","host":"lab-auth-01","user":"student.alina","source_ip":"2001:db8::10","event_type":"authentication","result":"success"}
```

The first event's normalized timestamp is `2026-10-20T04:15:00Z`. The original `+05:00` representation remains available in its raw evidence.

| Field | Type and accepted values | Maximum length |
| --- | --- | --- |
| `timestamp` | RFC 3339 timestamp with explicit known offset: uppercase `T`, seconds, optional 1–6 fractional digits, then `Z` or `±HH:MM` | 40 characters |
| `host` | Nonblank host label; preserved exactly | 255 characters |
| `user` | Nonblank username; preserved exactly and compared case-sensitively | 255 characters |
| `source_ip` | Valid IPv4 or IPv6 address; no zone ID or hostname | 45 characters |
| `event_type` | Exactly `authentication` | 32 characters |
| `result` | Exactly `success` or `failure` | 16 characters |

All six fields are required strings. Required fields cannot contain control characters U+0000–U+001F or U+007F. Extra properties are allowed and retained in `raw`, but are not used by the three detectors. Do not include secrets such as passwords in events.

The parser rejects timezone-free timestamps, unknown `-00:00` offsets, invalid dates, leap seconds, over-precise fractions and values that cannot be normalized into Python's supported UTC datetime range. IPv6 addresses are normalized using Python's `ipaddress` module for grouping, while the original representation is retained. Hostnames and users are not lowercased or trimmed; identity normalization is a source-system concern.

## Limits and errors

| Limit | Behavior |
| --- | --- |
| Entire request: 2 MiB | Oversized uploads are rejected. |
| Physical lines: 10,000 | Files above the line limit are rejected. |
| Nonblank row: 65,536 bytes | That row becomes a validation error. |
| Duplicate JSON keys | That row becomes a validation error, including duplicate keys inside extra nested data. |
| `NaN`, `Infinity`, `-Infinity`, numeric overflow such as `1e9999` | Rejected as nonfinite JSON numbers. |
| Invalid UTF-8 anywhere in the file | The upload is refused and the current dataset is kept. |
| UTF-16 (starts with byte-order mark `FF FE` or `FE FF`) | The upload is refused with an explanation and the current dataset is kept. |
| Unpaired Unicode surrogate escape such as `\ud800` | That row becomes a validation error. |
| Excessively deep JSON nesting | That row becomes a validation error. |

Malformed JSON, missing fields and unsupported values generate a readable message and a 1-based `line_number`. JSON syntax errors include the column where parsing failed. Valid rows from the same permitted-size upload remain available for analysis. Invalid-row text is retained for display with a bounded length. This display text is not a byte-for-byte archival copy of an invalid row.

A UTF-8 byte-order mark at the start of the file is accepted and ignored. Windows Notepad and PowerShell's `Out-File -Encoding utf8` can write one. The dataset's SHA-256 identity is computed over the exact bytes, BOM included.

PowerShell's `>` redirection writes UTF-16, which is refused rather than misread. Use the bundled exporter (`python -m bluelens.windows_import`), or re-save the file as UTF-8.

## Stored event representation

Accepted records expose:

```json
{
  "id": 1,
  "line_number": 1,
  "timestamp": "2026-10-20T04:15:00Z",
  "host": "lab-auth-01",
  "user": "student.alina",
  "source_ip": "192.0.2.10",
  "event_type": "authentication",
  "result": "failure",
  "raw": {"timestamp":"2026-10-20T09:15:00+05:00","host":"lab-auth-01","user":"student.alina","source_ip":"192.0.2.10","event_type":"authentication","result":"failure"},
  "raw_line": "{\"timestamp\":\"2026-10-20T09:15:00+05:00\",\"host\":\"lab-auth-01\",\"user\":\"student.alina\",\"source_ip\":\"192.0.2.10\",\"event_type\":\"authentication\",\"result\":\"failure\"}"
}
```

`raw_line` preserves the accepted line's JSON text, excluding its LF/CRLF line terminator. `raw` preserves the parsed source object. `id` equals the physical source-line number, so blank and rejected rows can leave gaps. Sorting or filtering does not change those identifiers. IDs are meaningful within a dataset, not globally.

Every alert's `evidence_ids` list points to accepted records. Every alert also contains `witness_ids`: the qualifying window with the highest count, which demonstrates the reported threshold within the configured time window even when a consolidated alert spans longer. An alert's `id` is its rule name plus a SHA-256 digest of the rule and evidence, so the same evidence always yields the same ID and case notes stay attached to it.

## Detection settings

| Key | Default | Allowed range |
| --- | --- | --- |
| `brute_force_threshold` | 5 | Integer 1–10,000 |
| `brute_force_window_seconds` | 300 | Integer 1–86,400 |
| `spray_threshold` | 4 | Integer 1–10,000 |
| `spray_window_seconds` | 300 | Integer 1–86,400 |
| `success_threshold` | 3 | Integer 1–10,000 |
| `success_window_seconds` | 600 | Integer 1–86,400 |

Boolean values, numeric strings, fractions and unknown settings are rejected. Changing settings recalculates detections; it does not modify source events.
