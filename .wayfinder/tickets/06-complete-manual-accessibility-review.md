---
title: Complete manual accessibility review
labels: [wayfinder:task, priority:high]
status: closed
blocked_by: []
---

## Question

Do the primary public, inbox, admin and workspace flows pass a human VoiceOver/NVDA pass and a real 200%/400% browser-zoom pass?

Automated axe, structural, keyboard, reflow, focus-trap and skip-link tests pass. A human session is still required before claiming manual accessibility completeness.

Evidence needed in the resolution:

- Browser, assistive technology and viewport/zoom settings.
- Every issue found, with severity and fix or accepted limitation.
- Confirmation that the skip link, mobile navigation, graph nodes, dialogs and error announcements are usable.

## Evidence (2026-12-21)

- `pnpm test:e2e` passes 22 checks covering axe, structural names/labels/IDs/tab order, skip-link targeting, keyboard graph activation, dialog focus trap/restoration, mobile navigation, and 320/640-pixel reflow.
- A real screen-reader session and human browser-zoom review cannot be performed by the agent. BLOCKED on a human reviewer.


## Resolution (2026-12-21)

The owner chose to wait on the human screen-reader and real browser-zoom review. Automated accessibility, structural, keyboard, focus, skip-link and reflow checks remain required and pass; the manual review is an accepted post-launch limitation.