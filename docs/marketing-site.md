# Causehound marketing website scope

Status: implemented and deployed at `https://causehound.com/` as a static site in [marketing/](../marketing/README.md). This is a product and communications deliverable, separate from the Causehound runtime.

## Decision

Causehound needs a small, static marketing website for public launch. Keep it a fast follower and do not make it a runtime dependency or a release blocker for the self-hosted application.

The website's job is to answer three questions quickly:

1. What does Causehound do?
2. Why should I trust its answer?
3. How can I try it in under 20 minutes without giving away my repository or buying a Savant call?

## Audience

Primary audience:

- Staff, platform, backend and mobile engineers who debug cross-file failures.
- Small engineering teams and consultancies that need an explainable, exportable investigation record.
- Self-hosted or air-gapped organizations that cannot send repository context to a broad SaaS platform.

Secondary audience:

- Engineering leaders comparing AI debugging, code-review and incident-response tools.
- Developers evaluating the benchmark and architecture before running the quickstart.

## Positioning

Suggested primary headline:

> **Find the real cause in your repository, with evidence you can inspect.**

Supporting line:

> Causehound gives SubQ Savant a deterministic package of your repository, verifies every cited path and line range, and checks eligible repairs in isolated scratch checkouts.

The site must position Causehound as an **auditable investigation and repair-verification layer**. It must not claim to replace Sentry, Datadog, PagerDuty, Rootly, Greptile or GitHub Copilot.

## Approved launch claims

The first website may claim:

- Deterministic repository scanning, filtering, redaction and context packing.
- Exact path and line-range verification against the included source.
- Causal-chain, alternative-hypothesis and context-receipt output.
- Isolated patch applicability and reviewed-snapshot red/green verification.
- Offline replay and Judge Mode without a Savant key.
- Single-replica self-hosted deployment with token authentication.
- Optional PostgreSQL with versioned migrations and verified logical backup/restore.
- Air-gapped execution policy.
- Eight benchmark fixtures exist: five original synthetic cases used for published Savant comparisons, plus three sanitized local-app-derived fixtures with seeded defects and no live Savant scores yet.

## Claims to avoid

Do not claim:

- That Causehound replaces an observability, incident-response or code-review platform.
- That OIDC/SAML is live-verified for first launch.
- That multi-replica high availability is a supported first-launch topology.
- That managed PostgreSQL point-in-time recovery has been exercised.
- That device-cloud providers such as Revyl, Expo/EAS or BrowserStack are launch-verified.
- That RC-06 through RC-08 have measured Savant comparison results.
- That a verified citation proves semantic correctness by itself.
- That the product prevents every hallucinated diagnosis.

## Required pages and sections

### 1. Landing page

- Headline and one-sentence explanation.
- Three proof points: repository-scale context, verified evidence, isolated repair checks.
- RC-02 example: stale profile read after a successful update.
- Primary call to action: **Open the offline investigation** or **Run the 15-minute quickstart**.
- Secondary call to action: **Read the audit and architecture**.
- Explicit statement of the first-launch deployment profile.

### 2. How it works

- Scan and filter the repository.
- Package context with a receipt and hashes.
- Ask Savant for structured causal analysis.
- Verify every citation against included source.
- Propose a minimal patch.
- Verify only in an isolated checkout with reviewed execution rules.
- Export the evidence and provenance.

### 3. Evidence and benchmark page

- Explain that benchmark ground truth lives outside the packed repository.
- Show the five-case comparison and its limitations.
- Link the 750,300-token seeded Zod replay separately.
- State clearly that new local-app benchmarks are fixture-validated only and have no live Savant scores yet.
- Link to [evaluation.md](evaluation.md), [results.md](results.md) and [benchmarks/README.md](../benchmarks/README.md).

### 4. Quickstart page

- Link to [quickstart.md](quickstart.md).
- Show the two commands for the offline demo.
- Explain what the user should see in RC-02.
- State which commands are read-only and which can execute patches.

### 5. Security and deployment page

- Link to [deployment.md](deployment.md), [audit-2026-12-19.md](audit-2026-12-19.md), [container-security.md](container-security.md) and [supply-chain.md](supply-chain.md).
- State the supported launch profile: single replica, token auth, filesystem default, optional PostgreSQL.
- State the accepted first-launch limitations and external verification gaps.
- Never put credentials, tenant data or generated logs in the marketing repository.

