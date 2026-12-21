---
title: Verify the release workflow and supply-chain outputs
labels: [wayfinder:task, priority:high]
status: open
blocked_by: []
---

## Question

Can the committed release workflow run end to end and produce the intended SBOM, Trivy scan and Cosign signing/attestation without publishing to an unintended registry or tag?

Local actionlint, Hadolint, SBOM generation and container policy checks pass. Trivy and Cosign are not installed locally, and the tag-triggered workflow has not run.

Evidence needed in the resolution:

- How the workflow can be run safely without an unintended release.
- Scanner and signer versions.
- Exit status and artifact/attestation names.
- Any required repository secret or permission change.
