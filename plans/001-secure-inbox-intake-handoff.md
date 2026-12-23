# Plan 001: Require an authenticated, tenant-scoped session for inbox intake handoff

> **Executor instructions**: Follow this plan step by step. Run every verification command and confirm the expected result before moving to the next step. If anything in "STOP conditions" occurs, stop and report instead of improvising. When done, update the status row for this plan in `plans/README.md` unless a reviewer is maintaining the index.
>
> **Drift check (run first)**: `git diff --stat fbca02a..HEAD -- src/app/page.tsx tests/integration/intake-handoff.test.ts` and `git diff --stat -- src/app/page.tsx tests/integration/intake-handoff.test.ts`
> This plan was written against commit `fbca02a` plus the existing uncommitted agent-onboarding tree. If either command shows unexpected changes, compare the live code against the "Current state" excerpts before proceeding. A mismatch is a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S (hours)
- **Risk**: LOW
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `fbca02a`, 2026-12-23

## Why this matters

`/` is a public offline replay surface, but it also serves as the handoff target for private inbox incidents through `/?intake=<id>`. `HomePage` currently reads the incident from the file-backed store without checking a session or passing a tenant. The full `StoredIncident` object is passed as a prop to a client component, so it is serialized into the response for unauthenticated callers. Anyone who receives or guesses an intake link can read another tenant's incident title, description, stack trace, notes and repository hint. The same code also ignores PostgreSQL, so authenticated inbox-to-investigation handoff silently stops working when PostgreSQL is enabled.

After this plan, `/` remains a public demo when no `intake` parameter is supplied, while `/?intake=<id>` requires a session, redirects anonymous callers to `/login`, and reads only the signed-in tenant's incident from the configured store (filesystem or PostgreSQL).

## Current state

- `src/app/page.tsx` — public home page; no session import or check:
  ```tsx
  8  export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  9    const [dataset, params] = await Promise.all([loadDemoDataset(), searchParams]);
  10   const intakeId = single(params.intake);
  11   const initialIntake = intakeId ? await new IncidentInbox().get(intakeId) : null;
  12   const initialState: ReplayLinkState = {
  13     caseId: single(params.case),
  14     tab: single(params.tab),
  15     evidenceId: single(params.evidence)
  16   };
  17   return <CausehoundWorkspace dataset={dataset} initialState={initialState} initialIntake={initialIntake} />;
  18 }
  ```
- `src/lib/intake/store.ts:211-215` — `IncidentInbox.get(id, tenant?)` returns the incident when no tenant is supplied:
  ```ts
  211  async get(id: string, tenant?: string): Promise<StoredIncident | null> {
  212    if (!/^[a-f0-9]{16}$/.test(id)) return null;
  213    const incident = await readIncident(path.join(this.root, "incidents", `${id}.json`), this.cipher);
  214    return incident && (!tenant || incident.tenant === tenant) ? incident : null;
  215  }
  ```
- `src/lib/intake/store-factory.ts:9-20` — the configured-store seam that selects PostgreSQL or `IncidentInbox` and takes the tenant:
  ```ts
  9  export async function getIncidentStore(tenant?: string): Promise<IncidentStore> {
  10   const policy = tenant ? await getTenantPolicy(tenant) : {};
  11   const settings = regionSettings(tenant, policy.region);
  12   if (!settings.postgresUrl) return new IncidentInbox(settings.inboxDir ?? undefined);
  ...
  15   const store = new PostgresIncidentStore(client);
  ```
- `src/components/workspace/causehound-workspace.tsx:228-235` renders `initialIntake` in the workspace banner, and `:343-349` passes `initialIntake.triage.suggestedQuery` and `initialIntake.repositoryHint` into `LiveAnalysisDialog`. Because the prop crosses a server/client boundary, the entire object is serialized into the Next.js response.
- Links that depend on this handoff:
  - `src/components/inbox/inbox-client.tsx:441`: `href={`/?intake=${selected.id}`}`
  - `src/app/api/integrations/slack/commands/route.ts:118`: `new URL(`/?intake=${stored.id}`, request.url).toString()`

Measured reproduction on 2026-12-23 (temporary inbox, no session):

```sh
CAUSEHOUND_INBOX_DIR="$tmp/inbox" pnpm exec tsx -e '... HomePage({ searchParams: Promise.resolve({ intake: stored.id }) }) ...'
```

Output:

```json
{"requestedWithoutSession":true,"returnedId":"430e953ad193f59a","returnedTenant":"acme","returnedTitle":"CONFIDENTIAL-INTAKE-TITLE","returnedDescription":"CONFIDENTIAL-DESCRIPTION"}
```

Repository conventions to match:

