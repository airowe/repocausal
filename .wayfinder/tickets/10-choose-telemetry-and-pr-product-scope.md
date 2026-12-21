---
title: Decide first-party telemetry and inbox-to-PR product scope
labels: [wayfinder:grilling, priority:fast-follower]
status: open
blocked_by: [01-launch-topology-and-identity-baseline.md]
---

## Question

Are first-party Sentry, Datadog, PagerDuty and OpenTelemetry ingestion adapters and inbox-to-branch/PR creation required for launch, or are they fast followers?

The current product normalizes webhook payloads and produces publication previews, but does not ship vendor SDKs or create branches from the inbox UI.

Evidence needed in the resolution:

- A named launch scope for each capability.
- If required, the acceptance criteria and responsible ticket.
- If deferred, the documented product limitation.
