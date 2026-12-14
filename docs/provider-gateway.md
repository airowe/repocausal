# Provider gateway design

Status: Phase 0 and grounded CLI/OCI adapters implemented

Implemented in `src/lib/execution`: the gateway, capability selection, normalized evidence, local checkout, OCI command lifecycle, Revyl, Expo/EAS, CircleCI local execution and GitHub Actions. Shipyard and E2E Testing Army are registered as unavailable because no CLI or documented adapter contract is available. External live execution still requires provider credentials and explicit authorization.

## Goal

Let RepoCausal run the same investigation on a local checkout, an OCI container, a CI runner, a mobile emulator, or a device cloud without leaking provider-specific lifecycle into the analysis, scoring, or UI modules.

The design uses one deep external module, the **Execution Gateway**. Concrete provider behavior sits behind an internal **Provider Adapter** seam.

## What exists today

`TestEnvironmentManager` in `src/lib/environments/test-environment.ts` backs the `local` provider. It was the only execution provider when this design was written.

It currently:

- copies a repository into a private local checkout,
- links project dependencies,
- runs a trusted command before the patch,
- applies a validated unified diff,
- runs the command again,
- records red/green evidence,
- supports list, show, and destroy.

`Dockerfile` deploys the application. It does not provision an ephemeral test environment. Playwright is an end-to-end test runner, not a provider. See the adapter table for what has been added since.

## The external seam

```ts
export interface ExecutionGateway {
  capabilities(): Promise<ProviderDescriptor[]>;
  execute(
    request: ExecutionRequest,
    options?: ExecutionOptions
  ): Promise<ExecutionEvidence>;
}
```

That is the whole interface callers need to learn. The gateway hides provider discovery, policy, authentication lookup, provisioning, polling, artifact collection, cleanup and evidence normalization.

`ExecutionRequest` contains intent, not vendor operations.

```ts
export interface ExecutionRequest {
  repository: RepositorySnapshotRef;
  patch?: PatchRef;
  command: TrustedCommand;
  requiredCapabilities: ProviderCapability[];
  mode: "batch" | "interactive";
  timeoutMs: number;
  network: "none" | "loopback" | "provider-default";
  dataClassification: "public" | "private" | "restricted";
  idempotencyKey: string;
  retention: "ephemeral" | "evidence";
}

export interface ExecutionEvidence {
  environmentId: string;
  provider: ProviderIdentity;
  status: "verified" | "failed" | "cancelled" | "infrastructure-error";
  repositoryHash: string;
  patchHash: string | null;
  steps: EvidenceStep[];
  artifacts: EvidenceArtifact[];
  startedAt: string;
  completedAt: string;
  cleanup: "confirmed" | "pending" | "failed";
  attestation: ProviderAttestation | null;
}
```

`EvidenceStep` records the phase (`before`, `after`, `reproduce`, `inspect`), command, exit code, duration, bounded stdout/stderr, and a digest. A provider cannot claim a passing repair without both a failing baseline and a passing repaired run.

## Internal adapter seam

Adapters are not part of the caller interface. The gateway owns them.

```ts
export interface ProviderAdapter {
  readonly descriptor: ProviderDescriptor;
  provision(request: ExecutionRequest, context: AdapterContext): Promise<ProvisionedEnvironment>;
  execute(environment: ProvisionedEnvironment, step: ExecutionStep, context: AdapterContext): Promise<RawStepResult>;
  collect(environment: ProvisionedEnvironment, context: AdapterContext): Promise<EvidenceArtifact[]>;
  destroy(environment: ProvisionedEnvironment, context: AdapterContext): Promise<void>;
}
```

A provider implements this seam, not the gateway. The gateway applies common policy, redaction, idempotency, evidence normalization and cleanup checks around every adapter.

## Capability model

Capabilities describe what an environment can actually do.

```ts
export type ProviderCapability =
  | "checkout"
  | "apply-patch"
  | "run-command"
  | "browser-e2e"
  | "ios-simulator"
  | "android-emulator"
  | "physical-ios"
  | "physical-android"
  | "network-isolation"
  | "interactive-debug"
  | "parallel-execution"
  | "signed-artifacts"
  | "persistent-evidence";
```

Callers request capabilities. The gateway selects an adapter. A provider without `ios-simulator` cannot be selected for an iOS reproduction just because it can run shell commands.

## Concrete adapters

