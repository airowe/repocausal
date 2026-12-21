---
title: Choose and drill the production PostgreSQL recovery target
labels: [wayfinder:grilling, priority:release-blocker]
status: open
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
