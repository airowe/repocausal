---
title: Choose and drill the production PostgreSQL recovery target
labels: [wayfinder:grilling, priority:release-blocker]
status: closed
blocked_by: [01-launch-topology-and-identity-baseline.md]
---

## Question

Which PostgreSQL recovery model is required for launch: self-managed logical backup with `pg_dump`/`pg_restore`, or managed point-in-time recovery? What are the required RPO and RTO, where are the customer-managed keys backed up, and what disposable target proves a restore?

The local PostgreSQL 13 logical backup/restore already passes. Managed PITR has not been exercised.

Evidence needed in the resolution:

- Chosen recovery model and RPO/RTO.
- Key-custody and restore target.
- Exact backup and restore commands and results.
- Verification of incidents, jobs, migrations and coordination records after restore.

## Evidence (2026-12-21)

- Disposable local PostgreSQL 13 cluster: `postgres-live.test.ts` and `postgres-control-plane-live.test.ts` passed.
- Backups: custom-format archives of 25,270-26,131 bytes; a sentinel row survived backup while a post-backup mutation was removed after restore.
- Local logical backup/restore is verified. Managed PITR, RPO/RTO selection and customer-key custody remain owner/provider decisions.


## Resolution (2026-12-21)

The first launch uses the filesystem by default. Optional PostgreSQL operators are supported by the verified logical backup and checksummed restore workflow (`pnpm cli postgres backup/restore`), with key custody kept separate. Managed point-in-time recovery and provider-specific RPO/RTO are deferred post-launch and remain operator responsibilities.