# Plan 003: Make customer-key and security configuration fail closed

> **Executor instructions**: Follow this plan step by step. Run every verification command and confirm the expected result before moving to the next step. If anything in "STOP conditions" occurs, stop and report instead of improvising. When done, update the status row for this plan in `plans/README.md` unless a reviewer is maintaining the index.
>
> **Drift check (run first)**: `git diff --stat fbca02a..HEAD -- src/lib/security/data-cipher.ts src/lib/runtime/settings.ts src/lib/runtime/validate.ts src/lib/runtime/health.ts src/lib/intake/store.ts src/lib/intake/postgres-store.ts src/lib/intake/replay-guard.ts src/lib/http/rate-limit.ts .env.example` and `git diff --stat -- src/lib/security/data-cipher.ts src/lib/runtime/settings.ts src/lib/runtime/validate.ts src/lib/runtime/health.ts src/lib/intake/store.ts src/lib/intake/postgres-store.ts src/lib/intake/replay-guard.ts src/lib/http/rate-limit.ts .env.example`
> If any live file differs from the excerpts below, compare carefully before proceeding. A mismatch is a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M (a day-ish)
- **Risk**: MED
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `fbca02a`, 2026-12-23

## Why this matters

The product promises server-side secret handling and optional customer-managed encryption. Four configuration paths can silently disable or bypass that protection:

1. If `CAUSEHOUND_CMK` is present but empty (the exact shape produced by `.env.example` when an operator fills only `CAUSEHOUND_CMK_FILE`), `DataCipher.fromEnvironment` returns `null` and never reads the mounted key file. Encryption is silently off.
2. Filesystem tenant archives are written in plaintext even when `CAUSEHOUND_CMK` is configured. The live incident files are encrypted, but `deleteTenant` reads them decrypted and writes the archive as ordinary JSON.
3. An empty `CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS` parses as `0`, so the second identical delivery is accepted instead of rejected. An empty `CAUSEHOUND_RATE_LIMIT_PER_MINUTE` parses as `0`, which the rate-limit helpers treat as disabled.
4. An empty `CAUSEHOUND_ROOT` is returned as `""`; `handleMcpRequest`'s `root ?? process.cwd()` does not fall back because `""` is not nullish, and path-containment then fails with `ENOENT: realpath ''`.

After this plan, blank environment entries mean "unset" for these settings, invalid security values are rejected by the configuration check and readiness probe, customer-key archives stay encrypted at rest, and existing plaintext archives remain readable for backward compatibility.

## Current state

- `src/lib/security/data-cipher.ts:21-25`:
  ```ts
  21  static fromEnvironment(env: Record<string, string | undefined> = runtimeEnvironment()): DataCipher | null {
  22    const value = env.CAUSEHOUND_CMK
  23      ?? (env.CAUSEHOUND_CMK_FILE ? readFileSync(env.CAUSEHOUND_CMK_FILE, "utf8") : null);
  24    if (!value) return null;
  25    return new DataCipher(value.split(",").map(parseKey).filter((item) => item.length > 0));
  26  }
  ```
- `.env.example:65-67` contains both empty keys:
  ```text
  65  # Customer-managed key (32-byte base64 or 64-char hex) and metadata store
  66  CAUSEHOUND_CMK=
  67  CAUSEHOUND_CMK_FILE=
  ```
