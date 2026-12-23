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
2. Open **Investigate** and confirm the repository path is inside `CAUSEHOUND_ROOT`.
3. Authorize the remote analysis only after reviewing what will be sent.
4. Inspect evidence and alternatives before the patch.
5. Run the repair in an isolated environment.
6. Export the investigation and review the branch or PR.

See [deployment](deployment.md) for production configuration, [integrations](integrations.md) for webhook sources and [agent setup and prompt recipes](agents.md) for MCP clients.