| Adapter | Role | Capability tier | Current status |
| --- | --- | --- | --- |
| `LocalCheckoutAdapter` | Private filesystem checkout and process execution | `checkout`, `apply-patch`, `run-command` | Implemented |
| `OciContainerAdapter` | Docker or Podman container with a mounted checkout | `checkout`, `apply-patch`, `run-command`, `network-isolation` | Implemented; Docker daemon unavailable in this environment |
| `GitHubActionsAdapter` | Trigger a workflow, wait for it, collect logs | CI batch execution | Implemented through the authenticated `gh` CLI |
| `CircleCiAdapter` | Run a job through `circleci local execute` | `run-command`, `browser-e2e`, `ci` | Implemented; requires Docker |
| `ExpoAdapter` | Run an EAS workflow and wait for its result | `mobile-build`, `ci` | Implemented through `eas workflow:run` |
| `DeviceCloudAdapter` | Common seam implemented by device clouds | `ios-simulator`, `android-emulator`, `physical-*`, `interactive-debug` | Plugin contract first |
| `ShipyardAdapter` | Device-cloud plugin for Shipyard | Depends on its current API | Registered unavailable; needs API contract |
| `RevylAdapter` | Run a Revyl mobile test with device and OS selection | Device-cloud execution | Implemented through the `revyl` CLI |
| `E2ETestingArmyAdapter` | Device-cloud plugin for E2E Testing Army | Depends on its current API | Registered unavailable; needs API contract |

The named device-cloud adapters should not be written from memory or guessed endpoints. Each needs its current API documentation, authentication model, artifact semantics, and a contract test account.

Docker and Podman share the OCI adapter with a runtime setting. CircleCI and GitHub Actions are CI orchestration. They are not equivalent to a device cloud or a security sandbox.

## Provider selection

The gateway uses a small policy function.

```ts
selectProvider(descriptors, request): ProviderDescriptor
```

Order of constraints:

1. Required capabilities.
2. Data classification and provider trust policy.
3. Network policy.
4. Interactive versus batch mode.
5. Cost and quota policy.
6. Deterministic tie-break by provider ID.

A request for a private repository must never route to an external provider without explicit authorization. A request for hostile code must require an isolation level stronger than a shared-kernel process or plain container.

## Security levels

Providers declare an isolation level.

| Level | Meaning | Suitable for |
| --- | --- | --- |
| `process` | Same OS user, restricted environment | Reviewed fixtures |
| `container` | OCI namespace and resource limits | Semi-trusted builds, not a complete sandbox |
| `vm` | Separate kernel or microVM | Untrusted generated code |
| `managed-sandbox` | Provider-enforced isolation with attestation | External code with a reviewed contract |

The gateway records the claimed level and whether it was attested. It does not silently treat Docker as a VM.

## Evidence contract

Every adapter returns the same evidence shape.

- Repository hash before execution.
- Patch hash.
- Command source (`benchmark-manifest`, `operator`, or `provider-policy`).
- Before and after exit codes.
- Bounded output with secrets redacted.
- Output digests.
- Artifact paths and hashes.
- Provider run ID and URL when available.
- Cleanup result.

The scoring layer consumes normalized evidence only. It never branches on a provider name.

## Credentials

Adapters receive credential handles, not raw secrets.

```ts
interface SecretResolver {
  resolve(handle: SecretHandle): Promise<string>;
}
```

The gateway resolves a handle immediately before an adapter call. Secrets are never stored in environment metadata, evidence, logs or prompts. Each adapter declares which handles it needs.

## Failure model

Normalized failures:

- `capability-unavailable`
- `authorization-required`
- `provider-unavailable`
- `quota-exceeded`
- `provision-timeout`
- `command-timeout`
- `artifact-missing`
- `cleanup-failed`
- `provider-contract-violation`

A provider timeout is not a failed diagnosis. A before-step failure with a passing after-step is a verified repair. The two must remain separate.

## Lifecycle

1. Validate the request and idempotency key.
2. Select a provider by capability and policy.
3. Reserve quota and resolve scoped credentials.
4. Provision.
5. Materialize the pinned repository snapshot and patch.
6. Run the before step.
7. Apply the patch if authorized.
8. Run the after step.
9. Collect and hash artifacts.
10. Destroy the environment.
11. Persist normalized evidence and cleanup status.

If the process crashes, a reconciliation command finds records in `provisioned` or `running` state, attempts cleanup, and marks the outcome. TTL cleanup is mandatory for external providers.

## Testing strategy

