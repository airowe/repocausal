# Data Processing Addendum template

> This is a product template for owner and legal review. It is not legal advice and is not an executed agreement.

## 1. Parties and roles

This Data Processing Addendum (“DPA”) forms part of the agreement between the customer (“Controller”) and RepoCausal’s operator (“Processor”). The Controller determines the purposes of processing. The Processor processes customer content only to provide, secure and support RepoCausal, or as documented by the Controller.

## 2. Scope and customer content

Customer content may include source code, bug reports, stack traces, telemetry payloads, crash artifacts, proposed patches, test output, incident notes, ownership metadata and audit records.

The Processor does not use customer content to train shared models. Model providers receive only context the Controller authorizes, under the configured data-retention and provider terms.

## 3. Processing instructions

The Processor will:

- process customer content to deliver repository-scale diagnosis, repair verification, incident intake, reporting and related support,
- follow documented Controller instructions,
- notify the Controller if an instruction appears unlawful,
- not sell customer content or use it for unrelated advertising.

## 4. Security measures

The Processor maintains controls including:

- server-side credential handling and secret-path exclusion,
- tenant scoping and signed sessions,
- customer-managed encryption keys where configured,
- encrypted incident documents and private artifact storage,
- isolated patch and test execution,
- vendor webhook signature verification,
- access logging and hash-chained evidence,
- vulnerability and dependency review,
- backup, retention and deletion procedures.

No system is perfectly secure. The Processor does not warrant that a shared-kernel container is a hostile-code boundary.

## 5. Subprocessors

The Controller authorizes subprocessors used for hosting, model inference, device-cloud execution, code hosting and notification delivery. A maintained list must be published with the deployment. The Processor gives advance notice of material changes where required by the agreement.

## 6. Data residency

Tenants can be routed to configured regions through `REPOCAUSAL_REGIONS` and `REPOCAUSAL_TENANT_REGIONS`. The Controller is responsible for confirming that every configured region and subprocessor satisfies its residency requirements. Cross-region repositories, backups and support access must be explicitly reviewed.

## 7. Retention and deletion

Retention is configurable by the operator and tenant policy. Incident records, archives, audit records and quarantined artifacts have separate retention rules. On written request, the Processor exports and deletes active tenant data through the administration controls or an equivalent documented process. Residual backups expire under the backup schedule unless legal retention applies.

## 8. Audit and assistance

The Processor provides security documentation, audit exports and reasonable assistance with impact assessments and regulatory inquiries. On-site audits require a separate scope, confidentiality terms and scheduling.

## 9. Personal-data breach

The Processor notifies the Controller without undue delay after confirming a breach affecting customer content, provides known facts, and cooperates on containment and notification. The Controller owns regulatory and individual notifications unless otherwise agreed.

## 10. Customer responsibilities

The Controller is responsible for:

- lawful basis and notices,
- minimizing and classifying content sent to external providers,
- confirming repository and artifact rights,
- managing its users, team maps and credentials,
- confirming provider and residency choices,
- validating generated diagnoses and patches before deployment.

## 11. Return and termination

On termination, the Processor makes customer content available for export for an agreed period, then deletes it subject to legal retention and backup expiry. Customer-managed encryption keys may make residual ciphertext unrecoverable when the Controller destroys the key.

## 12. Contact and signatures

- Controller name:
- Controller representative:
- Processor representative:
- Effective date:
- Order form or master agreement:
