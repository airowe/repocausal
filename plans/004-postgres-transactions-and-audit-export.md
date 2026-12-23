# Plan 004: Use connection-pinned PostgreSQL transactions and make audit exports store-complete

> **Executor instructions**: Follow this plan step by step. Run every verification command and confirm the expected result before moving to the next step. If anything in "STOP conditions" occurs, stop and report instead of improvising. When done, update the status row for this plan in `plans/README.md` unless a reviewer is maintaining the index.
>
> **Drift check (run first)**: `git diff --stat fbca02a..HEAD -- src/lib/intake/postgres-store.ts src/lib/intake/store.ts src/lib/audit/export.ts src/app/api/admin/audit/export/route.ts src/app/api/admin/tenant/export/route.ts src/app/admin/page.tsx scripts/cli/operations.ts tests/integration/postgres-store.test.ts tests/integration/postgres-pglite.test.ts tests/integration/postgres-live.test.ts tests/unit/audit-export.test.ts` and `git diff --stat -- src/lib/intake/postgres-store.ts src/lib/intake/store.ts src/lib/audit/export.ts`
> This plan was written against commit `fbca02a` plus the existing uncommitted agent-onboarding tree. If live code differs from the excerpts below, compare before proceeding. A mismatch is a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M (a day-ish)
- **Risk**: MED
- **Depends on**: 002 (tenant is recorded in file retention deletion records)
- **Category**: correctness / reliability / security
- **Planned at**: commit `fbca02a`, 2026-12-23

## Why this matters

There are two concrete failures in the optional PostgreSQL and audit paths:

1. `PostgresIncidentStore.deleteTenant` opens a transaction by calling `this.db.query("BEGIN")` on a pooled `SqlClient` even though `getSqlClient` exposes a connection-pinned `.transaction()` method. With a pool, `BEGIN`, `SELECT ... FOR UPDATE`, archive insert, delete and `COMMIT` can land on different connections. A connection can also be returned to the pool with an open transaction, poisoning later requests. The live and PGlite tests miss this because they use a single client without the pool wrapper.
2. `collectAuditEntries` always constructs a file-backed `IncidentInbox`. In PostgreSQL mode (an explicitly supported option), admin and CLI audit exports silently omit incident status history and retention deletion records from the database. MCP also exposes this collector without a tenant filter (Plan 005 consumes the tenant option added here).

After this plan, PostgreSQL tenant deletion and archive restore are atomic on one connection, and audit exports read from the active store (filesystem, PostgreSQL or regional store) and can be scoped to one tenant.

## Current state

- `src/lib/db/postgres.ts:36-56` — `getSqlClient` returns a `SqlClient` whose `transaction` method pins one `pool.connect()` connection:
  ```ts
  41    async transaction<T>(operation: (client: SqlClient) => Promise<T>): Promise<T> {
  42      const connection = await pool.connect();
  43      const client: SqlClient = { query: (text, values) => connection.query(text, values) as never };
  44      try {
  45        await connection.query("BEGIN");
  46        const result = await operation(client);
  47        await connection.query("COMMIT");
  48        return result;
  ```
- `src/lib/intake/postgres-store.ts:263-287` — `deleteTenant` ignores `.transaction` and runs raw pooled statements:
  ```ts
  263  async deleteTenant(tenant: string, actor: string): Promise<{ deleted: number; archivePath: string | null }> {
  264    await this.db.query("BEGIN");
  265    try {
  266      const selected = await this.db.query<{ document: StoredIncident }>("SELECT document FROM causehound_incidents WHERE tenant=$1 ORDER BY last_seen_at DESC FOR UPDATE", [tenant]);
  ...
  281        await this.db.query("COMMIT");
  282        return { deleted: selected.rows.length, archivePath: `postgres:causehound_tenant_archives/${archiveId}` };
  283      } catch (error) {
  284        await this.db.query("ROLLBACK");
  285        throw error;
  286      }
  ```
- `src/lib/intake/postgres-store.ts:348-358` already has the right pattern:
  ```ts
  348  private async withTransaction<T>(operation: (db: SqlClient) => Promise<T>): Promise<T> {
  349    if (this.db.transaction) return this.db.transaction(operation);
  350    await this.db.query("BEGIN");
  ```
