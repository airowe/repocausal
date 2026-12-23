# Plan 002: Scope retention pruning and causal-memory eviction to each tenant

> **Executor instructions**: Follow this plan step by step. Run every verification command and confirm the expected result before moving to the next step. If anything in "STOP conditions" occurs, stop and report instead of improvising. When done, update the status row for this plan in `plans/README.md` unless a reviewer is maintaining the index.
>
> **Drift check (run first)**: `git diff --stat fbca02a..HEAD -- src/app/inbox/page.tsx src/lib/intake/store.ts src/lib/intake/postgres-store.ts src/lib/memory/causal-memory.ts tests/unit/incident-retention.test.ts tests/integration/inbox-retention-route.test.ts tests/unit/causal-memory.test.ts` and `git diff --stat -- src/app/inbox/page.tsx src/lib/intake/store.ts src/lib/intake/postgres-store.ts src/lib/memory/causal-memory.ts`
> This plan was written against commit `fbca02a` plus the existing uncommitted agent-onboarding tree. If the live code differs from the "Current state" excerpts, compare carefully before proceeding. A mismatch is a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S/M (hours to a day-ish)
- **Risk**: LOW/MED
- **Depends on**: none
- **Category**: security / correctness
- **Planned at**: commit `fbca02a`, 2026-12-23

## Why this matters

The authenticated `/inbox` page computes retention from the signed-in tenant's policy, but calls `inbox.prune(retentionDays)` without passing that tenant. Both the filesystem and PostgreSQL stores interpret an absent tenant as "all tenants". A viewer or admin loading `/inbox` can therefore permanently delete another tenant's old incidents. The same retention boundary has two related defects: file-mode deletion audit records omit the tenant, and file-mode causal memory uses one global 2,000-entry cap, so one tenant's writes evict another tenant's history.

After this plan:

- `/inbox` prunes only the signed-in tenant.
- File-mode retention deletion audit records include the tenant.
- File-mode retention verifies the incident under its lock before deleting it.
- Causal memory keeps up to 2,000 entries **per tenant** in both file and PostgreSQL modes.

## Current state

- `src/app/inbox/page.tsx:9-18` — session tenant is available, but not passed to `prune`:
  ```tsx
  12   const session = await requireSession("viewer");
  13   const inbox = await getIncidentStore(session.tenant);
  14   const policy = await getTenantPolicy(session.tenant);
  15   const retentionDays = policy.retentionDays ?? Number(authSettings().inboxRetentionDays ?? 0);
  16   if (Number.isFinite(retentionDays) && retentionDays >= 1) await inbox.prune(retentionDays);
  17   const incidents = await inbox.list(200, { tenant: session.tenant });
  ```
- `src/lib/intake/store.ts:414-433` — file-mode `prune` only filters when `tenant` is supplied, writes no tenant in the deletion audit, and deletes without the per-incident lock:
  ```ts
  414  async prune(retentionDays: number, tenant?: string): Promise<number> {
  415    if (!Number.isFinite(retentionDays) || retentionDays < 1) throw new Error("Retention must be at least one day");
  ...
  424      if (!incident || (tenant && incident.tenant !== tenant) || Date.parse(incident.lastSeenAt) >= cutoff) continue;
  425      await fs.mkdir(path.dirname(auditFile), { recursive: true, mode: 0o700 });
  426      await fs.appendFile(auditFile, `${JSON.stringify({ id: incident.id, source: incident.source, lastSeenAt: incident.lastSeenAt, deletedAt: new Date().toISOString(), reason: `retention:${retentionDays}d` })}\n`, { mode: 0o600 });
  427      await fs.rm(file, { force: true });
  ```
- `src/lib/intake/postgres-store.ts:324-333` — PostgreSQL pruning uses `tenant ?? null`, so missing tenant also deletes all tenants:
  ```ts
  326    const result = await this.db.query(`
  327      WITH deleted AS (
  328        DELETE FROM causehound_incidents WHERE last_seen_at < now() - ($1 || ' days')::interval AND ($3::text IS NULL OR tenant=$3) RETURNING *
  ...
  332    ) SELECT count(*)::int AS count FROM deleted`, [retentionDays, `retention:${retentionDays}d`, tenant ?? null]);
  ```
