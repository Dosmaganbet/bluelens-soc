# Learning guide

BlueLens teaches a small but complete detection-engineering loop: define a hypothesis, preserve evidence, test boundary conditions, investigate context, and write a defensible conclusion. The application identifies patterns; an analyst decides whether a pattern is benign, malicious, or still unexplained.

## 1. From JSONL to evidence

A JSONL file contains one event per physical line. The parser validates required fields and rejects rows with ambiguous or invalid data. Timestamps must include a timezone. Valid timestamps are normalized to UTC before comparison, so `09:00+05:00` and `04:00Z` represent the same instant.

An event's ID is its 1-based source line number. Normalized fields support filtering and detection, while `raw` and `raw_line` preserve what the analyst actually received. Sorting for analysis never renumbers the file. This separation makes it possible to explain a result without replacing evidence with an interpretation.

Malformed rows are excluded and reported. That is a practical compromise: useful rows remain available, but missing rows may materially change a conclusion. A report should mention validation failures and incomplete source coverage.

## 2. Repeated failures against one account

Group failed authentications by **source IP and user**. For each time-ordered event, examine an inclusive rolling window ending at that event. A window qualifies when its event count reaches the configured threshold. The defaults are five failures in 300 seconds.

A failure exactly 300 seconds before the window endpoint counts; one just outside does not. Overlapping qualifying windows are merged into one alert, with a union of supporting events. The overall alert interval can therefore exceed the configured window: it describes an episode made from individually qualifying windows, not a claim that every evidence row fits in one window. The detector preserves a qualifying witness for audit.

Potential benign explanations include a stale password saved in a client, an automated service retrying after a password change, a locked account, or a person repeatedly mistyping a password. Check the account's normal behavior, source host ownership, retry cadence and any password-change activity before escalating.

## 3. Possible password spraying

Group failures by **source IP**, then count **distinct usernames** in each inclusive window. Four attempts against the same username count as one targeted account, not four. The default is four distinct accounts in 300 seconds.

This pattern is compatible with password spraying, but the input intentionally contains no passwords. The rule cannot establish that the same password was tried against those accounts. A shared proxy or NAT gateway can combine unrelated legitimate users into one apparent source; an identity-provider outage can produce failures across many accounts. Check infrastructure context and failure reasons where available.

The rule can miss a slow spray spread across hours or an attack distributed among multiple IPs. Increasing the window improves some coverage but usually increases background noise and merges more unrelated activity.

## 4. Success after failures

For each **source IP and user**, track failures until a success occurs. At that success, count failures strictly earlier than the success and inside the configured window. The defaults are three failures in 600 seconds. A success resets the failure sequence, so earlier failures are not repeatedly attached to later successes.

Failures at exactly the same timestamp as a success do not establish an order and are excluded conservatively. Input line order is not evidence of real-world chronology. Shuffling otherwise identical rows should not change the underlying detection pattern.

An eventual success may mean an attacker guessed a credential, but it may also mean the rightful user corrected a typo or retrieved the correct password. An authentication success alone does not establish malicious account use. Review MFA results, device/session information and post-login actions using other authorized sources when investigating a real incident.

## 5. ATT&CK is context, not a verdict

| BlueLens rule | Contextual mapping | Evidence limitation |
| --- | --- | --- |
| Repeated failures | [T1110.001: Password Guessing](https://attack.mitre.org/techniques/T1110/001/) | A burst of failures does not prove guessed passwords or an adversary. |
| Multi-account failures | [T1110.003: Password Spraying](https://attack.mitre.org/techniques/T1110/003/) | No attempted-password values exist in the input. |
| Success after failures | [T1110.001: Password Guessing](https://attack.mitre.org/techniques/T1110/001/) | A success can be legitimate; compromise is not established. |

The official ATT&CK Password Guessing page includes detection guidance for repeated failed SSH logins followed by possible success from the same remote host. The mapping is therefore useful to organize the investigation, while the actual alert remains a hypothesis. Sources were checked on **2026-10-23**. [T1110: Brute Force](https://attack.mitre.org/techniques/T1110/) provides the parent technique context.

## 6. Engineering decisions worth questioning

| Decision | Benefit | Cost or limitation |
| --- | --- | --- |
| Standard-library Python and browser-native JavaScript | One command starts the project; no package registry is needed at runtime. | Less framework support; HTTP and UI behavior need explicit tests. |
| Bounded offline files | Deterministic replay and manageable resource use. | No streaming ingestion or production-scale retention. |
| UTC normalization | Correct comparison across timezone offsets. | It cannot correct inaccurate source clocks. |
| IP + username grouping across hosts | Easy to understand and explain. | Equal usernames may belong to different people in different domains. |
| Preserve duplicate source lines | Evidence is not silently removed. | Duplicate collection can inflate counts; investigate data quality. |
| Merge overlapping qualifying windows | Reduces repeated alerts for one episode. | One long episode can span more than the configured window. |
| Threshold-based rules | Transparent behavior and simple tests. | Threshold selection is environment-dependent and misses slow/distributed activity. |
| Local SQLite | Durable notes without running a database service. | No multi-user access controls or encrypted-at-rest guarantee. |

The host is retained as evidence but is not part of the three grouping keys. That is an intentional model choice, not an unnoticed omission. Before using domain-scoped identities, extend the schema and tests to represent that scope explicitly.

## 7. A disciplined investigation

Record the rule and configured threshold, the exact interval in UTC, the evidence line numbers, and validation gaps. Separate observed facts from interpretations. Write at least two explanations: a malicious hypothesis and a plausible benign alternative. State which additional evidence would distinguish them.

Suggested next steps are context-dependent: confirm the account owner and expected source, correlate other identity logs, check whether a password was changed, examine MFA and session records, and assess post-login activity. Do not automatically block an IP or disable an account merely because this training rule fires.

The exported report includes a timeline, evidence, analyst notes, hypotheses, limitations, and recommended next steps. It is a starting point for a human review, not an incident verdict.

## 8. Three extension exercises

### Exercise 1 — Add a distributed guessing detector

Detect failures against one user from multiple distinct source IPs. Define the grouping key, window, distinct-IP threshold, and overlapping-alert behavior before coding. Add a positive fixture, a below-threshold negative fixture, an exact-boundary case, and a case where a shared account legitimately uses several sources. Preserve source line references in the output. Explain how your rule complements the existing single-IP rule.

### Exercise 2 — Introduce scoped identities and a deliberate allowlist

Add an optional identity domain or tenant field, then decide whether the grouping key should include it. Demonstrate with two different accounts sharing one username that cross-domain evidence is no longer merged incorrectly. Add an explicit, reviewable allowlist that suppresses known training-service noise without deleting events. Show the suppression reason in the interface and report. Test expiry and the case where an allowlisted IP still targets an unrelated account.

### Exercise 3 — Measure the effect of threshold tuning

Create a labeled synthetic evaluation set that includes ordinary user mistakes, stale-service retries, a fast spray, and a slow spray. Keep labels in a separate file. Sweep thresholds and windows; calculate precision and recall using an explicit event/episode matching rule. Display how false positives and misses change. Do not use labels inside the detector. End with a short explanation of which setting you would choose for a university lab and why.