- `src/lib/intake/postgres-store.ts:299-316` — `restoreTenantArchive` inserts incidents and writes an audit row with no transaction.
- `src/lib/audit/export.ts:19-69` — always constructs a file-backed inbox:
  ```ts
  19  export async function collectAuditEntries(inboxRoot = storageSettings().inboxDir): Promise<AuditEntry[]> {
  20    const inbox = new IncidentInbox(inboxRoot);
  21    const incidents = await inbox.list(10_000, { includeMerged: true });
  ...
  38    const deletions = await fs.readFile(path.join(inboxRoot, "audit", "deletions.jsonl"), "utf8").catch(() => "");
  ...
  56    const ledger = await new EvidenceLedger().read().catch(() => []);
  ```
- `src/lib/intake/store-factory.ts:9-20` — selects the active store (`PostgresIncidentStore` when configured, otherwise `IncidentInbox`).
- `src/lib/intake/postgres-store.ts:28-73` — PostgreSQL audit tables exist: `causehound_audit_deletions`, `causehound_audit_tenant_deletions`, `causehound_audit_tenant_restorations`.
- `src/lib/intake/store.ts:414-433` — file retention deletion audit records are written to `audit/deletions.jsonl`; Plan 002 adds the tenant field.
- Existing admin callers:
  - `src/app/api/admin/audit/export/route.ts:14` filters after loading all entries.
  - `src/app/api/admin/tenant/export/route.ts:17` filters after loading all entries.
  - `src/app/admin/page.tsx:33` loads all entries for a count.
  - `scripts/cli/operations.ts:174-188` exports all entries.

Measured reproduction on 2026-12-23 with a `SqlClient` that provides `.transaction`:

```json
{"deleted":1,"transactionCalls":0,"rawBeginCalls":1,"rawStatements":["BEGIN","SELECT document FROM causehound_incidents WHERE tenant=$1 ORDER BY las","INSERT INTO causehound_tenant_archives (id,tenant,archived_at,actor,do","DELETE FROM causehound_incidents WHERE tenant=$1"]}
```

## Commands you will need

| Purpose | Command | Expected on success |
|---------|---------|---------------------|
| PostgreSQL tests | `pnpm vitest run tests/integration/postgres-store.test.ts tests/integration/postgres-pglite.test.ts` | all pass |
| Audit export tests | `pnpm vitest run tests/unit/audit-export.test.ts tests/unit/mcp.test.ts` | all pass |
| Live PostgreSQL (optional) | `CAUSEHOUND_TEST_POSTGRES_URL='postgres://…' pnpm vitest run tests/integration/postgres-live.test.ts tests/integration/postgres-control-plane-live.test.ts` | all pass when a disposable server is provided |
| Typecheck | `pnpm typecheck` | exit 0 |
| Lint | `pnpm lint` | exit 0 |
| Full unit/integration suite | `pnpm test` | exit 0 |
| Production build | `pnpm build` | exit 0 |
| Browser suite | `pnpm test:e2e` | all pass |

## Scope

**In scope** (the only files you should modify):

- `src/lib/intake/postgres-store.ts`
- `src/lib/intake/store.ts`
- `src/lib/audit/export.ts`
- `src/app/api/admin/audit/export/route.ts`
- `src/app/api/admin/tenant/export/route.ts`
- `src/app/admin/page.tsx`
- `scripts/cli/operations.ts`
- `tests/integration/postgres-store.test.ts`
- `tests/integration/postgres-pglite.test.ts`
- `tests/integration/postgres-live.test.ts`
- `tests/unit/audit-export.test.ts`
- `tests/integration/audit-export-postgres-pglite.test.ts` (create if you need a dedicated PGlite audit test)
- `plans/README.md` (status row only)

**Out of scope** (do NOT touch):

- `src/lib/mcp/server.ts` — Plan 005 updates MCP callers to pass the tenant.
- `src/lib/intake/postgres-store.ts` encryption/archive-at-rest format — Plan 003 handles decoding in `getTenantArchive`.
- `docs/**` except the required `docs/progress.md` entry.
- Evidence-ledger format or its attestation; ledger retention is a separate documented gap.