Each adapter must pass one shared contract suite.

- Capability declaration matches behavior.
- Provision is idempotent for the same request key.
- A failing baseline and passing repair produce `verified`.
- A passing baseline does not produce `verified`.
- Cancellation reaches a terminal state.
- Destroy is retried and recorded.
- Artifact hashes match downloaded content.
- Secrets never appear in evidence.
- Unsupported capabilities fail before provisioning.
- Recorded provider responses drive offline tests.

External providers also need recorded fixtures and an opt-in live smoke test. CI runs the contract suite against the local and OCI adapters. Device-cloud live tests run only where credentials and explicit authorization exist.

## Rollout

### Phase 0

- Add normalized request/evidence types.
- Wrap `TestEnvironmentManager` as `LocalCheckoutAdapter`.
- Add the registry, capability matching and contract suite.
- Keep the existing CLI behavior under `env`.

### Phase 1

- Add `OciContainerAdapter` for Docker and Podman.
- Ship a restricted default profile: non-root user, read-only root filesystem, writable checkout only, dropped capabilities, no network by default, CPU/memory/time limits.
- Test command generation with a fake runtime. Run a real container only where a runtime exists.

### Phase 2

- Add CI adapters for GitHub Actions and CircleCI.
- Normalize pipeline status, logs and artifacts.
- Treat CI as batch execution, not an interactive sandbox.

### Phase 3

- Define the device-cloud plugin contract.
- Add one adapter at a time after reviewing the provider's API and security terms.
- Use Expo for the mobile build layer and a device provider for emulator or physical-device execution.

### Phase 4

- Add the provider selector to the Evidence Lab.
- Show isolation level, capabilities, cost class and cleanup status.
- Add reconciliation and TTL controls.

## Explicit non-goals

- A universal shell-template adapter that can call any service.
- Treating CircleCI, GitHub Actions or Docker as interchangeable security boundaries.
- Sending repository content to a third party without explicit authorization.
- Claiming Shipyard, Revyl, Expo or E2E Testing Army support before adapters and contract tests exist.
- Hiding provider differences behind a lowest-common-denominator result shape.

## Security review: hostile provider model

The gateway must assume a provider can be compromised, dishonest, or malicious even when its documentation looks legitimate.

### Provider threats

| Threat | Example | Required control |
| --- | --- | --- |
| Source exfiltration | Provider copies repository content outside the declared scope | Data classification, explicit authorization, minimal snapshot, egress allowlist, audit |
| Forged evidence | Provider reports a green test without running it | Patch and repository hashes, before/after evidence, artifact digests, attestation, local corroboration where possible |
| Artifact tampering | Provider changes logs or test output | Hash every artifact, sign when supported, quarantine downloads, never execute artifacts automatically |
| Capability spoofing | Provider claims iOS support but only runs a shell | Capability contract tests, provider manifests reviewed by maintainers, no self-asserted trust |
| Credential theft | Adapter logs a token or passes it on a command line | Secret handles, short-lived scoped credentials, child-process environment only, redaction tests |
| SSRF | Provider URL redirects to localhost, a metadata service, or an internal host | HTTPS-only endpoint allowlist, DNS and redirect checks, block private and link-local ranges, egress proxy |
| Supply-chain compromise | A CLI or plugin binary is replaced | Pin versions, verify signatures or hashes, isolate the CLI, review upgrades |
| Host escape | Mounted checkout or device access reaches the host | No privileged mode, no host socket, dropped capabilities, no devices by default, VM boundary for hostile code |
| Persistence after cleanup | Remote environment remains alive | TTL, reconciliation, provider-side tags, cleanup retries, orphan alerts, kill switch |
| Replay confusion | Old run ID is returned for a new request | Idempotency keys, nonce and timestamp binding, run-ID uniqueness checks |
| Denial of service | Giant logs, hangs, quota exhaustion | Output caps, timeouts, cancellation, per-provider quotas, circuit breaker |
| Prompt injection | Provider docs or errors contain agent instructions | Treat all provider text as untrusted data, schema-constrained extraction, never feed it into system instructions |
| Cross-tenant leakage | Shared cache or environment reveals another customer | Per-run isolation, no shared mutable cache, tenant-scoped credentials and artifacts |
| Policy poisoning | Agent-generated manifest requests broader capabilities | Default deny, capability diff review, signed policy, human approval for escalation |

### Provider trust states

A provider moves through explicit states.

