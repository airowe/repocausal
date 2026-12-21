---
title: Verify the release workflow and supply-chain outputs
labels: [wayfinder:task, priority:high]
status: closed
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

## Additional evidence (2026-12-21)

- Cosign v3.1.7 generated an ephemeral key pair in `/tmp`, signed `/tmp/repocausal-sbom-check.json` into a 3,705-byte bundle, and `cosign verify-blob` returned `Verified OK`.
- The release workflow was corrected so the image is built and scanned locally before any GHCR push. SBOM generation, Cosign signing and attestation now use the digest of the scanned image.
- actionlint passes after the workflow change. The tag-triggered release workflow itself still has not run because publishing has not been authorized.


## Additional evidence (2026-12-21, image)

- Trivy v0.77.0 scanned the final Docker image with `--severity HIGH,CRITICAL --ignore-unfixed` and exited 0 with 0 findings after removing runtime npm/corepack/yarn and upgrading Next.js to 16.5.3.
- Cosign v3.1.7 signed and verified an ephemeral local SBOM bundle.
- The workflow was corrected to scan the local image before pushing.
- actionlint passes. The tag-triggered workflow itself remains unexecuted because publication was not authorized.
## Additional evidence (2026-12-21, pushed digest)

- Corrected the workflow to resolve the registry manifest digest with `docker buildx imagetools inspect` after pushing the scanned image, rather than using the local Docker image ID as a manifest digest.
- Verified the digest lookup against a local Docker registry and reran actionlint successfully (`8daf01e`).


## Resolution (2026-12-21)

The owner chose to hold off on live release-workflow publication. Local actionlint, Hadolint, SBOM, Trivy filesystem and image scans, bundle budget and ephemeral Cosign sign/verify pass. The tag-triggered publication workflow remains unexecuted and is a post-launch action.