## Git workflow

- Branch: `advisor/004-postgres-transactions-and-audit-export`.
- Preserve the existing uncommitted agent-onboarding changes.
- Commit message style: `Pin PostgreSQL tenant transactions and audit active store`.
- Do not push or open a PR unless the operator instructs it.

## Steps

### Step 1: Pin `deleteTenant` and `restoreTenantArchive` to one connection

In `src/lib/intake/postgres-store.ts`:

1. Replace the manual `BEGIN`/`COMMIT`/`ROLLBACK` in `deleteTenant` (`:263-287`) with `this.withTransaction(async (db) => { ... })`, and use `db.query` for every statement inside. Keep the same SQL, archive ID generation, and return value:
   ```ts
   return this.withTransaction(async (db) => {
     const selected = await db.query<{ document: StoredIncident }>(
       "SELECT document FROM causehound_incidents WHERE tenant=$1 ORDER BY last_seen_at DESC FOR UPDATE",
       [tenant]
     );
     if (selected.rows.length === 0) return { deleted: 0, archivePath: null };
     const archiveId = randomUUID();
     await db.query(
       "INSERT INTO causehound_tenant_archives (id,tenant,archived_at,actor,document_count,payload) VALUES ($1,$2,now(),$3,$4,$5::jsonb)",
       [archiveId, tenant, actor, selected.rows.length, JSON.stringify(selected.rows.map((row) => row.document))]
     );
     await db.query("DELETE FROM causehound_incidents WHERE tenant=$1", [tenant]);
     await db.query(
       "INSERT INTO causehound_audit_tenant_deletions (tenant,actor,deleted,archive_id,deleted_at) VALUES ($1,$2,$3,$4,now())",
       [tenant, actor, selected.rows.length, archiveId]
     );
     return { deleted: selected.rows.length, archivePath: `postgres:causehound_tenant_archives/${archiveId}` };
   });
   ```
2. Wrap `restoreTenantArchive` (`:299-316`) in `this.withTransaction(async (db) => { ... })` as well. Keep tenant checks, `ON CONFLICT DO NOTHING`, counts and audit insert. This prevents a partial restore when one insert or the audit insert fails.
3. Do not change the fallback in `withTransaction` (`:348-358`) in a way that breaks single-client PGlite/FakeSql tests. Production uses `getSqlClient` and `.transaction`. Add a comment if needed that pooled callers must provide `.transaction`.

### Step 2: Add a store-level retention-deletion reader

Extend `IncidentStore` in `src/lib/intake/store.ts` with a required method:

```ts
export interface RetentionDeletionRecord {
  incidentId: string;
  tenant: string | null;
  source: string | null;
  lastSeenAt: string | null;
  deletedAt: string;
  reason: string;
}

// on IncidentStore:
listRetentionDeletions(tenant?: string): Promise<RetentionDeletionRecord[]>;
```

Implement it in both stores:

- `IncidentInbox` (`src/lib/intake/store.ts`):
  - Read `path.join(this.root, "audit", "deletions.jsonl")`; return `[]` on `ENOENT`.
  - Parse each non-empty line as a record; skip malformed lines rather than trusting them.
  - Map to `RetentionDeletionRecord` (`id` → `incidentId`, `tenant` may be missing on legacy records, etc.).
  - If `tenant` is supplied, return only records with `record.tenant === tenant`; legacy records without a tenant must not be attributed to any tenant.
  - Sort newest `deletedAt` first.
- `PostgresIncidentStore` (`src/lib/intake/postgres-store.ts`):
  - Query:
    ```sql
    SELECT incident_id AS "incidentId", tenant, source,
           last_seen_at AS "lastSeenAt", deleted_at AS "deletedAt", reason
    FROM causehound_audit_deletions
    WHERE ($1::text IS NULL OR tenant=$1)
    ORDER BY deleted_at DESC
    ```
  - Convert `lastSeenAt`/`deletedAt` to ISO strings (use the existing `iso` pattern or `new Date(value).toISOString()`).

Check every `IncidentStore` test double in `tests/` for interface implementers. Update them to provide `listRetentionDeletions`, or make the method required only if all classes are under your control. If any external/fake store implements `IncidentStore`, add a small no-op method in the test double and report it.

