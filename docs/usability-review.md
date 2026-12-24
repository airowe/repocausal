# Usability and accessibility review

Reviewed December 20, 2026 against the current tree and updated December 23, 2026.

## What is verified locally

- Axe scans cover the investigation workspace, benchmarks, dependency explorer, login, authenticated inbox, admin console, patch/context/comparison/review tabs, the new-analysis dialog and Judge Mode.
- Serious and critical WCAG A/AA findings are treated as test failures.
- Keyboard tests cover skip navigation, causal-node activation, mobile navigation and disclosure dismissal.
- The skip link moves focus to the page's actual `<main>` landmark, not the outer layout wrapper.
- Mobile navigation closes on Escape or an outside pointer action, and Escape returns focus to its toggle.
- The new-analysis dialog traps keyboard focus while open and restores focus to the actual opener when closed.
- Viewport tests at 320 and 640 CSS pixels cover the equivalent reflow widths of 400% and 200% browser zoom, plus keyboard-accessible mobile navigation.
- Structural browser checks cover accessible names on visible controls, native form-label associations, duplicate IDs and positive `tabindex` across public, authenticated and workspace pages.
- Structural checks navigate to each tested page and require exactly one `<main>` landmark.
- Scrollable benchmark and diff regions have accessible names and keyboard focus.
- Graph node labels use semantic buttons rather than a synthetic button role.

## Fixes from this review

- Added mobile primary navigation below the desktop breakpoint.
- Hid nonessential topbar and incident action labels at very narrow widths while preserving accessible names.
- Allowed incident actions to wrap at 320 pixels instead of forcing horizontal overflow.
- Moved `#main-content` onto each page's real `<main>` element and removed the nested `<main>` in the dependency explorer.
- Fixed the structural accessibility test so it visits each route instead of evaluating the initial blank page.
- Added a login link to the key-free investigation demo.
- Added a first-run admin checklist covering intake, storage, encryption, SSO, retention, metrics, providers, replica posture and the separate Huse worker process.
- Added a 15-minute quickstart for the offline RC-02 workflow.

## Onboarding findings

The fastest useful result is the offline replay. A new technical user can open a case, inspect verified source, compare context policies, review a repair and export provenance without credentials.

The production path still has more friction than the replay path:

1. The operator must choose identity mode, webhook credentials, storage mode, retention and optional SSO.
2. A real investigation also needs an authorized repository root and a Savant key.
3. The admin checklist now exposes missing posture and, for recommended items, the exact environment variable, example value or command, and a documentation link. It still cannot confirm that a Huse worker process is running.
4. The interface is dense for experts and steep for first-time users. The quickstart and Judge Mode are the best mitigations.

Recommended onboarding test: give a developer only the README and a clean checkout, ask them to reach a verified RC-02 result in 20 minutes, then ask an operator to configure one webhook and one admin session without verbal help.

## Manual review still required

- Screen-reader walkthrough with VoiceOver or NVDA.
- A real browser-zoom session at 200% and 400%, beyond the equivalent-width Playwright checks.
- Contrast review for state colors and disabled controls beyond axe's automated checks.
- Keyboard-only review of every dialog and long workspace tab.
- Onboarding observation with a new developer and a new operator.
- Mobile device testing beyond Chromium viewport emulation.

## External environment status

- Live PostgreSQL: verified with a disposable local PostgreSQL 13 cluster. The live adapter test passed, and a custom-format backup restored a sentinel table successfully.
- Helm: v4.3.3 linted and rendered the chart, and the single-replica chart was installed in a disposable kind cluster with a bound PVC, zero restarts and healthy HTTP endpoints (December 21).
- Docker: verified locally on December 21. The production image built with pinned pnpm 10.28.2, ran as UID/GID 1000 with a read-only root filesystem, and returned `200` for health, readiness, workspace and viewer login. The live OCI contract also passed.
- OIDC/SAML identity providers: no credentials or provider configuration available.
- Device-cloud CLIs: Revyl and Expo/EAS are present, but no authorized device run was performed because that can require external accounts or incur cost.
- Managed PostgreSQL point-in-time recovery: guidance is documented, but no managed database credentials were available for a restore exercise.