- `src/lib/memory/causal-memory.ts:53-58` — file fallback's 2,000 cap is global across tenants, while PostgreSQL (`src/lib/persistence/postgres-coordination.ts:254-259`) trims only the current tenant to 2,000:
  ```ts
  53    const release = await this.lock();
  54    try {
  55      const data = await this.load();
  56      data.entries = [entry, ...data.entries.filter((item) => item.id !== id)].slice(0, 2_000);
  57      await this.save(data);
  58    } finally {
  ```
- Existing correct pattern for global CLI retention: `scripts/prune-inbox.ts:11-16` loops tenants and calls `store.prune(days, tenant)`.
- Existing file helpers for locks and private JSON: `src/lib/persistence/file-lock.ts:21-45`, `src/lib/intake/store.ts:436-456` (`readIncident`, `writePrivateJson`).
- Existing Postgres per-tenant causal-memory cap: `src/lib/persistence/postgres-coordination.ts:254-259`.

Measured reproduction on 2026-12-23 with a temporary two-tenant inbox (matching `src/app/inbox/page.tsx:16`):

```sh
pnpm exec tsx -e '... const removed = await inbox.prune(1); ...'
```

Output:

```json
{"callSemantics":"prune(1) with no tenant, matching src/app/inbox/page.tsx:16","removed":2,"remaining":[]}
```

Measured causal-memory reproduction on 2026-12-23 (1,999 acme entries plus one older beta entry, then one acme write):

```json
{"betaEntriesAfterAcmeWrite":0,"acmeEntriesAfterAcmeWrite":2000}
```

## Commands you will need

| Purpose | Command | Expected on success |
|---------|---------|---------------------|
| New retention tests | `pnpm vitest run tests/unit/incident-retention.test.ts tests/integration/inbox-retention-route.test.ts` | all pass |
| Causal memory tests | `pnpm vitest run tests/unit/causal-memory.test.ts` | all pass |
| Store tests | `pnpm vitest run tests/integration/webhook-intake.test.ts tests/integration/postgres-store.test.ts tests/unit/audit-export.test.ts` | all pass |
| Typecheck | `pnpm typecheck` | exit 0 |
| Lint | `pnpm lint` | exit 0 |
| Full unit/integration suite | `pnpm test` | exit 0 |
| Production build | `pnpm build` | exit 0 |
| Browser suite | `pnpm test:e2e` | all pass |

## Scope

**In scope** (the only files you should modify):

- `src/app/inbox/page.tsx`
- `src/lib/intake/store.ts`
- `src/lib/intake/postgres-store.ts` (tests only; no behavior change is expected here)
- `src/lib/memory/causal-memory.ts`
- `tests/unit/incident-retention.test.ts` (create)
- `tests/integration/inbox-retention-route.test.ts` (create)
- `tests/unit/causal-memory.test.ts` (extend)
- `tests/integration/postgres-store.test.ts` (extend)
- `plans/README.md` (status row only)

**Out of scope** (do NOT touch):

- `src/app/page.tsx` — intake handoff security is Plan 001.
- `src/lib/audit/export.ts` — audit-export store parity is Plan 004.
- `src/lib/security/data-cipher.ts` — customer-key handling is Plan 003.
- `scripts/prune-inbox.ts` — global CLI pruning is intentional and already loops tenants.
- Incident retention defaults or UI copy unless a test explicitly requires it.

## Git workflow

- Branch: `advisor/002-tenant-scoped-retention`.
- Preserve the existing uncommitted agent-onboarding changes.
- Commit message style: `Scope retention and causal memory by tenant`.
- Do not push or open a PR unless the operator instructs it.

## Steps

### Step 1: Pass the session tenant from `/inbox`

In `src/app/inbox/page.tsx`, change line 16 to prune only the active tenant:

```tsx
const retentionDays = policy.retentionDays ?? Number(authSettings().inboxRetentionDays ?? 0);
if (Number.isFinite(retentionDays) && retentionDays >= 1) await inbox.prune(retentionDays, session.tenant);
```

Do not remove the `getIncidentStore(session.tenant)` call. It selects the tenant's regional store, and the tenant argument must match that store.

### Step 2: Make file-mode pruning safe and tenant-attributed

In `src/lib/intake/store.ts`, update `IncidentInbox.prune` so each deletion:

1. Acquires the per-incident lock `${file}.lock` using `acquireFileLock` (already imported at line 7).
2. Re-reads the incident under the lock.
3. Skips if the incident disappeared, is no longer older than the cutoff, or does not belong to the provided tenant.
4. Appends a deletion audit record that includes `tenant: incident.tenant`.
5. Deletes the file and calls `this.removeFromIndex(incident.id)` while still under the lock.

