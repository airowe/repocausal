# Plan 005: Harden the MCP server's tenant boundary and external-workspace verification

> **Executor instructions**: Follow this plan step by step. Run every verification command and confirm the expected result before moving to the next step. If anything in "STOP conditions" occurs, stop and report instead of improvising. When done, update the status row for this plan in `plans/README.md` unless a reviewer is maintaining the index.
>
> **Drift check (run first)**: `git diff --stat fbca02a..HEAD -- src/lib/mcp/server.ts src/lib/analysis/verify-patch.ts tests/unit/mcp.test.ts tests/integration/mcp-stdio.test.ts tests/unit/vscode-extension.test.ts docs/agents.md docs/mcp.md` and `git diff --stat -- src/lib/mcp/server.ts src/lib/analysis/verify-patch.ts tests/unit/mcp.test.ts tests/integration/mcp-stdio.test.ts tests/unit/vscode-extension.test.ts`
> This plan was written against commit `fbca02a` plus the uncommitted agent-onboarding changes in these files. Compare the live files to the excerpts below before proceeding. A mismatch is a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M (a day-ish)
- **Risk**: MED
- **Depends on**: 003 (normalized blank env), 004 (`collectAuditEntries({ tenant })` option)
- **Category**: security / correctness / dx
- **Planned at**: commit `fbca02a`, 2026-12-23

## Why this matters

The undelivered agent-onboarding work added `verify_patch` and documented the MCP server as an eight-tool local boundary. Three problems remain:

1. **Cross-tenant reads through MCP.** `audit_export` calls `collectAuditEntries()` with no tenant filter and returns entries for every tenant. `trace_cross_repo_dependency` accepts a caller-supplied `tenant` string and uses it in place of `CAUSEHOUND_TENANT_ID`, so an agent configured for tenant `acme` can request tenant `beta`. `search_causal_memory` is correctly scoped to `authSettings().tenant`, which shows the intended pattern.
2. **`verify_patch` only works when the MCP server's cwd is the Causehound checkout.** `verifyPatch` resolves `node_modules`, `vitest.config`, and `vitest.mjs` with `path.resolve(...)` against `process.cwd()`. The VS Code extension intentionally starts the MCP server with `cwd` set to the user's project (`extensions/vscode/extension.js:29`), and docs tell users to launch the CLI from any project. The tool therefore fails with `Cannot find module '<project>/node_modules/vitest/vitest.mjs'` or similar. Under VS Code, `process.execPath` is Electron, and the child environment does not include `ELECTRON_RUN_AS_NODE=1`, so the verifier can launch Electron instead of Node.
3. **Tool execution failures use JSON-RPC protocol errors.** `handleMcpRequest` catches every `callTool` error and returns `{ error: { code: -32603, ... } }`. MCP tools/call expects execution failures in a result with `isError: true` so the agent can read the message and recover; JSON-RPC errors are for malformed protocol requests and unknown methods. Unknown tools, missing arguments, containment rejections and invalid incident JSON all currently produce a JSON-RPC error.

After this plan, the MCP server is tenant-bound, reports tool failures in the standard MCP result shape, and verifies benchmark patches from an external workspace using the Causehound installation's own Vitest runtime.

## Current state

- `src/lib/mcp/server.ts:19-28` defines the tools:
  ```ts
  23  { name: "verify_patch", description: "Apply a unified diff in a disposable checkout. With runTests, run the fixed benchmark test command only for reviewed benchmark snapshots.", inputSchema: { ... } },
  25  { name: "audit_export", description: "Export the local audit trail as Markdown.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  27  { name: "trace_cross_repo_dependency", description: "Trace a service dependency path and reverse blast radius across repositories.", inputSchema: { type: "object", properties: { manifestPath: { type: "string" }, from: { type: "string" }, to: { type: "string" }, tenant: { type: "string" } }, required: ["manifestPath", "from"], additionalProperties: false } }
  ```
- `src/lib/mcp/server.ts:40-49` — errors from any tool become `-32603`, and successful calls hardcode `isError: false`:
  ```ts
  40    if (request.method === "tools/call") {
  41      const name = String(request.params?.name ?? "");
  42      const args = (request.params?.arguments ?? {}) as Record<string, unknown>;
  43      const result = await callTool(name, args, root);
  44      return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(result, null, 2).slice(0, 200_000) }], isError: false } };
  45    }
  ...
  47    } catch (error) {
  48      return rpcError(id, -32603, error instanceof Error ? error.message : "Tool failed");
  49    }
  ```
