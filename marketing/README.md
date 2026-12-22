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
`pnpm marketing:serve` serves the `marketing/` directory locally at the `causehound.com` root.

```bash
pnpm marketing:serve      # http://127.0.0.1:4173
pnpm marketing:check      # validates pages, local links and in-page anchors
pnpm marketing:check -- --check-external  # also checks external GitHub links
pnpm test                   # runs tests/unit/marketing-site.test.ts
pnpm test:e2e              # runs tests/e2e/marketing.spec.ts (axe, 320/640px, skip link)
```

## Deployment

The site is deployed to <https://causehound.com/> on Cloudflare Workers Static Assets as Worker `causehound-site`.
The `causehound.com` and `www.causehound.com` custom domains are attached in the `causehound.com` Cloudflare zone.

- Configuration: [wrangler.marketing.toml](../wrangler.marketing.toml)
- Worker entrypoint: [deploy/cloudflare/causehound-marketing-worker.ts](../deploy/cloudflare/causehound-marketing-worker.ts)
- Deploy command: `wrangler deploy --config wrangler.marketing.toml`
- Redirects: `http://` requests and `www.causehound.com` requests return `301` to the equivalent `https://causehound.com` URL.
- Headers: `_headers` sets CSP, HSTS, frame denial, `nosniff`, referrer policy and a restricted permissions policy.
- `.assetsignore` keeps this README out of the deployed assets.

The site has no analytics, cookies or tracking scripts.
Do not add credentials, tenant data or generated logs to this directory.