- Server pages authenticate with `getSession` / `requireSession` from `src/lib/auth/server.ts:6-23`. See `src/app/inbox/page.tsx:12-18` for the authenticated page pattern.
- Tenant data access goes through `getIncidentStore(tenant)` in `src/lib/intake/store-factory.ts:9-20`, not directly through `IncidentInbox` unless deliberately file-only.
- `/login` only accepts `next` values that start with `/` and not `//`: `src/app/login/page.tsx:32-34`.

## Commands you will need

| Purpose | Command | Expected on success |
|---------|---------|---------------------|
| Focused regression test | `pnpm vitest run tests/integration/intake-handoff.test.ts` | all tests pass |
| Focused MCP/session regression | `pnpm vitest run tests/unit/mcp.test.ts tests/unit/session.test.ts tests/unit/auth-server.test.ts` | all tests pass |
| Typecheck | `pnpm typecheck` | exit 0 |
| Lint | `pnpm lint` | exit 0 |
| Full unit/integration suite | `pnpm test` | exit 0; all non-opt-in tests pass |
| Production build | `pnpm build` | exit 0 |
| Browser suite | `pnpm test:e2e` | all tests pass |

## Scope

**In scope** (the only files you should modify):

- `src/app/page.tsx`
- `tests/integration/intake-handoff.test.ts` (create)
- `plans/README.md` (status row only)

**Out of scope** (do NOT touch):

- `src/app/inbox/page.tsx` — separate retention defect covered by Plan 002.
- `src/components/inbox/inbox-client.tsx` and `src/app/api/integrations/slack/commands/route.ts` — their `/?intake=` links remain valid; they will redirect to login when no session exists.
- `src/lib/intake/store.ts` and `src/lib/intake/postgres-store.ts` — tenant filtering already exists in `get`.
- `data/demo/**` and the public replay when `intake` is absent.
- Any change to session signing, token formats, or cookies.

## Git workflow

- Branch: `advisor/001-secure-inbox-intake-handoff` from the current working tree.
- Preserve the existing uncommitted agent-onboarding changes in unrelated files.
- Commit message style matches the repository, for example: `Require session for inbox intake handoff`.
- Do not push or open a PR unless the operator instructs it.

## Steps

### Step 1: Add a failing integration test for the intake handoff

Create `tests/integration/intake-handoff.test.ts` using the mocking pattern from `tests/integration/inbox-lifecycle-route.test.ts:6-11`:

- Mock `@/lib/auth/server` with `{ getSession }`.
- Mock `next/navigation` with `{ redirect: redirectMock }`; `redirectMock` throws `new Error(\`REDIRECT:${target}\`)` so a redirect is observable.
- Mock `@/lib/demo/load-demo-data` with `{ loadDemoDataset: vi.fn(async () => ({ investigations: [], benchmarkReport: null })) }` to keep the test focused and fast.
- Use a temporary `CAUSEHOUND_INBOX_DIR` and delete `CAUSEHOUND_POSTGRES_URL` for the test.
- Seed two incidents through `new IncidentInbox(tempInbox)`:
  - `acme` with title `Acme intake title` and distinct description.
  - `beta` with title `Beta intake title` and distinct description.
- Import the default `HomePage` from `src/app/page.tsx`.

Write these tests and run them BEFORE changing `HomePage`:

1. **Anonymous request redirects and does not read an intake.** Mock `getSession` to return `null`; call `HomePage({ searchParams: Promise.resolve({ intake: acme.id }) })`; assert it rejects with `REDIRECT:/login?next=%2F%3Fintake%3D<encoded id>` (exact encoding produced by `encodeURIComponent`). Also assert the error message does not contain `Acme intake title` or `Beta intake title`.
2. **Signed-in acme user receives only acme intake.** Mock `getSession` to return `{ sub: "acme-admin", role: "admin", tenant: "acme", exp: future }`; call `HomePage` with `intake: acme.id`; assert the returned element's `props.initialIntake` matches `{ id: acme.id, tenant: "acme", title: "Acme intake title" }`.
3. **Signed-in acme user cannot receive beta intake.** Same session, `intake: beta.id`; assert `props.initialIntake` is `null`.
4. **Public demo still works without an intake parameter.** Mock `getSession` to return `null`; call `HomePage` with no `intake`; assert no redirect was called and `props.initialIntake` is `null`.
5. **Tenant uses the configured store factory.** Spy or mock `getIncidentStore` (or use a PostgreSQL-shaped store test if available) and assert `HomePage` calls it with `"acme"` and passes `"acme"` to `store.get(acme.id, "acme")`. If mocking the factory is cumbersome, assert the behavior through the file store plus inspect the call shape in the implementation review.

Expected before the fix: test 1 fails because `HomePage` returns with `initialIntake` for anonymous callers; test 3 fails because `IncidentInbox.get` has no tenant argument.

### Step 2: Gate the intake handoff in `src/app/page.tsx`

Change `src/app/page.tsx` to match this shape:

```tsx
import { redirect } from "next/navigation";
import { CausehoundWorkspace } from "@/components/workspace/causehound-workspace";
import { getSession } from "@/lib/auth/server";
import { loadDemoDataset } from "@/lib/demo/load-demo-data";
import { getIncidentStore } from "@/lib/intake/store-factory";
import type { StoredIncident } from "@/lib/intake/types";
import type { ReplayLinkState } from "@/lib/demo/types";

export const dynamic = "force-dynamic";

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const intakeId = single(params.intake);
  let initialIntake: StoredIncident | null = null;
  if (intakeId) {
    const session = await getSession();
    if (!session) {
      const requested = `/?intake=${encodeURIComponent(intakeId)}`;
      redirect(`/login?next=${encodeURIComponent(requested)}`);
    }
    initialIntake = await (await getIncidentStore(session.tenant)).get(intakeId, session.tenant);
  }
  const dataset = await loadDemoDataset();
  const initialState: ReplayLinkState = {
    caseId: single(params.case),
    tab: single(params.tab),
    evidenceId: single(params.evidence)
  };
  return <CausehoundWorkspace dataset={dataset} initialState={initialState} initialIntake={initialIntake} />;
}

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
```

Important details:

- Do not load the store before checking the session.
- Do not call `IncidentInbox` directly in this page.
- Do not return a 404 or a different error for an incident that exists in another tenant; returning `null` avoids confirming existence.
- Keep the unauthenticated `/` page working when `intake` is absent.

**Verify**: `pnpm vitest run tests/integration/intake-handoff.test.ts` → all five tests pass.

### Step 3: Re-run focused and full checks

1. `pnpm typecheck` → exit 0.
2. `pnpm lint` → exit 0.
3. `pnpm test` → exit 0, with the new test file reported as passed.
4. `pnpm build` → exit 0.
5. `pnpm test:e2e` → all 28 existing tests pass.

### Step 4: Record measured results

Append a concise section to `docs/progress.md` describing the fix and the exact commands/results above. This is required by `AGENTS.md`. Include that `/` remains public without `?intake=` and that the handoff now uses the configured store and session tenant.

## Test plan

New file `tests/integration/intake-handoff.test.ts`, modeled after `tests/integration/inbox-lifecycle-route.test.ts`:

- Anonymous `/?intake=<acme id>` redirects to `/login?next=...` and never returns any incident content.
- Authenticated `acme` session returns the `acme` incident.
- Authenticated `acme` session returns `null` for a `beta` incident.
- Public `/` without `intake` does not redirect and has no `initialIntake`.
- The page path goes through `getIncidentStore(session.tenant)` rather than the file-only `IncidentInbox`.

Existing verification that must remain green:
- `tests/e2e/workspace.spec.ts` public workspace and authenticated inbox tests.
- `tests/integration/inbox-lifecycle-route.test.ts`.
- `tests/unit/auth-server.test.ts` and `tests/unit/session.test.ts`.

## Done criteria

ALL must hold:

- [ ] `pnpm vitest run tests/integration/intake-handoff.test.ts` passes.
- [ ] `pnpm typecheck` exits 0.
- [ ] `pnpm lint` exits 0.
- [ ] `pnpm test` exits 0; new intake-handoff tests pass.
- [ ] `pnpm build` exits 0.
- [ ] `pnpm test:e2e` passes all tests.
- [ ] `grep -R "new IncidentInbox" src/app/page.tsx` returns no matches.
- [ ] `git status --short` shows no changes outside the in-scope files except the existing uncommitted agent-onboarding work.
- [ ] `docs/progress.md` contains the measured verification result.
- [ ] `plans/README.md` row 001 is marked DONE (or BLOCKED with a reason).

## STOP conditions

Stop and report back (do not improvise) if:

- The current `src/app/page.tsx` does not match the excerpt in "Current state".
- A unit test or E2E test starts relying on unauthenticated `/?intake=` access; that dependency must be an explicit product decision, not silently removed.
- The redirect target is rejected by `/login` (for example, double encoding causes `safeNext` to fall back to `/inbox`); adjust only the encoding so `/?intake=<id>` survives the login round trip, and report the exact final URL.
- Fixing this appears to require changing `IncidentInbox.get` or `PostgresIncidentStore.get`; those already support tenant filtering and should not be altered here.
- A verification fails twice after a reasonable fix attempt.

## Maintenance notes

- Any future public route that accepts an incident ID (for example, a share link) must authenticate and pass a tenant to the store. The public replay should never accept a private inbox lookup without a session.
- If the login flow changes its `next` validation in `src/app/login/page.tsx`, re-run the anonymous redirect test to ensure `/?intake=<id>` remains valid and still cannot redirect off-origin.
- Plan 002 changes retention in `src/app/inbox/page.tsx`, not this handoff. Plan 004 changes audit exports, not the incident store lookup used here.