- `src/lib/mcp/server.ts:79-92` — tenant handling:
  ```ts
  79    if (name === "audit_export") {
  80      const entries = await collectAuditEntries();
  81      return { entries: entries.length, markdown: auditToMarkdown(entries).slice(0, 200_000) };
  82    }
  83    if (name === "search_causal_memory") {
  84      return new CausalMemory().search({ tenant: authSettings().tenant, query: requiredString(args, "query"), limit: typeof args.limit === "number" ? args.limit : undefined });
  85    }
  86    if (name === "trace_cross_repo_dependency") {
  87      const manifestPath = await resolveContainedPath(root, requiredString(args, "manifestPath"), "Path");
  88      const tenant = typeof args.tenant === "string" ? args.tenant : authSettings().tenant;
  89      const graph = buildCrossRepoGraph(JSON.parse(await fs.readFile(manifestPath, "utf8")), tenant);
  ```
- `src/lib/analysis/verify-patch.ts:19` and `:82-90` — cwd-dependent runtime and restricted env without Electron Node mode:
  ```ts
  19  export const BENCHMARK_TEST_COMMAND = 'pnpm exec vitest run --config "$PWD/vitest.benchmark.config.ts" --root {repo} --reporter=dot';
  ...
  42    const env: NodeJS.ProcessEnv = { NODE_ENV: "test", PATH: "/usr/bin:/bin", HOME: scratch, TMPDIR: scratch, TZ: "America/New_York", GIT_CONFIG_NOSYSTEM: "1" };
  ...
  82    // Make the project runner available only after both snapshot checks.
  83    await fs.symlink(path.resolve("node_modules"), path.join(scratch, "node_modules"), "dir");
  84    const test = async (repo: string) => {
  85      try {
  86        const output = await execute(process.execPath, [
  87          path.resolve("node_modules/vitest/vitest.mjs"), "run", "--config", path.resolve("vitest.benchmark.config.ts"),
  88          "--root", repo, "--reporter=json", "--outputFile", path.join(repo, "result.json")
  89        ], { cwd: scratch, env, encoding: "utf8", timeout: options.timeoutMs ?? 120_000, maxBuffer: 256_000 });
  ```
- `extensions/vscode/extension.js:21-30` sets `server.cwd = workspace.uri`, and `:81-84` keeps that cwd on resolution. That is correct for finding the user's repository, but it means the MCP server's `cwd` is normally not the Causehound checkout.
- Tests that currently mask the bug:
  - `tests/unit/mcp.test.ts:63-100` runs from the Causehound repository root.
  - `tests/unit/vscode-extension.test.ts:135-151` uses the Causehound repository itself as `workspaceRoot`.

Measured reproductions on 2026-12-23:

1. MCP audit export with `CAUSEHOUND_TENANT_ID=acme` and ledger entries for acme and beta:
   ```json
   {"configuredTenant":"acme","returnedEntries":2,"containsAcme":true,"containsBeta":true}
   ```
2. `verify_patch` with `runTests: true` while `process.cwd()` is a temporary directory and `root` is the Causehound checkout:
   ```json
   {"cwdWasCausehoundCheckout":false,"status":"failed","patchApplied":true,"testsRun":true,"stderr":"node:internal/modules/cjs/loader:1478\n  throw err;\n  ^\n\nError: Cannot find module '/private/var/folders/.../causehound-cwd-proof"}
   ```
3. Unknown tool and missing argument currently return JSON-RPC errors:
   ```json
   {"unknownTool":{"jsonrpc":"2.0","id":1,"error":{"code":-32603,"message":"Unknown tool: missing"}},"missingArg":{"jsonrpc":"2.0","id":2,"error":{"code":-32603,"message":"Missing string argument: repositoryPath"}}}
   ```

## Commands you will need

| Purpose | Command | Expected on success |
|---------|---------|---------------------|
| MCP tests | `pnpm vitest run tests/unit/mcp.test.ts tests/integration/mcp-stdio.test.ts tests/unit/vscode-extension.test.ts` | all pass |
| Patch verification tests | `pnpm vitest run tests/integration/execution-safety.test.ts tests/unit/evidence-validation.test.ts` | all pass |
| Typecheck | `pnpm typecheck` | exit 0 |
| Lint | `pnpm lint` | exit 0 |
| Full unit/integration suite | `pnpm test` | exit 0 |
| Production build | `pnpm build` | exit 0 |
| Browser suite | `pnpm test:e2e` | all pass |
| Built CLI MCP smoke | `printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}' \| node dist/cli.js mcp serve` | two JSON-RPC responses, `tools/list` contains 8 tools |

## Scope

**In scope** (the only files you should modify):