### Step 3: Make `collectAuditEntries` store-aware and tenant-filterable

Change `src/lib/audit/export.ts` to accept either the existing string root (backward compatibility for `tests/unit/audit-export.test.ts:27`) or an options object:

```ts
export interface CollectAuditOptions {
  tenant?: string;
  store?: IncidentStore;
  inboxRoot?: string;
}

export async function collectAuditEntries(input?: string | CollectAuditOptions): Promise<AuditEntry[]> {
  const options: CollectAuditOptions = typeof input === "string" ? { inboxRoot: input } : input ?? {};
  const tenant = options.tenant;
  const store = options.store
    ?? (options.inboxRoot ? new IncidentInbox(options.inboxRoot) : await getIncidentStore(tenant));
  const incidents = await store.list(10_000, { includeMerged: true, tenant });
  ...
  const deletions = await store.listRetentionDeletions(tenant);
  ...
  const ledger = (await new EvidenceLedger().read()).filter((entry) => !tenant || entry.tenant === tenant);
  ...
}
```

Important details:

- When `input` is a string, preserve the current test behavior of reading that temporary file inbox root.
- When called with no input and PostgreSQL is configured, `getIncidentStore(undefined)` selects PostgreSQL in the default region; when a tenant is supplied, it selects that tenant's regional store.
- Filter incidents by `tenant` in the `list` call and filter ledger entries by `tenant` in memory.
- The deletion entries should use `type: "retention-deletion"`, `actor: "retention-policy"`, and carry `tenant`, `source`, `incidentId`, `deletedAt` from the store record.
- Keep the existing `detail` string shape (`Deleted after last seen ... (reason)`).
- Keep the existing sort newest-first.

Update callers:

1. `src/app/api/admin/audit/export/route.ts`: `const entries = await collectAuditEntries({ tenant: session.tenant });` (no second `.filter` needed).
2. `src/app/api/admin/tenant/export/route.ts`: `const audit = await collectAuditEntries({ tenant: session.tenant });`.
3. `src/app/admin/page.tsx`: `collectAuditEntries({ tenant: session.tenant })` so the Audit card counts only that tenant.
4. `scripts/cli/operations.ts` `audit export`: add `.option("--tenant <tenant>", "limit export to one tenant")` and call `collectAuditEntries(options.tenant ? { tenant: options.tenant } : undefined)`. Keep default global behavior for operators.
5. Do not change `auditToMarkdown` unless a test requires it; it is shared with the admin route.

### Step 4: Add regression tests

**`tests/integration/postgres-store.test.ts`:**

- Update the existing `FakeSql` to include a `transaction` method that increments `transactionCalls` and calls the operation with the same client.
- In `"exports and archive-deletes a tenant transactionally"`, assert:
  - `transactionCalls === 1`
  - no raw `"BEGIN"` query was sent (`sql.calls.some((call) => call.text === "BEGIN") === false`)
  - all statements inside the transaction carry the same client object/connection marker
- Add a rollback test: make the audit insert throw; assert the archive insert and delete are rolled back in the fake transaction (or that the transaction callback rejects and no `COMMIT` occurs).

**`tests/integration/postgres-pglite.test.ts`:**

- After `store.prune(30, tenant)` on an old incident, assert `store.listRetentionDeletions(tenant)` returns the deletion record, and `listRetentionDeletions("other")` does not.
- Assert `restoreTenantArchive` remains atomic when an inserted row fails (or at least that restored/skipped counts are correct).

**New `tests/integration/audit-export-postgres-pglite.test.ts`:**

- Create a `PGlite` client + `PostgresIncidentStore`, migrate, ingest `acme` and `beta` incidents, update acme status to `triaged`, prune acme with a retention window (set `last_seen_at` old in SQL), then call `collectAuditEntries({ store, tenant: "acme" })`.
- Assert:
  - acme status history and acme retention deletion appear;
  - no beta entry appears;
  - the result does not depend on `CAUSEHOUND_INBOX_DIR` or any file under `.causehound/inbox`.

**`tests/unit/audit-export.test.ts`:**

