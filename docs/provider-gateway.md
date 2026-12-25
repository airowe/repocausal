# Provider gateway

**Status:** experimental. Phases 0 to 2 are partly built, phase 3 has two adapters, and phase 4 has not started. Only the local checkout and Docker have run for real.

| Phase | State | Built | Not built |
| --- | --- | --- | --- |
| 0. Gateway and local checkout | Mostly done | Types, registry, capability matching, local adapter, `env` commands | One shared contract suite that every adapter must pass |
| 1. Docker and Podman | Mostly done | Dropped capabilities, no new privileges, no network, CPU, memory, process and time limits. Verified on Docker | Forced non-root user, read-only root filesystem. Never run on Podman |
| 2. CI | Partial | GitHub Actions and CircleCI adapters, tested with a fake command runner | Artifact collection, normalized CI results, live runs |
| 3. Device clouds | Started | Expo, Expo simulator, Revyl and BrowserStack Maestro adapters, tested with fake runners/HTTP | Shared device-cloud plugin contract and live runs. Shipyard and E2E Testing Army are placeholders that always report unavailable |
| 4. Evidence Lab and cleanup | Not started | | Provider selector in the UI, reconciliation, TTL cleanup |

The first part of this document describes the code in `src/lib/execution`. Everything under [Target design](#target-design) is a plan unless it says otherwise.

## Goal

Let Causehound run the same investigation on a local checkout, an OCI container, a CI runner, a mobile emulator, or a device cloud without leaking provider-specific lifecycle into the analysis, scoring, or UI modules.

The design uses one deep external module, the **Execution Gateway**. Concrete provider behavior sits behind an internal **Provider Adapter** seam.

## How it works

`TestEnvironmentManager` in `src/lib/environments/test-environment.ts` backs the `local` provider. It copies a repository into a private checkout, links project dependencies, runs a trusted command, applies a validated diff, runs the command again and records red/green evidence.

`Dockerfile` deploys the application. It does not provision test environments. Playwright is a test runner, not a provider.

### Gateway

```ts
class ExecutionGateway {
  providers(): Promise<ProviderDescriptor[]>;
  execute(request: ExecutionRequest): Promise<ExecutionEvidence>;
}

interface ExecutionRequest {
  providerId?: string;
  requiredCapabilities?: ProviderCapability[];
  repositoryPath: string;
  patch?: string;
  testCommand?: string;
  timeoutMs?: number;
  allowExternal?: boolean;
  parameters?: Record<string, string | boolean | string[] | Record<string, string>>;
}
```

`execute` probes every provider, selects one, checks policy, runs the adapter and redacts the evidence.

### Evidence

```ts
interface ExecutionEvidence {
  environmentId: string;
  provider: { id; label; kind; isolation };
  status: "verified" | "completed" | "failed" | "capability-unavailable" | "infrastructure-error";
  steps: EvidenceStep[];
  artifacts: Array<{ name; path; url; digest }>;
  startedAt: string;
  completedAt: string;
  cleanup: "confirmed" | "not-required" | "failed";
  metadata: Record<string, string>;
}
```

Each step records a phase (`provider`, `before`, `after`, `trigger`, `wait` or `artifact`), command, exit code, duration and truncated stdout and stderr.

`verified` requires a failing baseline and a passing run after the patch. Only the local and OCI adapters can return it. `completed` means a provider's own job exited successfully, which is the provider's claim and not a verified repair.

### Adapters

```ts
interface ProviderAdapter {
  descriptor: { id; label; kind; capabilities; isolation };
  availability(runner: CommandRunner): Promise<{ available: boolean; reason?: string }>;
  execute(request: ExecutionRequest, runner: CommandRunner): Promise<ExecutionEvidence>;
}
```

Each adapter owns its whole lifecycle inside `execute`. Commands run through an injected `CommandRunner` with an argument array, never a shell string. Tests substitute a fake runner.

### Capabilities and selection

`checkout`, `apply-patch`, `run-command`, `browser-e2e`, `mobile-build`, `ios-simulator`, `android-emulator`, `physical-device`, `network-isolation`, `interactive-debug` and `ci`.

With `--provider`, that provider is used. Otherwise the gateway takes the first available provider, in registration order, that declares every required capability. Capabilities are declared by the adapter and not proven at runtime. Consent is checked after selection, so a request that lands on an external provider without `--allow-external` fails instead of falling through to another one.

## Concrete adapters

| Provider ID | What it does | Capabilities | Tested with |
| --- | --- | --- | --- |
| `local` | Private checkout and process execution | `checkout`, `apply-patch`, `run-command` | Real runs |
| `oci` | Docker or Podman container with a mounted checkout | `checkout`, `apply-patch`, `run-command`, `network-isolation` | Real Docker run and fake runner |
| `github-actions` | Triggers a workflow with `gh`, waits, collects logs | `run-command`, `browser-e2e`, `ci` | Fake runner |
| `circleci` | Runs a job with `circleci local execute`; needs Docker | `run-command`, `browser-e2e`, `ci` | Fake runner |
| `expo` | Runs an EAS workflow with `eas workflow:run` | `mobile-build`, `ci` | Fake runner |
| `expo-simulator` | Installs and launches an EAS simulator/emulator build | `mobile-build`, `ios-simulator`, `android-emulator`, `interactive-debug` | Fake runner |
| `revyl` | Runs a Revyl test with device and OS selection | `ios-simulator`, `android-emulator`, `physical-device`, `interactive-debug` | Fake runner |
| `browserstack-maestro` | Runs Maestro suites on real iOS and Android devices | `physical-device`, `mobile-build`, `interactive-debug` | Fake HTTP against the official App Automate API |
| `shipyard` | Placeholder | Always unavailable | Fails closed |
| `e2e-testing-army` | Placeholder | Always unavailable | Fails closed |

Device-cloud adapters must not be written from memory or guessed endpoints. Each needs current API documentation, an authentication model, artifact semantics and a contract test account.

Docker and Podman share the OCI adapter with a runtime setting. CircleCI and GitHub Actions are CI orchestration. They are not equivalent to a device cloud or a security sandbox.

## Enforced today

Covered by `tests/integration/execution-safety.test.ts` and `execution-gateway.test.ts`:

- Providers outside this machine (Expo, Revyl, GitHub Actions) refuse to run without `--allow-external`, including when selected by capability.
- A patch or test command is rejected when the provider would ignore it.
- `SUBQ_API_KEY`, `CAUSEHOUND_MODEL_API_KEY` and `CAUSEHOUND_WEBHOOK_SECRET` are removed from provider processes.
- CircleCI `env` values and recognizable credentials are redacted from returned evidence.
- A GitHub Actions run is watched only when `gh` returns the ID of the run it triggered.
- A command that never ran, or timed out, is not counted as a red test.
- A container that could not be removed is reported as `cleanup: "failed"`.

## Known gaps

- Provider processes inherit every other environment variable.
- CircleCI `env` values are passed as command arguments, so other processes on the machine can see them while the job runs. Redaction is heuristic: a secret passed through `inputs`, or one with no recognizable shape, can still appear in evidence.
- The local provider's on-disk record under `.causehound/environments` is private but not redacted.
- The local provider is a private checkout, not a sandbox. Run only code you trust.
- The OCI adapter excludes `node_modules` and disables the network, so a Node project needs an image that already contains its dependencies and test runner. Containers run as the image's own user.
- There is no reconciliation. If Causehound is killed mid-run, remove its containers with `docker ps -a --filter name=causehound-`.

## Commands

```sh
pnpm cli env providers
pnpm cli env run <repository> --provider <id> --params '<json>'
```

The recorded Docker check on December 14 ran the RC-02 fixture with its known repair in an image with Vitest installed. It failed before the patch, passed after it, had no network, and left no container behind. No external provider has been called.

## Target design

This section is a plan. Interfaces and rules here are not implemented unless [Enforced today](#enforced-today) lists them. That includes signed manifests, trust states, secret handles, quota and cost policy, the egress proxy, artifact quarantine, output digests, attestation, idempotency keys, cleanup reconciliation and the adversarial mock-provider suite.

## Provider selection policy

A policy function should apply these constraints in order:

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

The descriptor already records the claimed level. The target also records whether it was attested. Docker must never be treated as a VM.

## Evidence contract

The target evidence shape adds to what is recorded today:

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

Adapters should receive credential handles, not raw secrets. Today each provider CLI uses its own stored login.

```ts
interface SecretResolver {
  resolve(handle: SecretHandle): Promise<string>;
}
```

The gateway would resolve a handle immediately before an adapter call, and each adapter would declare which handles it needs. Secrets must never be stored in environment metadata, evidence, logs or prompts.

## Failure model

Planned normalized failures. Today failures are reported through `status` and the step output:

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

If the process crashes, a reconciliation command should find records in `provisioned` or `running` state, attempt cleanup and mark the outcome. TTL cleanup should be mandatory for external providers.

## Testing strategy

Today each adapter has its own tests. The target is one shared contract suite that every adapter must pass.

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

External providers also need recorded fixtures and an opt-in live smoke test. CI runs the committed CI workflow with the gateway and fake-runner contract tests. The live OCI contract remains opt-in through `CAUSEHOUND_DOCKER_CONTRACT=1`. Device-cloud live tests should run only where credentials and explicit authorization exist.

## Rollout

The table at the top tracks what is done.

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

No trust state is tracked in code yet. A provider would move through explicit states.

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

## Recommended next change

Turn the manual Docker check into an opt-in contract test and run the same suite against the local adapter. Then define one device-cloud adapter from its official API documentation. A provider is not "supported" until its adapter passes the contract suite and its isolation claim is documented.