### 6. Docs and project links

- Architecture, quickstart, benchmark methodology, audit report, provider gateway, MCP, agent setup and prompts, DPA template and GitHub repository.

## Calls to action

Primary:

- **Run the offline investigation**
- **Read the 15-minute quickstart**

Secondary:

- **Inspect the audit**
- **Review the benchmark methodology**
- **View the source on GitHub**

No email capture or contact form is required for the first version. If added later, it needs a privacy policy and an explicit data-retention decision.

## Hosting and implementation constraints

- Static site, no application server or database required.
- Use the same logo/type direction as the product: `ScanSearch` mark, amber accent, dark technical palette.
- Keep marketing pages outside the authenticated Causehound application bundle.
- Local links must be validated in CI.
- Use a privacy-friendly analytics option only if the owner approves it.
- Primary domain: `causehound.com` (acquired December 22, 2026).
- Effective target: usable on a 320-pixel viewport and with keyboard navigation.

## Owner decisions still open

- Whether to include pricing, a contact form or waitlist.
- Whether to add analytics and which privacy policy to use.
- Whether GitHub links point to the public repository immediately.

## Done criterion

A static site exists with the six sections above, every claim is traceable to a document or executable evidence, all links resolve, axe and 320/640-pixel checks pass, and no unsupported enterprise or model-superiority claim is published.

## Implementation (2026-12-22)

The site is implemented as dependency-free static HTML and CSS in [marketing/](../marketing/README.md): `index.html`, `how-it-works.html`, `evidence.html`, `quickstart.html`, `security.html`, `docs.html` and `404.html`, plus `styles.css`, `favicon.svg`, self-hosted fonts in `fonts/`, `robots.txt` and `sitemap.xml`. The visual system follows the Causehound Forensic redesign on every page: carbon background, lime actions, Space Grotesk / Geist / JetBrains Mono, split heroes with inspectable receipts, and card-based stages. It has no analytics, cookies, JavaScript or build step. CSP keeps `script-src 'none'`. Stitch HTML source dumps are not part of the deployed site.

- `pnpm marketing:serve` serves the site at `http://127.0.0.1:4173`.
- `pnpm marketing:check` validates every page, local link, in-page anchor, heading and `aria-labelledby` target. Add `--check-external` to also check external links.
- `tests/unit/marketing-site.test.ts` runs the link and structure checks inside `pnpm test`.
- `tests/e2e/marketing.spec.ts` runs axe scans, 320/640-pixel overflow checks, structural accessibility and skip-link focus checks inside `pnpm test:e2e`.
- `.github/workflows/ci.yml` runs `pnpm marketing:check` on every push and pull request.

## Deployment (2026-12-22)

The site is deployed at `https://causehound.com/` on Cloudflare Workers Static Assets as Worker `causehound-site`, with `www.causehound.com` attached as a custom domain in the `causehound.com` Cloudflare zone.

- Configuration: [wrangler.marketing.toml](../wrangler.marketing.toml)
- Worker entrypoint: [deploy/cloudflare/causehound-marketing-worker.ts](../deploy/cloudflare/causehound-marketing-worker.ts)
- Deploy command: `wrangler deploy --config wrangler.marketing.toml`
- Redirects: all `http://` requests and all `www.causehound.com` requests return `301` to the equivalent `https://causehound.com` URL, preserving path and query string.
- Asset handling: `[assets]` serves [marketing/](../marketing/README.md) with `html_handling = "none"` so the `.html` URLs used by internal links, canonical tags and [sitemap.xml](../marketing/sitemap.xml) return `200` directly. The Worker maps `/` to `/index.html`.
- Hardening: [marketing/_headers](../marketing/_headers) sets CSP, HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy`. [marketing/.assetsignore](../marketing/.assetsignore) excludes the repository README from deployed assets.
- Tests: [tests/unit/marketing-worker.test.ts](../tests/unit/marketing-worker.test.ts) covers HTTP and `www` redirects, root mapping, canonical HTML passthrough and the `workers.dev` hostname.
- Live verification: every marketing page, stylesheet, favicon, `robots.txt` and `sitemap.xml` returned `200` on `https://causehound.com/`; `/missing-page`, `/README.md`, `/_headers` and `/.assetsignore` returned `404`; HTTP and `www` requests returned `301` to the canonical HTTPS apex URL.
