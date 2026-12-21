---
title: Choose and verify the device-provider launch scope
labels: [wayfinder:grilling, priority:high]
status: closed
blocked_by: []
---

## Question

Which mobile or device-cloud providers are claimed at launch, and what live evidence is required for each?

Revyl, Expo/EAS and BrowserStack CLIs/adapters exist, but no authorized live run was performed because it may require accounts or incur cost. The resolution may declare them experimental instead of launch claims.

Evidence needed in the resolution:

- Chosen providers and whether each is supported or experimental.
- Cost/account authorization if a live run is required.
- Exact artifact, exit and cleanup evidence for each authorized provider.

## Evidence (2026-12-21)

- `revyl` v0.1.32 and `eas` 20.5.1 are present. `browserstack` is missing. BrowserStack credentials are unset.
- No live device run was attempted because it may require external accounts or incur cost. BLOCKED on owner scope decision and credentials/authorization.


## Resolution (2026-12-21)

The owner chose to keep all device-cloud providers experimental for now. Revyl, Expo/EAS and BrowserStack are not first-launch claims, and no live device-provider run is authorized. Keep the adapters gated and clearly labeled experimental.