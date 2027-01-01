# Quickstart: first useful result in 15 minutes

This path uses the offline RC-02 replay, so it needs no Savant key and makes no external request. Use Node 22.13 or newer, pnpm and Git.

## 0-2 minutes: start

```sh
pnpm install --frozen-lockfile
pnpm dev --hostname 127.0.0.1
```

Open `http://127.0.0.1:3000/?case=RC-02&tab=graph`.

You should see the RC-02 causal graph with a root-cause spine and contributing paths.

## 2-5 minutes: reproduce the story

1. Select the root-cause node.
2. Follow it into **Source**.
3. Confirm that the cited file and line range exist in the repository sidebar.

A verified citation proves the location exists. Read the surrounding code before accepting the causal explanation.

## 5-8 minutes: inspect the context

Open **Context** and review the manifest, token estimate, redactions and provenance hashes. Open **Compare** to see the full-context, retrieval and counterfactual replays. The counterfactual is a negative control.

## 8-11 minutes: review the repair

Open **Patch** and **Verify**. Read the diff, rationale, publication readiness and check-run preview. Treat the independent critic as a second opinion, not ground truth.

## 11-15 minutes: verify red to green

```sh
pnpm cli env redgreen benchmarks/RC-02-cache-invalidation/repo \
  --patch benchmarks/RC-02-cache-invalidation/fix.patch \
  --test-command 'vitest run --config "$CAUSEHOUND_PROJECT_ROOT/vitest.benchmark.config.ts" --root .' \
  --cleanup

pnpm cli review data/demo/RC-02.json
```

The first command should report a failing baseline and a passing repaired checkout. The second should return `ACCEPT` with its risk score, confidence and test-impact map.

## 15-18 minutes: hand off

Export Markdown or JSON from the workspace. Keep the context receipt and verification record with the patch. If a CodeHost is configured, start with a dry run and require human review before publication.

## Next step with a real bug

1. Send or import the incident through the authenticated inbox.
2. Sign in as a responder or admin, open **New analysis**, confirm the repository path is inside `CAUSEHOUND_ROOT`, and optionally enable the repair loop with a trusted test command. Agents can call the same loop through MCP `investigate`. Or run the CLI directly:

```sh
pnpm build:cli
node dist/cli.js analyze ./my-project \
  --bug "Profile returns the old email after a successful update" \
  --authorize --out incident.json
node dist/cli.js review incident.json
node dist/cli.js patch export incident.json --out fix.patch
node dist/cli.js env redgreen ./my-project \
  --patch fix.patch \
  --setup-command 'pnpm install --frozen-lockfile' \
  --test-command 'pnpm test' \
  --cleanup
```

Use `--offline` in place of `--authorize` to replay a matching cache entry. `env redgreen` runs the trusted test command you provide in a private checkout and is not a sandbox. The checkout copies the source repository's own `node_modules` when present, including package `dist` files those tests need, and does not link Causehound's `node_modules`. If dependencies are still missing, `--setup-command` installs them once before the baseline. If setup fails, no test evidence is recorded. Put the runner on `PATH` or use an absolute command.

The same loop can run as one command:

```sh
node dist/cli.js investigate ./my-project \
  --bug "Profile returns the old email after a successful update" \
  --authorize \
  --out incident.json \
  --patch-out fix.patch \
  --run-tests \
  --setup-command 'pnpm install --frozen-lockfile' \
  --test-command 'pnpm test -- path/to/regression' \
  --full-test-command 'pnpm test' \
  --cleanup
```

`--run-tests` requires `--test-command`. `--test-command`, `--setup-command` and `--full-test-command` require `--run-tests`. Causehound first understands the bug, then expects a failing-test patch and a source repair. With `--run-tests`, it applies the tests in a disposable checkout, requires the trusted command to fail, applies the source fix, and requires that command to pass. `--full-test-command` then runs the broader suite in the same environment. The publication preview and draft pull request carry that red-to-green evidence. Publication still needs human approval. The analysis step remains an explicit operator decision in the workspace, CLI, or MCP `investigate` call. Inspect evidence and alternatives before trusting the patch.

3. Open a saved `incident.json` in the workspace with **Open JSON**. The browser reads the file locally and does not upload it. Cached analyses can also be discovered by agents with the read-only MCP `list_analyses` and `get_analysis` tools.
4. **Start Huse** on `/admin` or the inbox queues the job. The application worker claims it when an analysis path, `CAUSEHOUND_HUSE_ANALYSIS_DIR`, or a matching cached analysis is available. Set `CAUSEHOUND_HUSE_WORKER=0` and run `huse worker --analysis incident.json` only when you want a separate process.
5. Export the investigation and review the branch or PR.

After that first real investigation, use [sdlc.md](sdlc.md) to keep the same loop in a developer machine, a coding agent, CI or a company inbox.

See [CLI reference](cli.md), [deployment](deployment.md), [integrations](integrations.md) and [agent setup and prompt recipes](agents.md).
