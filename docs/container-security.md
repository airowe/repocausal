# Container security

`pnpm security:container` applies a local Dockerfile policy and reports optional scanner availability.

The policy rejects:

- a final root user,
- privileged execution,
- world-writable paths,
- remote scripts piped into a shell,
- secret values in build arguments or environment variables.

It warns on mutable base images, missing frozen-lockfile installs and missing health checks.

Optional tools:

- Trivy for filesystem or image vulnerability scanning.
- Cosign for image signature verification.

Use `--require-scanner` when a release must fail if the scanner tooling is absent:

```bash
pnpm security:container -- --require-scanner --image ghcr.io/example/causehound:tag
```

`--scan` invokes Trivy when available. `--verify-image --image <ref>` invokes Cosign verification when available. If `--require-scanner` is set, missing tools fail the gate. The script never pulls or executes an image by itself. Image signing and registry publication remain release-pipeline operations.
