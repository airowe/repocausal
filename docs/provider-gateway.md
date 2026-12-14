# Provider gateway design

Status: proposed

## Goal

Let RepoCausal run the same investigation on a local checkout, an OCI container, a CI runner, a mobile emulator, or a device cloud without leaking provider-specific lifecycle into the analysis, scoring, or UI modules.

The design uses one deep external module, the **Execution Gateway**. Concrete provider behavior sits behind an internal **Provider Adapter** seam.

## What exists today

`TestEnvironmentManager` in `src/lib/environments/test-environment.ts` is the only implemented execution provider.

It currently:

- copies a repository into a private local checkout,
- links project dependencies,
- runs a trusted command before the patch,
- applies a validated unified diff,
- runs the command again,
- records red/green evidence,
- supports list, show, and destroy.

`Dockerfile` deploys the application. It does not provision an ephemeral test environment. Playwright is an end-to-end test runner, not a provider. No Shipyard, Revyl, Expo, E2E Testing Army, CircleCI or GitHub Actions adapter is committed.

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
| `LocalCheckoutAdapter` | Private filesystem checkout and process execution | `checkout`, `apply-patch`, `run-command`, `browser-e2e` | Wrap the existing manager first |
| `OciContainerAdapter` | Docker or Podman container with a mounted checkout | Adds `network-isolation`, `signed-artifacts` when configured | Next implementation |
| `GitHubActionsAdapter` | Trigger a workflow, poll it, collect artifacts | CI batch execution | Later |
| `CircleCiAdapter` | Trigger a pipeline through CircleCI API v2, poll and collect artifacts | CI batch execution | Later |
| `ExpoAdapter` | Build or launch an Expo/React Native target, then hand off to a simulator or device provider | Mobile build and JS bundle | Needs project credentials and a device tier |
| `DeviceCloudAdapter` | Common seam implemented by device clouds | `ios-simulator`, `android-emulator`, `physical-*`, `interactive-debug` | Plugin contract first |
| `ShipyardAdapter` | Device-cloud plugin for Shipyard | Depends on its current API | Needs API contract |
| `RevylAdapter` | Device-cloud plugin for Revyl | Depends on its current API | Needs API contract |
| `E2ETestingArmyAdapter` | Device-cloud plugin for E2E Testing Army | Depends on its current API | Needs API contract |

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

## Recommended next change

Implement Phase 0 only. The gateway is valuable once the existing local provider and one OCI adapter both satisfy the same contract. Adding named cloud adapters before that would create a broad, shallow interface.