- `src/lib/analysis/verify-patch.ts`
- `src/lib/mcp/server.ts`
- `tests/unit/mcp.test.ts`
- `tests/integration/mcp-stdio.test.ts`
- `tests/unit/vscode-extension.test.ts`
- `docs/agents.md`
- `docs/mcp.md`
- `plans/README.md` (status row only)

**Out of scope** (do NOT touch):

- `extensions/vscode/extension.js` — its cwd = workspace behavior is correct; the MCP server must be independent of its cwd.
- `src/lib/audit/export.ts` — Plan 004 adds the tenant option.
- `src/lib/intake/store.ts` / `postgres-store.ts` — tenant filtering already exists in their `get` methods.
- Live-analysis, publishing, notifications, inbox mutation, or Huse queue tools in MCP; the boundary stays local-only.
- `BENCHMARK_TEST_COMMAND` display string semantics; keep the benchmark snapshot equality check intact.

## Git workflow

- Branch: `advisor/005-mcp-tenant-boundary-and-external-runtime`.
- Preserve the existing uncommitted agent-onboarding changes in these files.
- Commit message style: `Harden MCP tenant boundaries and external workspace verification`.
- Do not push or open a PR unless the operator instructs it.

## Steps

### Step 1: Resolve the benchmark runtime from the Causehound installation, not cwd

In `src/lib/analysis/verify-patch.ts`:

1. Add a helper that walks upward from `fileURLToPath(import.meta.url)` to find a directory containing both `vitest.benchmark.config.ts` and `node_modules/vitest/vitest.mjs`:
   ```ts
   import { fileURLToPath } from "node:url";

   async function resolveBenchmarkRuntimeRoot(): Promise<string> {
     let current = path.dirname(fileURLToPath(import.meta.url));
     while (true) {
       try {
         await Promise.all([
           fs.access(path.join(current, "vitest.benchmark.config.ts")),
           fs.access(path.join(current, "node_modules", "vitest", "vitest.mjs"))
         ]);
         return current;
       } catch {
         // Keep walking toward the Causehound installation root.
       }
       const parent = path.dirname(current);
       if (parent === current) throw new Error("Causehound benchmark runtime files were not found");
       current = parent;
     }
   }
   ```
   This must work both from source (`src/lib/analysis/verify-patch.ts` → repo root) and from the bundled CLI (`dist/cli.js` → repo root).
2. Export a pure child-environment helper so the Electron behavior is testable:
   ```ts
   export function verifyChildEnvironment(scratch: string): NodeJS.ProcessEnv {
     return {
       NODE_ENV: "test",
       PATH: "/usr/bin:/bin",
       HOME: scratch,
       TMPDIR: scratch,
       TZ: "America/New_York",
       GIT_CONFIG_NOSYSTEM: "1",
       ELECTRON_RUN_AS_NODE: "1"
     };
   }
   ```
   Use it in place of the inline `env` at line 42. Keep the environment allowlist narrow; do not inherit `process.env`.
3. When `options.testCommand === BENCHMARK_TEST_COMMAND`, resolve `runtimeRoot` once:
   - `const runtimeRoot = options.testCommand === BENCHMARK_TEST_COMMAND ? await resolveBenchmarkRuntimeRoot() : null;`
   - If a reviewed snapshot matches but `runtimeRoot` is null or its files are missing, return `status: "not-run"` with a clear `stderr` such as `"Benchmark test runtime is not available in this installation."` Do not fall back to the user's project `node_modules`.
   - Use `path.join(runtimeRoot, "node_modules")` for the symlink at line 83.
   - Use `path.join(runtimeRoot, "node_modules", "vitest", "vitest.mjs")` and `path.join(runtimeRoot, "vitest.benchmark.config.ts")` at lines 86-87.
   - Keep `cwd: scratch` for the child command so it cannot execute in the user's project.
4. Do not change the two reviewed-snapshot checks (`originalDigest` and post-patch snapshot) or the fixed-command restriction.

### Step 2: Return MCP tool failures as `isError: true` results

In `src/lib/mcp/server.ts`, keep JSON-RPC errors for protocol-level failures (`-32600` invalid request, `-32601` unknown method, `-32700` parse error), but wrap the `callTool` invocation inside `tools/call`:

```ts
if (request.method === "tools/call") {
  const name = String(request.params?.name ?? "");
  const args = (request.params?.arguments ?? {}) as Record<string, unknown>;
  try {
    const result = await callTool(name, args, root);
    return {
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: JSON.stringify(result, null, 2).slice(0, 200_000) }],
        isError: false
      }
    };
  } catch (error) {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: error instanceof Error ? error.message : "Tool failed" }],
        isError: true
      }
    };
  }
}
```

