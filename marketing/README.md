# Causehound marketing site

Static, dependency-free marketing site for `causehound.com`.
The scope and claim rules live in [docs/marketing-site.md](../docs/marketing-site.md).

## Pages

- `index.html` — landing page: split hero with RC-02 receipt, proof points, investigation stages, launch profile.
- `how-it-works.html` — split hero with pipeline receipt, the seven-stage deterministic pipeline and trust boundaries.
- `evidence.html` — split hero with recorded-run receipt, RC-02 investigation workbench, five-case comparison, the 750,300-token Zod replay and the eight benchmark fixtures.
- `fonts/` — self-hosted Space Grotesk, Geist and JetBrains Mono files used by the Forensic layout.
- `quickstart.html` — split hero with offline-command receipt, the 15-minute RC-02 path and which commands execute code.
- `security.html` — split hero with launch-profile receipt, controls, accepted limitations and external gaps.
- `docs.html` — split hero with start-here document receipt and links to architecture, quickstart, benchmarks, audit, provider gateway, MCP and DPA.
- `404.html` — static not-found page with the included-page receipt.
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

The site has no analytics, cookies, JavaScript or tracking scripts. Fonts are served from `marketing/fonts/`.
Do not add credentials, tenant data or generated logs to this directory.
