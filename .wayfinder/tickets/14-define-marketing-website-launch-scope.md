---
title: Define the marketing website launch scope
labels: [wayfinder:grilling, priority:high]
status: closed
blocked_by: []
---

## Question

What is the smallest public marketing website needed to support Causehound's first launch, and which audience, claims, proof, calls to action, hosting and maintenance responsibilities belong in it?

This ticket decides scope first. It must not claim OIDC/SAML, multi-replica HA, managed PITR, live device-cloud support or full incident-platform coverage. The site should align with the selected single-replica self-hosted, token-auth, optional-PostgreSQL launch profile.

Evidence needed in the resolution:

- Primary audience and one-sentence value proposition.
- Approved product and security claims, with links to the audit/quickstart/deployment docs.
- Required pages or sections and primary call to action.
- Hosting, analytics/privacy and ownership decision.
- Whether the website blocks launch go/no-go or is a post-launch fast follower.


## Resolution (2026-12-21)

Scope is defined in [docs/marketing-site.md](../../docs/marketing-site.md). The first site is a small static, unauthenticated marketing site positioned as an auditable repository-scale investigation and repair-verification layer. It must not claim unsupported SSO, HA, managed PITR, live device-cloud, or model-superiority features. It is a high-priority fast follower rather than a runtime dependency. The owner acquired `causehound.com` on December 22, 2026. Remaining owner inputs are hosting, pricing or contact policy, analytics/privacy choice and whether the GitHub repository is public immediately.

## Implementation (2026-12-22)

The static site exists in [marketing/](../../marketing/README.md) with all six required pages, plus `404.html`, `robots.txt`, `sitemap.xml`, `styles.css` and `favicon.svg`. Local links and anchors are validated by `pnpm marketing:check` and by `tests/unit/marketing-site.test.ts`. Automated axe, structural accessibility, skip-link and 320/640-pixel overflow checks run in `tests/e2e/marketing.spec.ts`. The 18 unique external targets resolved when checked on December 22. No analytics, cookies or tracking were added. Publishing to `causehound.com` still needs the owner's hosting choice.