```text
unknown -> documented -> contract-tested -> security-reviewed -> live-verified -> approved
```

- `unknown`: no adapter. Never selected.
- `documented`: an agent may draft a manifest, but it cannot execute.
- `contract-tested`: passes the offline adapter suite against mocks and recorded fixtures.
- `security-reviewed`: threat model, data-flow review and isolation claim are accepted.
- `live-verified`: passed an authorized smoke test with real credentials.
- `approved`: allowed by deployment policy for a defined data classification.

The gateway never promotes a provider automatically. An agent may produce evidence for promotion. A maintainer signs the manifest and policy change.

### Adapter supply-chain rules

- Provider manifests are versioned, reviewable data.
- Adapter code is ordinary reviewed code, not generated at runtime.
- No documentation text becomes a shell command, URL, regex or secret path without schema validation.
- CLI binaries are resolved from an allowlisted path and record version plus digest.
- Provider plugins cannot import the application server, read arbitrary environment variables, or open network connections outside the gateway.
- Adapter dependencies are locked and scanned like any other dependency.

### Least privilege

- Credentials are per provider, per environment and short-lived where the provider supports it.
- Secret values are resolved late, passed only to the child process environment, and never written to metadata or evidence.
- Repository mounts are read-only except for an explicitly isolated workspace.
- Host Docker sockets, device nodes, SSH agents and cloud metadata endpoints are unavailable by default.
- External providers receive the smallest repository snapshot that can reproduce the incident.
- Private or restricted repositories require explicit authorization for each provider and each run.

### Evidence corroboration

A provider’s claim is evidence, not truth.

- Bind evidence to repository hash, patch hash, request idempotency key and provider run ID.
- Require both failing-before and passing-after records for a verified repair.
- Store raw bounded output with redaction plus a digest.
- Prefer signed provider attestations when available.
- Re-run critical patches locally or in a second trust domain when the decision is high impact.
- Mark uncorroborated evidence as `provider-reported`, not `verified`.

### Adversarial contract suite

Every adapter must be tested against a deliberately hostile mock provider that:

- returns success without executing,
- swaps run IDs,
- returns oversized or malformed output,
- injects terminal escape sequences and prompt text,
- supplies a symlink or traversal path in an artifact,
- hangs past the timeout,
- reports cleanup success while leaving a resource,
- echoes credential-like strings,
- declares capabilities it cannot demonstrate,
- attempts a redirect to a private address.

Any adapter that cannot fail closed on that suite is not eligible for live use.

### Gateway invariants

1. A provider cannot choose itself. Selection uses signed capability and policy data.
2. A model cannot choose a provider, credential or isolation downgrade.
3. A lower trust level is never an automatic fallback.
4. Missing or contradictory evidence produces `infrastructure-error` or `provider-reported`, never `verified`.
5. Cleanup is a first-class outcome and may fail the run.
6. Every external transfer is attributable to a user-authorized request.

## Current verification

- The shared gateway contract suite uses a fake command runner for external CLI shapes and OCI commands.
- Local execution is verified through the existing isolated environment tests.
- `pnpm cli env providers` lists availability and capabilities.
- `pnpm cli env run <repository> --provider <id> --params '<json>'` executes through the gateway.
- No live external provider call was made during implementation.

## Enforced and not enforced

Enforced in code, with tests in `tests/integration/execution-safety.test.ts`:

- Providers outside this machine (Expo, Revyl, GitHub Actions) refuse to run without `--allow-external`, including when selected by capability.
- A patch or test command is rejected when the provider would ignore it.
- `SUBQ_API_KEY` and `REPOCAUSAL_WEBHOOK_SECRET` are removed from provider processes. Other variables are still inherited.
- A GitHub Actions run is watched only when `gh` returns the ID of the run it triggered.
- A command that never ran, or timed out, is not counted as a red test.

Designed above but **not implemented**: signed manifests, trust states, the egress proxy, artifact quarantine, attestation, idempotency keys, cleanup reconciliation and the adversarial mock-provider suite.

Known gaps:

- The OCI adapter has never run against a real daemon. It excludes `node_modules` and disables the network, so a Node project needs an image that already contains its dependencies and test runner.
- The local provider is a private checkout, not a sandbox. Run only code you trust.

## Recommended next change

Add a real Docker-backed contract test where a daemon is available, then define one device-cloud adapter from its official API documentation. A provider is not "supported" until its adapter passes the contract suite and its isolation claim is documented.
