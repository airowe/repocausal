# Causehound demos

Four cohesive demos show the product from the developer, incident-operator, mobile, and platform-administrator perspectives.

Each demo has a **Show** path for the interface and a **Tell** narrative for what the evidence means. The replay demos are deterministic and need no API key. Live execution is labeled separately.

---

## Demo 1: repository-scale causal investigation

![Causal investigation flow](assets/causal-investigation.svg)

### Show

```bash
pnpm dev
```

Open `http://localhost:3000`, select **RC-02**, and use **Guided replay** or walk these tabs:

1. **Causal graph** - follow the stale-cache chain.
2. **Source** - open the verified `src/services/user-service.ts` evidence.
3. **Patch** - inspect the one-line invalidation repair and publication readiness.
4. **Verify** - show the regression failing before and passing after.
5. **Context** - inspect the receipt, token composition and counterfactual explorer.
6. **Compare** - contrast full context, retrieval and decisive-file removal.
7. **Review** - show Huse's local decision, risk score and test impact.
8. **Ownership** - show blame owners, CODEOWNERS and rollback candidates.

### Tell

> A user update succeeds, but the next profile read returns the old email. Causehound packages the complete repository, asks Savant for a causal explanation, and checks every cited path and line range before showing it. The repair is applied in a disposable checkout. The test fails before the patch and passes after it. Huse then reviews the evidence and prepares a publication plan that still requires human approval.

### Success criteria

- Root cause points to `src/services/user-service.ts`.
- Every displayed evidence reference is marked checked.
- The patch applies, and the regression is red before and green after.
- The context receipt shows repository and manifest hashes.
- Huse stops before external publication.

---

## Demo 2: Slack to Huse operations

![Slack to Huse flow](assets/slack-huse.svg)

### Show

Configure a Slack slash command `/rca` to point at:

```text
POST /api/integrations/slack/commands
```

Then use these commands:

```text
/rca Checkout crashes on rotate repo:mobile/checkout service:checkout severity:critical
/rca help
/rca status <incidentId>
/rca note <incidentId> reproduced on iPhone 16
/rca assign <incidentId> owner@example.com
/rca tag <incidentId> team=platform
/rca queue
/rca approve <incidentId>
/rca cancel <incidentId>
/rca retry <incidentId>
```

### Tell

> Slack is an operator surface, not an authorization bypass. Every command is signed and timestamp checked, rate limited, mapped to a tenant, and checked against the Slack approver allowlist before it can approve, cancel, retry, pause or change an incident. A free-text command creates a normalized inbox incident. It does not spend model context by itself.

### Success criteria

- A free-text command appears in the tenant inbox.
- Unauthorized users cannot approve or control the queue.
- Approvals create exactly one publishing job.
- Queue status shows tenant job counts.

---

## Demo 3: mobile crash to symbolicated evidence

![Mobile crash evidence pipeline](assets/mobile-crash.svg)

### Show

Send a mobile crash:

```bash
curl -X POST http://localhost:3000/api/mobile/crashes \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $CAUSEHOUND_WEBHOOK_SECRET" \
  -H 'x-causehound-tenant: acme' \
  -d '{
    "platform": "android",
    "release": "2.0.0",
    "stack_trace": "at a.b.a(Cart.kt:42)",
    "artifacts": [{"filename":"device.log","contentBase64":"ZGV2aWNlIGxvZw=="}]
  }'
```

Register the matching ProGuard mapping:

```bash
curl -X POST http://localhost:3000/api/mobile/debug-artifacts \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $CAUSEHOUND_WEBHOOK_SECRET" \
  -H 'x-causehound-tenant: acme' \
  -d "{\"platform\":\"android\",\"kind\":\"proguard\",\"release\":\"2.0.0\",\"filename\":\"mapping.txt\",\"contentBase64\":\"$(base64 < mapping.txt)\"}"
```

Then open the inbox incident and inspect the symbolication plan.

### Tell

> Crash payloads are normalized and redacted. The raw vendor payload is hashed rather than stored in the inbox. Logs and artifacts go into private quarantine with digests and labels. Matching release artifacts are used to deobfuscate or map frames. If a dSYM, source map or Flutter symbols are missing, Causehound says so rather than inventing a source line.

### Success criteria

- The inbox record is tenant scoped.
- Artifacts are private and non-executable.
- ProGuard or Hermes mappings are applied when available.
- Missing debug artifacts remain explicit.
- The response includes parsed frames and artifact availability.

---

## Demo 4: enterprise deployment and governance

![Enterprise deployment](assets/enterprise-deployment.svg)

### Show

```bash
docker compose -f deploy/docker-compose.postgres.yml up -d
helm upgrade --install causehound deploy/helm/causehound \
  --namespace causehound --create-namespace \
  --set image.repository=causehound --set image.tag=local
```

Open `/admin` and show:

- tenant and role identity,
- metadata store and region,
- customer-key and SSO posture,
- Huse queue control, approvals and activity,
- team map and tenant policy,
- evidence-ledger verification and signed attestation,
- tenant export, audit downloads, archives and restore.

### Tell

> The control plane is tenant aware. Policy can restrict regions, providers, concurrency, webhook budgets, retention and notifications. Sensitive inbox fields can be encrypted with a customer key from an environment variable or mounted file. PostgreSQL stores queryable metadata while protecting incident content. Huse jobs are leased, prioritized with aging, cancellable, retryable and auditable. Every administrative change is written to a hash-chained ledger.

### Success criteria

- Admin routes require an admin session.
- Tenant policy affects region, retention and provider selection.
- Keys and tokens never appear in responses.
- The evidence ledger verifies.
- The Helm chart renders valid YAML in air-gapped mode.

---

## Demo formats

### 90-second judge path

1. Open RC-02 causal graph (10s).
2. Show context receipt (10s).
3. Open decisive evidence (10s).
4. Compare retrieval and counterfactual (15s).
5. Show patch and check-run preview (10s).
6. Show verification red to green (15s).
7. Show Huse review and ownership (10s).
8. Export the report (10s).

### Five-minute technical path

1. Run Demo 1 end to end.
2. Post one Slack command.
3. Upload one crash and one debug artifact.
4. Show admin policy and ledger verification.
5. Show the embedded PostgreSQL test passing.

## Honest boundaries

- Device-cloud, IdP, KMS and full PostgreSQL demos require real credentials or infrastructure.
- SAML metadata is demonstrable offline. A live SAML login needs an identity provider.
- BrowserStack, Revyl and Expo adapters are contract-tested with fakes unless real accounts are configured.
- Docker and live PostgreSQL tests are skipped when their dependencies are unavailable.
