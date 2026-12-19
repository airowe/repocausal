# Supply chain

RepoCausal generates a CycloneDX 1.5 SBOM from the resolved pnpm dependency tree.

```bash
pnpm --silent sbom > repocausal-sbom.cdx.json
```

The generator walks transitive dependencies, deduplicates by package URL, sorts components deterministically, and records the application component plus generation time. CI uploads the SBOM as a build artifact.

Image signing is not run by this repository's tests. For a production release, sign the image digest with cosign, publish the SBOM attestation, and verify both before deployment:

```bash
cosign sign --key <customer-key> <registry>/repocausal@<digest>
cosign attest --key <customer-key> --predicate repocausal-sbom.cdx.json --type cyclonedx <registry>/repocausal@<digest>
cosign verify --key <customer-public-key> <registry>/repocausal@<digest>
```

The Helm deployment should reference the verified digest rather than a mutable tag. Customer-managed signing keys remain the customer's responsibility.

## Signed evidence checkpoint

`repocausal audit attest --signer <name>` signs the verified evidence-ledger head with an Ed25519 key from `REPOCAUSAL_LEDGER_SIGNING_KEY`. The attestation records the entry count, head sequence, head hash and statement digest. `verifyLedgerAttestation` rejects an invalid signature or any changed statement field.

## Release workflow

`.github/workflows/release.yml` is the signed-image release gate. It builds and pushes the image by digest, blocks on HIGH/CRITICAL Trivy findings with no available fix, uploads SARIF, generates a CycloneDX SBOM, and keyless-signs plus attests the image with Cosign.

The workflow has been YAML-validated locally but not executed. It requires GitHub Actions with `packages: write`, `id-token: write`, `security-events: write` and access to GHCR.
