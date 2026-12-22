# Causehound marketing site

Static, dependency-free marketing site for `causehound.com`.
The scope and claim rules live in [docs/marketing-site.md](../docs/marketing-site.md).

## Pages

- `index.html` — landing page: headline, proof points, RC-02 example, launch profile.
- `how-it-works.html` — the seven-stage deterministic pipeline and trust boundaries.
- `evidence.html` — five-case comparison, the 750,300-token Zod replay and the eight benchmark fixtures.
- `quickstart.html` — the 15-minute offline RC-02 path and which commands execute code.
- `security.html` — supported launch profile, controls, accepted limitations and external gaps.
- `docs.html` — links to architecture, quickstart, benchmarks, audit, provider gateway, MCP and DPA.
- `404.html` — static not-found page.
- `robots.txt` and `sitemap.xml` — crawler metadata for `https://causehound.com`.

## Preview and checks

There is no build step.
Any static host can serve the `marketing/` directory at the `causehound.com` root.

```bash
pnpm marketing:serve      # http://127.0.0.1:4173
pnpm marketing:check      # validates pages, local links and in-page anchors
pnpm marketing:check -- --check-external  # also checks external GitHub links
pnpm test                   # runs tests/unit/marketing-site.test.ts
pnpm test:e2e              # runs tests/e2e/marketing.spec.ts (axe, 320/640px, skip link)
```

Hosting provider for `causehound.com` is still an owner decision.
The site has no analytics, cookies or tracking scripts.
Do not add credentials, tenant data or generated logs to this directory.