This means unknown tool names, missing/invalid arguments, path containment failures, missing files and invalid incident JSON all become `result.isError === true` with a readable text message. Successful calls stay `result.isError === false`. Update the MCP tests that currently assert `response.error` for tool failures.

### Step 3: Bind MCP audit, memory and dependency tools to `CAUSEHOUND_TENANT_ID`

In `src/lib/mcp/server.ts`:

1. Add a small helper:
   ```ts
   function configuredTenant(): string {
     return authSettings().tenant.trim() || "default";
   }
   ```
2. `audit_export`:
   ```ts
   if (name === "audit_export") {
     const entries = await collectAuditEntries({ tenant: configuredTenant() });
     return { entries: entries.length, markdown: auditToMarkdown(entries).slice(0, 200_000) };
   }
   ```
   This depends on Plan 004's `CollectAuditOptions`; if Plan 004 has already added it, no extra filtering is needed. If not, use the helper only after Plan 004 lands.
3. `search_causal_memory`: use `configuredTenant()` instead of raw `authSettings().tenant` (after Plan 003 this is equivalent, but keeps MCP self-consistent if Plan 003 is delayed).
4. `trace_cross_repo_dependency`:
   - Remove `tenant` from the tool's `inputSchema` at lines 27.
   - If a caller still supplies `args.tenant`, reject it:
     ```ts
     if (args.tenant !== undefined) {
       throw new Error("The tenant is fixed by CAUSEHOUND_TENANT_ID and cannot be supplied as an argument.");
     }
     const tenant = configuredTenant();
     ```
   - Use `tenant` in `buildCrossRepoGraph(...)`.
5. Update `docs/agents.md` and `docs/mcp.md` so the `trace_cross_repo_dependency` argument list no longer advertises an optional `tenant` and so `audit_export` is documented as scoped by `CAUSEHOUND_TENANT_ID`.

Do not alter the deliberate local-only boundary: no tool may start a live analysis, send a notification, publish code, or mutate the inbox/Huse queue.

### Step 4: Add regression tests

**`tests/unit/mcp.test.ts`:**

1. **Multi-tenant audit and dependency scoping:**
   - Use a temporary `CAUSEHOUND_EVIDENCE_LEDGER`, temporary `CAUSEHOUND_INBOX_DIR`, and set `CAUSEHOUND_TENANT_ID=acme` (restore all in `finally`).
   - Append an `acme` ledger entry and a `beta` ledger entry.
   - Ingest an `acme` incident and a `beta` incident if testing incident history; otherwise assert the ledger counts.
   - Create a dependency manifest with one `acme` repository and one `beta` repository.
   - Call `audit_export`: assert the text includes `acme` and not `beta`, and `entries` counts only acme.
   - Call `trace_cross_repo_dependency` with `{ manifestPath, from: "acme-svc" }`: assert the response contains `acme` and not `beta`.
   - Call `trace_cross_repo_dependency` with `{ manifestPath, from: "acme-svc", tenant: "beta" }`: assert `result.isError === true` and the text explains that tenant is fixed by `CAUSEHOUND_TENANT_ID`; no beta data appears.
   - Call `search_causal_memory` after remembering one acme and one beta analysis: assert only acme is returned.
2. **External-workspace `verify_patch`:**
   - Save and change `process.cwd()` to a temporary directory that is not the Causehound checkout, then call `verify_patch` with `root = process.cwd()` of the real repo (passed as the second argument to `handleMcpRequest`), `repositoryPath: "benchmarks/RC-02-cache-invalidation/repo"`, `patchPath: "benchmarks/RC-02-cache-invalidation/fix.patch"`, and `runTests: true`.
   - Assert `status: "passed"`, `patchApplied: true`, `testsRun: true`, `failingBefore: true`, `passingAfter: true`. Restore cwd in `finally`.
   - Add a `runTests: false` or omitted case and assert `status: "not-run"`, `patchApplied: true`, `testsRun: false`.
3. **MCP error result shape:**
   - Replace assertions that expect `response.error` for tool failures with assertions on `response.result`:
     - unknown tool → `isError: true` and text contains `"Unknown tool"`;
     - missing argument → `isError: true` and text contains `"Missing string argument: repositoryPath"`;
     - escaped path → `isError: true` and text contains `"outside CAUSEHOUND_ROOT"`.
   - Keep protocol error tests (invalid JSON-RPC, unknown method) asserting `response.error`.
   - Add an assertion that a successful `ping`/`tools/list` or `scan_repository` remains free of `result.isError` (or `tools/call` success has `isError: false`).