- `src/lib/intake/store.ts:342-348` reads decrypted incidents and writes a plaintext archive:
  ```ts
  342  async deleteTenant(tenant: string, actor: string): Promise<{ deleted: number; archivePath: string | null }> {
  343    const incidents = await this.exportTenant(tenant);
  ...
  347    const archivePath = path.join(archiveDir, `${tenant.replace(/[^a-zA-Z0-9._-]/g, "_")}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  348    await fs.writeFile(archivePath, `${JSON.stringify({ tenant, exportedAt: new Date().toISOString(), incidents }, null, 2)}\n`, { mode: 0o600 });
  ```
- Archive readers/writers that must become encryption-aware:
  - `src/lib/intake/store.ts:316-336` (`pruneTenantArchives`)
  - `src/lib/intake/store.ts:368-380` (`listTenantArchives`)
  - `src/lib/intake/store.ts:382-391` (`getTenantArchive`)
  - `src/lib/intake/store.ts:393-412` (`restoreTenantArchive`)
- PostgreSQL already stores raw encrypted incident documents in `causehound_tenant_archives` at `src/lib/intake/postgres-store.ts:266-275`, but `getTenantArchive` at `:294-296` returns that raw payload without decoding, so an admin download returns ciphertext when a CMK is configured.
- `src/lib/runtime/settings.ts:54-81` returns raw environment values for state paths and overrides, including `root: env.CAUSEHOUND_ROOT` at line 58.
- `src/lib/runtime/settings.ts:17-26` maps `CAUSEHOUND_TENANT_ID` with `??` (so `""` becomes an empty tenant), and `:29-43` maps `replayTtlMs` as a raw string.
- `src/lib/intake/replay-guard.ts:12` and `:68` use `Number(webhookSettings().replayTtlMs ?? DEFAULT_WEBHOOK_REPLAY_TTL_MS)`.
- `src/lib/http/rate-limit.ts:62-63` and `:79-81` use `Number(rateLimitSettings().perMinute ?? 120)`.
- `src/lib/runtime/validate.ts:7-21` validates JSON/CMK/OIDC/SAML but does not validate session-secret length, replay TTL, or rate-limit values.
- `src/lib/runtime/health.ts:47-63` calls `validateRuntimeSettings(env)` as the "configuration" readiness check.

Measured reproductions on 2026-12-23:

1. Blank inline CMK shadows the mounted key file:
   ```json
   {"omittedKeyCount":1,"blankKeyCount":null}
   ```
2. Archive contents with a configured `DataCipher`:
   ```json
   {"liveContainsPlaintext":false,"archiveContainsPlaintextTitle":true,"archiveContainsPlaintextBody":true,"archivePath":"acme-2026-12-23T16-11-55-109Z.json"}
   ```
3. Blank replay TTL and rate limit:
   ```json
   {"emptyReplayTtlFirstDuplicate":false,"emptyReplayTtlSecondDuplicate":false,"emptyRateLimitParsedLimit":0,"routeTreatsNonPositiveAsDisabled":true}
   ```
4. Blank root:
   ```json
   {"configuredRoot":"","nullishFallbackUsed":false,"resolveError":"ENOENT: no such file or directory, realpath ''"}
   ```

## Commands you will need

| Purpose | Command | Expected on success |
|---------|---------|---------------------|
| Cipher and runtime config tests | `pnpm vitest run tests/unit/data-cipher.test.ts tests/unit/runtime-settings.test.ts tests/integration/health-route.test.ts` | all pass |
| Archive tests | `pnpm vitest run tests/unit/incident-archive.test.ts tests/integration/postgres-pglite.test.ts tests/integration/tenant-data.test.ts` | all pass |
| Replay and rate-limit tests | `pnpm vitest run tests/unit/replay-guard-factory.test.ts tests/unit/rate-limit.test.ts` | all pass |
| Typecheck | `pnpm typecheck` | exit 0 |
| Lint | `pnpm lint` | exit 0 |
| Full unit/integration suite | `pnpm test` | exit 0 |
| Production build | `pnpm build` | exit 0 |
| Browser suite | `pnpm test:e2e` | all pass |

## Scope

**In scope** (the only files you should modify):

- `src/lib/security/data-cipher.ts`
- `src/lib/runtime/settings.ts`
- `src/lib/runtime/validate.ts`
- `src/lib/runtime/health.ts`
- `src/lib/intake/store.ts`
- `src/lib/intake/postgres-store.ts`
- `src/lib/intake/replay-guard.ts`
- `src/lib/http/rate-limit.ts`
- `.env.example`
- `tests/unit/data-cipher.test.ts`
- `tests/unit/runtime-settings.test.ts`
- `tests/integration/health-route.test.ts`
- `tests/unit/incident-archive.test.ts` (create)
- `tests/integration/postgres-pglite.test.ts`
- `tests/unit/replay-guard-factory.test.ts`
- `tests/unit/rate-limit.test.ts`
- `plans/README.md` (status row only)

**Out of scope** (do NOT touch):

- `src/app/page.tsx` and `src/app/inbox/page.tsx` — Plans 001 and 002.
- `src/lib/mcp/server.ts` — Plan 005 can rely on the normalized settings.
- OIDC/SAML live provider behavior, device clouds, or managed PostgreSQL recovery. These are documented external gaps.
- The `SUBQ_API_KEY` handling path; it is already server-only.

## Git workflow

- Branch: `advisor/003-customer-key-and-security-config`.
- Preserve the existing uncommitted agent-onboarding changes.
- Commit message style: `Fail closed on security configuration and encrypt tenant archives`.
- Do not push or open a PR unless the operator instructs it.

## Steps

### Step 1: Normalize blank environment values in runtime settings

In `src/lib/runtime/settings.ts`, add one small helper and use it for blank-capable string settings:

```ts
function present(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}
```

Apply it as follows:

- `authSettings(env).tenant`: `present(env.CAUSEHOUND_TENANT_ID) ?? DEFAULT_TENANT`.
- `storageSettings(env)`:
  - `postgresUrl: present(env.CAUSEHOUND_POSTGRES_URL) ?? null`
  - `root: present(env.CAUSEHOUND_ROOT)`
  - `debugRoot: present(env.CAUSEHOUND_DEBUG_ROOT) ?? present(env.CAUSEHOUND_ROOT)`
  - For every default path (`inboxDir`, `replayDir`, `rateLimitDir`, `jobDir`, `quarantineDir`, `environmentDir`, `memoryFile`, `evidenceLedgerFile`, `sessionRevocationFile`, `jobControlFile`, `samlCacheDir`), use `present(env.CAUSEHOUND_... ) ?? path.join(root, ...)`. The `*Override` fields should use `present(...) ?? null`.
  - Keep `const root = process.cwd()` for the default state location. Do not change `storageSettings().root` into the state directory; it is the authorized repository root used by analysis and MCP.
- Keep `runtime-settings.test.ts` expectations for `{}` (`root: undefined`, `debugRoot: undefined`, `postgresUrl: null`) and explicit paths passing unchanged.

### Step 2: Fix customer-key loading precedence

In `src/lib/security/data-cipher.ts`, replace the nullish-coalescing logic with an explicit non-empty precedence:

```ts
const inline = env.CAUSEHOUND_CMK?.trim();
const keyFile = env.CAUSEHOUND_CMK_FILE?.trim();
const value = inline || (keyFile ? readFileSync(keyFile, "utf8").trim() : "");
if (!value) return null;
return new DataCipher(value.split(",").map(parseKey).filter((item) => item.length > 0));
```

Required behavior:

- `CAUSEHOUND_CMK` non-empty wins over `CAUSEHOUND_CMK_FILE`.
- `CAUSEHOUND_CMK=""` or `"   "` falls back to a non-empty `CAUSEHOUND_CMK_FILE`.
- If the file is unreadable, let `readFileSync` throw (do not silently disable encryption).
- If the file is empty, `new DataCipher([])` throws `Customer-managed keys must be exactly 32 bytes`.
- Never include key material in an error message.

### Step 3: Resolve replay TTL and rate limit through validated helpers

In `src/lib/runtime/settings.ts`, add exported helpers used by both runtime code and validation:

```ts
export const DEFAULT_RATE_LIMIT_PER_MINUTE = 120;