Target shape:

```ts
async prune(retentionDays: number, tenant?: string): Promise<number> {
  if (!Number.isFinite(retentionDays) || retentionDays < 1) throw new Error("Retention must be at least one day");
  const incidentsDir = path.join(this.root, "incidents");
  const auditFile = path.join(this.root, "audit", "deletions.jsonl");
  const cutoff = Date.now() - retentionDays * 86_400_000;
  let removed = 0;
  for (const name of await fs.readdir(incidentsDir).catch(() => [] as string[])) {
    if (!/^[a-f0-9]{16}\.json$/.test(name)) continue;
    const file = path.join(incidentsDir, name);
    const release = await acquireFileLock(`${file}.lock`);
    try {
      const incident = await readIncident(file, this.cipher);
      if (!incident || (tenant && incident.tenant !== tenant) || Date.parse(incident.lastSeenAt) >= cutoff) continue;
      await fs.mkdir(path.dirname(auditFile), { recursive: true, mode: 0o700 });
      await fs.appendFile(auditFile, `${JSON.stringify({
        id: incident.id,
        tenant: incident.tenant,
        source: incident.source,
        lastSeenAt: incident.lastSeenAt,
        deletedAt: new Date().toISOString(),
        reason: `retention:${retentionDays}d`
      })}\n`, { mode: 0o600 });
      await fs.rm(file, { force: true });
      this.removeFromIndex(incident.id);
      removed += 1;
    } finally {
      await release();
    }
  }
  return removed;
}
```

Do not change the PostgreSQL prune query's semantics. It already supports a tenant filter through `$3`; add a Postgres unit test proving the tenant is passed. `scripts/prune-inbox.ts` remains the supported way to prune all tenants deliberately.

### Step 3: Make the file causal-memory cap per tenant

In `src/lib/memory/causal-memory.ts`, change the file-mode update so every tenant retains up to 2,000 of its own entries and no tenant can evict another tenant's entries:

```ts
const MAX_ENTRIES_PER_TENANT = 2_000;
```

Target behavior inside `remember` after `const data = await this.load()`:

```ts
const merged = new Map(data.entries.map((item) => [item.id, item]));
merged.set(entry.id, entry);
const byTenant = new Map<string, CausalMemoryEntry[]>();
for (const item of merged.values()) {
  const list = byTenant.get(item.tenant) ?? [];
  list.push(item);
  byTenant.set(item.tenant, list);
}
data.entries = [...byTenant.values()].flatMap((items) =>
  items
    .sort((left, right) => right.rememberedAt.localeCompare(left.rememberedAt) || left.id.localeCompare(right.id))
    .slice(0, MAX_ENTRIES_PER_TENANT)
);
await this.save(data);
```

Delete the old global `.slice(0, 2_000)` line. Keep the file lock and atomic temp-file write.

### Step 4: Add regression tests

**New `tests/unit/incident-retention.test.ts`:**

- Seed `acme-old` and `beta-old` with `lastSeenAt` ten days ago and `acme-recent` with `lastSeenAt` now in a temporary `IncidentInbox`.
- Call `inbox.prune(1, "acme")`.
- Assert:
  - returns `1`;
  - `acme-old` is gone;
  - `beta-old` and `acme-recent` remain (`get` with their tenants);
  - `audit/deletions.jsonl` contains one record with `tenant: "acme"`.
- Add a second case calling `inbox.prune(1)` (no tenant) and assert both tenants' old incidents are removed and each audit record carries its own tenant. This documents deliberate global CLI behavior.

**New `tests/integration/inbox-retention-route.test.ts`:**

- Mock `@/lib/auth/server` `requireSession` to return `{ sub: "viewer", role: "viewer", tenant: "acme", exp: future }`.
- Mock `@/lib/tenants/policy` `getTenantPolicy` to return `{ retentionDays: 1 }`.
- Mock `@/components/inbox/inbox-client` to a trivial component if needed so the test does not require browser APIs.
- Set `CAUSEHOUND_INBOX_DIR` to a temporary inbox and delete `CAUSEHOUND_POSTGRES_URL`.
- Seed `acme-old` (ten days old), `beta-old` (ten days old) and `acme-recent` (now).
- Call the default `InboxPage` from `src/app/inbox/page.tsx` with `{ searchParams: Promise.resolve({}) }`.
- Assert:
  - `acme-old` no longer resolves in `acme`;
  - `beta-old` still resolves in `beta`;
  - `acme-recent` still resolves in `acme`;
  - no beta incident was deleted.