4. **Child environment helper:**
   - Import `verifyChildEnvironment` and assert `ELECTRON_RUN_AS_NODE` is `"1"`, and that no arbitrary parent environment variable is included.

**`tests/integration/mcp-stdio.test.ts`:**

- Add one `tools/call` for a missing required argument and assert the response has `result.isError === true` and no top-level `error`.
- Optionally add a quick `verify_patch` with `runTests: false` if runtime permits; don't make the stdio test slow.

**`tests/unit/vscode-extension.test.ts`:**

- Add a case using a temporary workspace outside the Causehound repository and an absolute `cliPath`; assert `provideMcpServerDefinitions` returns a definition whose `cwd` is the external workspace and whose args still point at the absolute CLI. This documents why `verifyPatch` must not resolve runtime files from cwd.
- Cover `resolveMcpServerDefinition` in the missing-CLI and no-workspace branches if straightforward.

### Step 5: Run the full verification gates

1. `pnpm vitest run tests/unit/mcp.test.ts tests/integration/mcp-stdio.test.ts tests/unit/vscode-extension.test.ts tests/integration/execution-safety.test.ts tests/unit/evidence-validation.test.ts` →
all pass.
2. `pnpm typecheck` → exit 0.
3. `pnpm lint` → exit 0.
4. `pnpm test` → exit 0.
5. `pnpm build` → exit 0.
6. `pnpm test:e2e` → all pass.
7. `pnpm build:cli` (optional, if dist is stale) and the built stdio smoke check in the commands table → two JSON-RPC responses with eight tools.

### Step 6: Record measured results

Append a section to `docs/progress.md` with the tenant-scoping tests, the external-cwd verification, MCP error-shape coverage, and exact command results.

## Test plan

- MCP tenant isolation with two tenants for audit export, causal memory and cross-repository dependency tracing.
- Caller-supplied tenant override rejected with `isError: true`.
- `verify_patch` succeeds when the MCP server's cwd is a temporary external workspace and `CAUSEHOUND_ROOT` is the Causehound checkout.
- `verify_patch` with `runTests` disabled returns applicability-only `not-run`.
- Tool execution failures return `result.isError: true`; protocol errors still return JSON-RPC `error`.
- `verifyChildEnvironment` preserves `ELECTRON_RUN_AS_NODE=1` and does not inherit secrets.
- Existing MCP stdio handshake, VS Code provider, and patch-verification tests remain green.

## Done criteria

ALL must hold:

- [ ] `verifyPatch` resolves `node_modules`, `vitest.mjs` and `vitest.benchmark.config.ts` from the Causehound installation, not `process.cwd()`.
- [ ] `verifyChildEnvironment(scratch).ELECTRON_RUN_AS_NODE === "1"` and the env remains allowlisted.
- [ ] `audit_export` uses the configured tenant; `trace_cross_repo_dependency` rejects caller-supplied tenant overrides and uses `CAUSEHOUND_TENANT_ID`; `search_causal_memory` uses the same tenant.
- [ ] MCP `tools/call` failures return `{ content, isError: true }`, not JSON-RPC errors.
- [ ] Multi-tenant and external-cwd regression tests pass.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm test:e2e` all pass.
- [ ] `docs/progress.md` records the measured results.
- [ ] `plans/README.md` row 005 is marked DONE (or BLOCKED with a reason).

## STOP conditions

Stop and report back (do not improvise) if:

- The Causehound runtime root cannot be found from `import.meta.url` in either source or the bundled `dist/cli.js`; report the resolved paths before changing the search strategy.
- A reviewed benchmark snapshot fails to reproduce because `node_modules` from a different directory changes module resolution; do not weaken the reviewed-snapshot check.
- An MCP client in the repository's test environment requires JSON-RPC `-32603` errors for tool failures; confirm the MCP client behavior and report before changing it.
- Existing uncommitted MCP/VS Code changes are overwritten or dropped while editing these files.
- Any verification fails twice after a reasonable fix attempt.

## Maintenance notes

- `resolveBenchmarkTestRuntimeRoot` should find the installation root by presence of both the benchmark config and Vitest; if the production Docker image intentionally omits Vitest, `verify_patch` must return a clear unavailable/not-run result rather than locating the user's project dependencies.
- `configuredTenant()` is the MCP tenant boundary. Any new MCP tool that reads or writes tenant data must use it and must not accept a tenant override from model-controlled arguments.
- Keep protocol errors and tool-result errors distinct when adding MCP methods; MCP clients use `isError` to feed actionable errors back to the model.