export function resolvedReplayTtlMs(env: RuntimeEnvironment = runtimeEnvironment()): number {
  const raw = present(env.CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS);
  if (!raw) return DEFAULT_WEBHOOK_REPLAY_TTL_MS;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error("CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS must be a positive integer");
  }
  return value;
}

export function resolvedRateLimitPerMinute(env: RuntimeEnvironment = runtimeEnvironment()): number {
  const raw = present(env.CAUSEHOUND_RATE_LIMIT_PER_MINUTE);
  if (!raw) return DEFAULT_RATE_LIMIT_PER_MINUTE;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error("CAUSEHOUND_RATE_LIMIT_PER_MINUTE must be a positive integer");
  }
  return value;
}
```

Use these helpers in `src/lib/intake/replay-guard.ts` (constructor default and `createReplayGuard`), and in `src/lib/http/rate-limit.ts` (`enforceRateLimit` and `enforceTenantRateLimit`). Preserve the existing exported raw `webhookSettings()`/`rateLimitSettings()` fields if tests assert them; the helper is the parsed view.

Note: the current test `tests/unit/rate-limit.test.ts:65-66` asserts that `"0"` disables rate limiting. If you keep explicit `"0"` as a deliberate disable, the helper must return `0` only when the raw value is exactly `"0"` and blank must return 120; if you enforce positive-only, update that test and the documentation to state that disabling is no longer supported. Prefer fail-closed positive-only unless a product decision explicitly requires `"0"` to disable.

### Step 4: Validate security settings in one place

Extend `validateRuntimeSettings(env)` in `src/lib/runtime/validate.ts` to:

1. Call `resolvedReplayTtlMs(env)` and `resolvedRateLimitPerMinute(env)`.
2. Require a session secret when token or SSO login is configured:
   - If any of `CAUSEHOUND_INBOX_TOKEN`, `CAUSEHOUND_VIEWER_TOKEN`, an OIDC configuration, or a SAML login configuration is present, require `env.CAUSEHOUND_SESSION_SECRET` to be non-empty with length at least 24; otherwise throw `CAUSEHOUND_SESSION_SECRET must be at least 24 characters`.
   - The empty environment `{}` must remain valid because the app can be run as a public offline replay. Existing `tests/unit/runtime-settings.test.ts:213-227` asserts this.
3. Continue to validate tenant webhook JSON, team-map JSON, notification policy, CMK and SAML URLs.
4. Keep `readinessSnapshot` using this same validator so `/api/health/ready` returns `503` with a `configuration` error when these settings are invalid. Do not add secrets to the readiness response.

### Step 5: Encrypt filesystem tenant archives at rest

In `src/lib/intake/store.ts`, add two private helpers that mirror `readIncident`/`writePrivateJson` (`:436-456`) but for archive bundles:

```ts
private async writeArchive(target: string, bundle: { tenant: string; exportedAt: string; incidents: StoredIncident[] }): Promise<void> {
  const serialized = JSON.stringify(bundle, null, 2);
  const content = this.cipher ? this.cipher.encrypt(serialized, path.basename(target)) : serialized;
  await fs.writeFile(target, `${content}\n`, { mode: 0o600 });
}

