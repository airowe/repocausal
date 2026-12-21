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

## Evidence (2026-12-21)

- actionlint passes the committed CI and release workflows. Hadolint passes the Dockerfile. `pnpm --silent sbom` generates CycloneDX 1.5 with 593 components.
- Local Trivy and Cosign scanners are missing. The tag-triggered release workflow has not been executed because publication is not authorized in this environment.
- BLOCKED on a safe dry-run/publish policy and scanner/signer availability.

## Additional evidence (2026-12-21)

- Trivy v0.77.0 filesystem scan (`--scanners vuln,secret,misconfig --severity HIGH,CRITICAL`) reported:
  - `pnpm-lock.yaml`: 0 vulnerabilities
  - Dockerfile: 0 misconfigurations
  - Helm templates: 0 misconfigurations
  - `public/zod-sources.json`: 0 secrets
- Local HIGH/CRITICAL scan is clean. Cosign signing and an actual tag-triggered workflow run remain unverified.
