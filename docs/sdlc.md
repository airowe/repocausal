# Put Causehound in the delivery loop

Causehound is useful after the first investigation of a real bug. The offline RC-02 replay in [quickstart.md](quickstart.md) shows the evidence model. This page is the path from that demo into a regular developer, team or company workflow.

`huse onboard` checks Node, Git, `CAUSEHOUND_ROOT` and whether a model key is present. It can scan one repository locally. It never prints secrets and never calls the model.

```sh
pnpm cli onboard --repo ./my-project --bug "Profile returns the old email after an update" --test-command "pnpm test"
```

The local workspace **Connect** page shows the same four paths without requiring a login.

## Developer

1. Set `CAUSEHOUND_ROOT` to the directory that contains the repository.
2. Run `huse onboard --repo <path>` and confirm the local scan receipt.
3. Investigate with an operator-supplied test command:

```sh
pnpm cli investigate ./my-project \
  --bug "Profile returns the old email after a successful update" \
  --authorize \
  --run-tests \
  --test-command "pnpm test -- path/to/regression" \
  --setup-command "pnpm install --frozen-lockfile" \
  --out incident.json \
  --patch-out fix.patch \
  --cleanup
```

Open `incident.json` in the workspace with **Open JSON**. Publication stays a separate human step. See [cli.md](cli.md).

A coding agent can run the same loop through MCP `investigate`. Build the CLI, start `pnpm mcp`, and require `authorizeRemoteAnalysis: true` for a live call. See [agents.md](agents.md).

## Team

Copy [`examples/github/causehound-investigate.yml`](../examples/github/causehound-investigate.yml) into the application repository:

```sh
pnpm cli onboard --write-workflow .github/workflows/causehound-investigate.yml
```

Store `CAUSEHOUND_MODEL_API_KEY` as a CI secret. The workflow runs only on `workflow_dispatch`. If `authorize` is false, it scans and stops. If `authorize` is true, it runs `investigate` with the operator-supplied test command, uploads `incident.json` and `fix.patch`, and does not open a pull request.

Teams that already have an incident inbox can post GitHub, Sentry, Datadog, PagerDuty or generic payloads to `POST /api/webhooks/incidents`. Intake redacts, deduplicates and stores the incident. It does not call the model. A responder then investigates from the inbox or CLI. See [integrations.md](integrations.md).

## Company

1. Deploy the self-hosted app with the supported single-replica profile in [deployment.md](deployment.md).
2. Sign in as an admin and complete the `/admin` first-run checklist: access, intake credentials, storage, retention and the Huse worker.
3. Install the GitHub App from `/connect` when publication should create a draft pull request. Tokens are minted only when publishing.
4. Keep live analysis behind `--authorize` or the workspace authorization checkbox. Keep publication behind the existing human approval gate.

## Boundaries

- Model output never becomes a filesystem path, shell command or test command.
- Isolated verification runs in a disposable checkout, not in the application working tree.
- The sample workflow pins Causehound to `airowe/repocausal` `main`. Pin a commit SHA before treating the workflow as a production control.
- Live GitHub App installation still needs a real App ID and private key. The onboarding path does not invent those credentials.