private async readArchive(target: string): Promise<{ tenant?: string; exportedAt?: string; incidents?: StoredIncident[] }> {
  const serialized = (await fs.readFile(target, "utf8")).trim();
  if (!DataCipher.isEncrypted(serialized)) return JSON.parse(serialized);
  if (!this.cipher) throw new Error("Encrypted tenant archive requires CAUSEHOUND_CMK");
  return JSON.parse(this.cipher.decrypt(serialized, path.basename(target)));
}
```

Use `writeArchive` in `deleteTenant` (`:342-357`) and `readArchive` in:

- `pruneTenantArchives` (`:316-336`)
- `listTenantArchives` (`:368-380`)
- `getTenantArchive` (`:382-391`)

`restoreTenantArchive` already calls `getTenantArchive`, so it inherits decryption. Existing plaintext archives must remain readable because `DataCipher.isEncrypted` returns false for ordinary JSON.

Required safety behavior:

- A failed decrypt in `pruneTenantArchives` must skip the archive and never delete it.
- `getTenantArchive` should propagate a missing-key error instead of pretending the archive does not exist.
- `listTenantArchives` may skip an unreadable archive, but must not delete it.
- Keep archive file mode `0600` and the existing `.json` extension.
- No archive content or key material may appear in thrown errors or logs.

In `src/lib/intake/postgres-store.ts`, change `getTenantArchive` (`:294-296`) so the admin-visible archive payload is decoded like file archives while the database still stores the encrypted JSONB document:

```ts
const payload = result.rows[0]?.payload;
if (!Array.isArray(payload)) return payload ?? null;
return payload.map((value) => this.decode(StoredIncidentSchema.parse(value)));
```

### Step 6: Add tests

**`tests/unit/data-cipher.test.ts`:**

- Blank `CAUSEHOUND_CMK=""` plus a valid `CAUSEHOUND_CMK_FILE` loads one key.
- Whitespace `CAUSEHOUND_CMK="   "` plus the file loads one key.
- Non-empty inline `CAUSEHOUND_CMK` wins over the file.
- Missing file throws rather than returning `null`.
- File content with a trailing newline still parses.
- No key returns `null`.

**`tests/unit/runtime-settings.test.ts`:**

- `storageSettings({ CAUSEHOUND_ROOT: "" }).root` is `undefined`, and `handleMcpRequest` falls back to cwd (assert through `resolveContainedPath` or a small MCP call).
- `storageSettings({ CAUSEHOUND_ROOT: " /repos " }).root` is `"/repos"`.
- `authSettings({ CAUSEHOUND_TENANT_ID: "" }).tenant` is `"default"`.
- `resolvedReplayTtlMs({ CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS: "" })` is `600000`.
- `resolvedRateLimitPerMinute({ CAUSEHOUND_RATE_LIMIT_PER_MINUTE: "" })` is `120`.
- Invalid values (`"abc"`, `"0"` for TTL; `"abc"` and `"0"` for rate limit if fail-closed) throw the exact messages above.
- `validateRuntimeSettings({ CAUSEHOUND_INBOX_TOKEN: "token", CAUSEHOUND_SESSION_SECRET: "short" })` throws.

**`tests/integration/health-route.test.ts`:**

- With temporary writable dirs and `CAUSEHOUND_INBOX_TOKEN` plus a short session secret, `GET /api/health/ready` returns `503` and the `configuration` check is `error`.
- With a 32-byte CMK, empty `CAUSEHOUND_CMK`, and a valid `CAUSEHOUND_CMK_FILE`, readiness remains healthy and response does not reveal the key.

**New `tests/unit/incident-archive.test.ts`:**

- Create an `IncidentInbox` with a `DataCipher`, ingest an incident containing `ARCHIVE-SECRET-TITLE` / `ARCHIVE-SECRET-BODY`, call `deleteTenant("acme", "admin")`.
- Read the archive file directly: assert it does not contain either plaintext string and does contain `"__causehound_encrypted":1`.
- Assert `getTenantArchive(id, "acme")` returns the plaintext bundle, and `getTenantArchive(id, "other")` returns `null`.
- Assert `listTenantArchives("acme")` returns the correct document count and `restoreTenantArchive` restores the incident with the title intact.
- Write a legacy plaintext archive and assert `getTenantArchive` still reads it.
- Attempt to read an encrypted archive with a cipher-less `IncidentInbox` and assert it throws `Encrypted tenant archive requires CAUSEHOUND_CMK`; assert `pruneTenantArchives` does not delete it.

**`tests/integration/postgres-pglite.test.ts`:**

- With `DataCipher`, ingest, delete tenant, verify the raw `causehound_tenant_archives.payload` in the database is encrypted (does not contain plaintext title), while `getTenantArchive` returns the decoded plaintext title.

**`tests/unit/replay-guard-factory.test.ts` and `tests/unit/rate-limit.test.ts`:**

- Add blank-value cases showing the default is used (replay duplicate is rejected at the default TTL; rate limit defaults to 120) and invalid values throw.

### Step 7: Run the full verification gates

1. `pnpm vitest run tests/unit/data-cipher.test.ts tests/unit/runtime-settings.test.ts tests/integration/health-route.test.ts tests/unit/incident-archive.test.ts tests/integration/postgres-pglite.test.ts tests/integration/tenant-data.test.ts tests/unit/replay-guard-factory.test.ts tests/unit/rate-limit.test.ts` → all pass.
2. `pnpm typecheck` → exit 0.
3. `pnpm lint` → exit 0.
4. `pnpm test` → exit 0.
5. `pnpm build` → exit 0.
6. `pnpm test:e2e` → all pass.

### Step 8: Update documentation and progress

- Update `.env.example` comments if any variable's blank semantics changed (for example, note that blank `CAUSEHOUND_CMK` falls back to `CAUSEHOUND_CMK_FILE` and that replay/rate-limit values must be positive integers).
- Append a measured entry to `docs/progress.md` with the commands and results.

## Test plan

- CMK precedence: inline > file > unset, with blank strings treated as unset.
- CMK archive at rest: file and PostgreSQL archives remain encrypted while explicit reads/restores return plaintext.
- Legacy archive compatibility: existing plaintext archives remain readable.
- Readiness fail-closed: missing/short session secret with token auth is a `configuration` error.
- Replay/rate-limit blank defaults: blank values do not disable protections.
- Root normalization: blank `CAUSEHOUND_ROOT` falls back to cwd in MCP path resolution.
- Existing tests: `tests/unit/data-cipher.test.ts`, `tests/integration/health-route.test.ts`, `tests/integration/tenant-lifecycle.test.ts`, `tests/integration/postgres-pglite.test.ts`, `tests/unit/replay-guard.test.ts`, `tests/unit/rate-limit.test.ts`.

## Done criteria

ALL must hold:

- [ ] `DataCipher.fromEnvironment({ CAUSEHOUND_CMK: "", CAUSEHOUND_CMK_FILE: validFile })` returns a cipher with one key.
- [ ] `IncidentInbox.deleteTenant` writes no plaintext incident content when a customer key is configured, and `getTenantArchive`/`restoreTenantArchive` still work.
- [ ] Blank `CAUSEHOUND_ROOT`, `CAUSEHOUND_TENANT_ID`, `CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS` and `CAUSEHOUND_RATE_LIMIT_PER_MINUTE` behave as unset/default rather than disabling or breaking their features.
- [ ] `validateRuntimeSettings` and `/api/health/ready` reject invalid security configuration.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm test:e2e` all pass.
- [ ] `docs/progress.md` records the measured results.
- [ ] `plans/README.md` row 003 is marked DONE (or BLOCKED with a reason).