- Keep the existing string-argument call working.
- Add two tenants in a temp `IncidentInbox`, prune only acme with `inbox.prune(1, "acme")`, and assert tenant-scoped export contains acme's retention deletion and not beta's.
- Assert a record with legacy `tenant: null` is excluded from both tenant-filtered exports.

**`tests/integration/postgres-live.test.ts`:**

- Replace the bare `Pool` query wrapper with `getSqlClient(connectionString)` (or add `transaction` to the wrapper) so the live test actually exercises the transaction-aware production client. Close the pool in `finally`.

### Step 5: Run the full verification gates

1. `pnpm vitest run tests/integration/postgres-store.test.ts tests/integration/postgres-pglite.test.ts tests/integration/audit-export-postgres-pglite.test.ts tests/unit/audit-export.test.ts` → all pass.
2. `CAUSEHOUND_TEST_POSTGRES_URL='postgres://…' pnpm vitest run tests/integration/postgres-live.test.ts tests/integration/postgres-control-plane-live.test.ts` → pass if a disposable PostgreSQL server is available; otherwise record the skip.
3. `pnpm typecheck` → exit 0.
4. `pnpm lint` → exit 0.
5. `pnpm test` → exit 0.
6. `pnpm build` → exit 0.
7. `pnpm test:e2e` → all pass.

### Step 6: Record measured results

Append a measured section to `docs/progress.md` covering the transaction fix, store-complete audit export, and the PGlite/live test outcomes.

## Test plan

- Pool-like `SqlClient` with `.transaction`: `deleteTenant` and `restoreTenantArchive` use it, no raw pooled `BEGIN`.
- Transaction rollback: failure in the final audit insert leaves no archive/delete side effects.
- PostgreSQL audit export: status history + retention deletions from `causehound_audit_deletions`, tenant-isolated.
- File audit export: tenant-scoped and legacy null-tenant behavior.
- Existing string-root `collectAuditEntries(root)` remains compatible.
- Existing tests in `tests/integration/store-contract.test.ts` and `tests/integration/tenant-data.test.ts` remain green.

## Done criteria

ALL must hold:

- [ ] `PostgresIncidentStore.deleteTenant` and `restoreTenantArchive` use `this.withTransaction`, never raw `this.db.query("BEGIN")`.
- [ ] `IncidentStore.listRetentionDeletions` is implemented by both file and PostgreSQL stores.
- [ ] `collectAuditEntries` reads the active store, includes retention deletions, and filters incidents and ledger entries by an optional tenant.
- [ ] Admin audit export, tenant export and admin audit count all pass the session tenant.
- [ ] MCP can call `collectAuditEntries({ tenant })` (Plan 005 will wire it).
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm test:e2e` all pass.
- [ ] `docs/progress.md` records the measured results.
- [ ] `plans/README.md` row 004 is marked DONE (or BLOCKED with a reason).

## STOP conditions

Stop and report back (do not improvise) if:

- Any `IncidentStore` implementation outside `src/lib/intake/store.ts` and `src/lib/intake/postgres-store.ts` fails to compile after adding `listRetentionDeletions`; list it and decide whether it is a real store or a test double.
- The existing file audit test `tests/unit/audit-export.test.ts:27` depends on `collectAuditEntries` accepting only a string; preserve that overload as specified instead of changing the existing test silently.
- PGlite cannot execute the `causehound_audit_deletions` query because of SQL syntax; report the exact error before altering production SQL.
- A real PostgreSQL server is unavailable for the opt-in live test; mark it skipped and report that the default/PGlite tests passed rather than claiming live PostgreSQL passed.
- Any verification fails twice after a reasonable fix attempt.

## Maintenance notes

- `PostgresIncidentStore.withTransaction` still has a raw `BEGIN` fallback for single-connection clients. Any caller passing a pooled client without `.transaction` must be reviewed; production uses `getSqlClient`, which provides `.transaction`.
- Audit export currently caps incident listing at 10,000 and reads all ledger entries before filtering; if tenants grow beyond that, add server-side pagination/streaming rather than increasing the cap silently.
- MCP `audit_export` must call `collectAuditEntries({ tenant: authSettings().tenant })` after this plan. Plan 005 specifies the exact edit and multi-tenant regression test.