- Include a case where the tenant's policy is absent and `CAUSEHOUND_INBOX_RETENTION_DAYS=1` is set; assert pruning is still limited to `acme`.
- Also assert the rendered element receives only `acme` incidents (the page already calls `list(200, { tenant: session.tenant })`).

**Extend `tests/unit/causal-memory.test.ts`:**

- Construct a `memory.json` with 1,999 entries for `acme` and one older entry for `beta` (writing the file directly is fast and avoids 2,000 locks). Use the `FileSchema` shape in `src/lib/memory/causal-memory.ts:10-21`.
- Call `memory.remember(acmeAnalysis, "acme")`.
- Assert `await memory.list("beta")` still has length `1` and `await memory.list("acme")` has length `2_000`. The oldest acme entry should be evicted.
- Add a second case with 2,000 `beta` entries followed by one `acme` entry, asserting beta remains at 2,000.

**Extend `tests/integration/postgres-store.test.ts`:**

- Call `new PostgresIncidentStore(fakeSql).prune(30, "acme")`.
- Assert the query values are `[30, "retention:30d", "acme"]` and the SQL still includes `($3::text IS NULL OR tenant=$3)`.
- Keep the existing global `prune(30)` test with `null` intact.

### Step 5: Run the full verification gates

1. `pnpm vitest run tests/unit/incident-retention.test.ts tests/integration/inbox-retention-route.test.ts tests/unit/causal-memory.test.ts tests/integration/postgres-store.test.ts` → all pass.
2. `pnpm typecheck` → exit 0.
3. `pnpm lint` → exit 0.
4. `pnpm test` → exit 0.
5. `pnpm build` → exit 0.
6. `pnpm test:e2e` → all pass.

### Step 6: Record measured results

Add a section to `docs/progress.md` with the fix, the tenant-isolation tests, and the exact command results.

## Test plan

- File retention isolation: acme prune leaves beta and recent acme incidents untouched, and records the tenant in the audit log.
- Route retention isolation: `/inbox` for acme does not prune beta even when retention is set by policy or environment default.
- PostgreSQL retention filter: the tenant argument reaches SQL; global pruning still works when no tenant is supplied.
- Causal memory per-tenant cap: a noisy tenant cannot evict another tenant's entries in file mode, and the cap remains 2,000 per tenant.
- Existing `tests/integration/tenant-lifecycle.test.ts` and `tests/integration/webhook-intake.test.ts` remain green.

## Done criteria

ALL must hold:

- [ ] `src/app/inbox/page.tsx:16` calls `inbox.prune(retentionDays, session.tenant)`.
- [ ] File-mode deletion records include `tenant`.
- [ ] File-mode pruning locks and re-checks each incident before deletion.
- [ ] File-mode causal memory caps each tenant at 2,000 entries without cross-tenant eviction.
- [ ] `pnpm vitest run tests/unit/incident-retention.test.ts tests/integration/inbox-retention-route.test.ts tests/unit/causal-memory.test.ts tests/integration/postgres-store.test.ts` passes.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm test:e2e` all pass.
- [ ] No changes outside the in-scope files except the existing uncommitted agent-onboarding work and the `docs/progress.md` entry.
- [ ] `plans/README.md` row 002 is marked DONE (or BLOCKED with a reason).

## STOP conditions

Stop and report back (do not improvise) if:

- The current code does not match the "Current state" excerpts.
- A test shows that another caller depends on `prune(retentionDays)` with no tenant to intentionally prune all tenants during a page render. Only the CLI (`scripts/prune-inbox.ts`) should retain global pruning.
- The per-incident lock causes a deadlock with `IncidentInbox.ingest` or another mutation; inspect the lock order and report before changing the lock strategy.
- Changing the file causal-memory cap breaks existing `search` ordering assumptions; preserve newest-first behavior and report the failing assertion.
- Any verification fails twice after a reasonable fix attempt.

## Maintenance notes

- `IncidentInbox.prune` still scans the incidents directory on every `/inbox` render when retention is configured. A future optimization can prefilter with `loadIndex` (see `src/lib/intake/store.ts:185-209`), but the correctness fix must not rely on a potentially stale cache; the locked re-read remains authoritative.
- Keep global retention in `scripts/prune-inbox.ts`, which runs under an operator-controlled schedule and reports per-tenant counts.
- If per-tenant causal memory retention becomes configurable, share the constant or config between the file and PostgreSQL implementations so they do not drift again.