## STOP conditions

Stop and report back (do not improvise) if:

- The archive bundle is consumed by a script or test that assumes plaintext JSON on disk; list every such caller before changing the archive format.
- `tests/unit/rate-limit.test.ts:65-66` intentionally requires `"0"` to disable rate limiting and a product decision is needed on whether to preserve it. Preserve explicit `"0"` and reject only blank/invalid values if necessary, then report the decision.
- A readiness test expects a deployment with token auth and no session secret to be ready; that would contradict the session implementation at `src/lib/auth/session.ts:64-67` and must be an explicit product decision.
- Existing encrypted incidents cannot be decrypted after changing `DataCipher.fromEnvironment`.
- Any verification fails twice after a reasonable fix attempt.

## Maintenance notes

- Archive AAD is the archive basename (`path.basename(target)`). Renaming an archive file will make it undecryptable; do not rename archives without updating the AAD or re-encrypting.
- Postgres stores raw encrypted documents in `causehound_tenant_archives`; keep `getTenantArchive` decoding at the read boundary so admin downloads remain readable after key rotation (the configured key list handles previous keys).
- `resolvedReplayTtlMs` and `resolvedRateLimitPerMinute` are the single parsing seam for runtime and readiness. Any new caller that reads raw env strings will reintroduce the blank-string bug.
- If a KMS provider is added later, replace `readFileSync` in `DataCipher.fromEnvironment` behind the same fail-closed interface rather than scattering key reads.
