# Engineering log

December 13, 17:14 Pacific · about 54h45m remaining. Existing workspace had five curated cases, a smoke record and a real RC-02 response. Verified official deadline and promotion cutoff. Hardened ingestion and switched verification to reviewed before/after tree digests. All five known repairs reproduced red to green.

Started the remaining comparison calls and two seeded Zod requests. Initial ceiling 38 including the original two. Next, integrate replays and independently verify proposed patches. Docker unavailable, so other code receives applicability checks only.

## December 13, 17:27 Pacific · 54h32m remaining

- Completed the dashboard, CLI, guarded local route, portable cache, source inspection, counterfactual switch, reviewed-snapshot verification, exports and Judge Mode. The production server runs on loopback port 3100.
- Five synthetic cases now have 15 real Savant analyses. Expected source ranges matched on 5/5 full, 3/5 retrieval and 0/5 ablated inputs. Verified repairs passed on 5/5, 5/5 and 1/5. Retrieval had higher citation precision. See results.md for paired metrics.
- Zod v4 seeded experiment used 750,300 provider input tokens and 245 files. Savant located the seeded line. Its diff restored the exact pinned upstream tree. Checked the public API before and after for eight, nine and default-length inputs. Two retrieval attempts failed schema validation. No scale accuracy comparison is claimed.
- The trace variant failed. The experiment stopped before falsification and critic requests. Separate earlier runners overlapped, so the ledger includes repeated attempts. The initial budget reserves space conservatively for in-flight and interrupted work. No more live work is scheduled by this run.
- Production build, typecheck, lint, compiled CLI replay, 19 Vitest checks, five Playwright checks, and a 69.56-second silent recording passed. Container build remains untested without Docker. No publishing, credentials changes or submission.
- Next highest-value action is owner review of the recording, eligibility, public repository and X copy. The deadline is December 15 at 23:59 Pacific. The free offer ends earlier.

Final accounting at 17:28 Pacific · 30 ledger entries including failures, repeats, smoke and scale. The local request guard reserves 33 of 38 slots to allow for earlier concurrent work. Exact provider billing cannot be reconstructed from timeouts. No benchmark processes remain. The published replay set is pinned independently of later private cache writes.
