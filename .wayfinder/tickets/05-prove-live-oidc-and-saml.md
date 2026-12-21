---
title: Prove live OIDC and SAML login and logout
labels: [wayfinder:task, priority:high]
status: open
blocked_by: [01-launch-topology-and-identity-baseline.md]
---

## Question

Which staging OIDC and SAML providers complete real login, session creation, team/tenant mapping and logout revocation against RepoCausal?

Local route-level OIDC mocks and SAML cache tests pass, but no external provider has completed a real exchange.

Evidence needed in the resolution:

- Provider names/versions and redirect/logout URLs (no secrets).
- Login and logout result for each provider.
- Role and tenant mapping observed in the session.
- Revocation behavior after logout.
- Exact configuration needed in deployment docs.

## Evidence (2026-12-21)

- OIDC/SAML provider variables are unset: no issuer, client credentials, SAML entity, ACS, IdP SSO URL, entity ID or certificate.
- Local identity suite passes 18 checks across OIDC route/ID-token validation, SAML cache and GitHub App code.
- Docker is unavailable and no local Keycloak/Dex/Hydra provider binary is installed. BLOCKED on provider credentials/configuration.
