---
title: Verify GitHub App installation and repair publication
labels: [wayfinder:task, priority:high]
status: open
blocked_by: []
---

## Question

Does a real GitHub App installation list repositories and publish a verified repair through the current admin and CodeHost flow without exposing credentials?

The adapter and API client are fake-tested. No live installation token or external PR has been verified.

Evidence needed in the resolution:

- Installation discovery result (redacted).
- Dry-run output.
- Draft PR, inline comment and check-run results.
- Confirmation that no secret appears in responses or logs.

## Evidence (2026-12-21)

- `GITHUB_APP_ID` and `GITHUB_APP_PRIVATE_KEY` are unset.
- Local GitHub App and CodeHost tests pass. No external app, PR, comment or check run was created. BLOCKED on installation credentials.
