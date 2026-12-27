export interface SetupCheckAction {
  env?: string;
  example?: string;
  command?: string;
  docLabel?: string;
  docHref?: string;
}

export interface SetupCheck {
  label: string;
  detail: string;
  status: "ready" | "recommended" | "blocked";
  action?: SetupCheckAction;
}

export interface SetupPosture {
  postgres: boolean;
  cmk: boolean;
  oidc: boolean;
  saml: boolean;
  webhook: boolean;
  retentionDays: number;
  metricsToken: boolean;
  readyProviders: number;
  totalProviders: number;
  huseWorker: boolean;
}

const DOCS = "https://github.com/airowe/repocausal/blob/main/docs";

export function buildSetupChecks(posture: SetupPosture): SetupCheck[] {
  return [
    {
      label: "Access control",
      detail: "An admin session, role check and signed session secret are active.",
      status: "ready"
    },
    {
      label: "Intake credentials",
      detail: posture.webhook ? "Webhook credentials are configured." : "Configure a tenant-bound or deployment webhook credential before sending incidents.",
      status: posture.webhook ? "ready" : "recommended",
      action: posture.webhook ? undefined : {
        env: "CAUSEHOUND_TENANT_WEBHOOK_SECRETS",
        example: '{"acme":"<secret>"}',
        command: "export CAUSEHOUND_TENANT_WEBHOOK_SECRETS='{\"acme\":\"<secret>\"}'",
        docLabel: "Webhook authentication",
        docHref: `${DOCS}/integrations.md`
      }
    },
    {
      label: "Durable metadata",
      detail: posture.postgres ? "PostgreSQL backs incidents and shared coordination." : "Filesystem mode is suitable for one replica only.",
      status: posture.postgres ? "ready" : "recommended",
      action: posture.postgres ? undefined : {
        env: "CAUSEHOUND_POSTGRES_URL",
        example: "postgres://user:pass@host:5432/causehound",
        docLabel: "PostgreSQL deployment",
        docHref: `${DOCS}/deployment.md`
      }
    },
    {
      label: "Customer encryption",
      detail: posture.cmk ? "A customer-managed key is loaded." : "Add a customer-managed key if incident content must be encrypted at rest.",
      status: posture.cmk ? "ready" : "recommended",
      action: posture.cmk ? undefined : {
        env: "CAUSEHOUND_CMK_FILE",
        example: "/run/secrets/causehound-cmk",
        command: "export CAUSEHOUND_CMK_FILE=/run/secrets/causehound-cmk",
        docLabel: "Customer-managed key",
        docHref: `${DOCS}/deployment.md`
      }
    },
    {
      label: "Single sign-on",
      detail: posture.oidc || posture.saml ? "OIDC or SAML configuration is present." : "Token login works. Configure SSO for managed identities.",
      status: posture.oidc || posture.saml ? "ready" : "recommended",
      action: posture.oidc || posture.saml ? undefined : {
        env: "CAUSEHOUND_OIDC_ISSUER",
        example: "https://id.example",
        docLabel: "OIDC/SAML deployment",
        docHref: `${DOCS}/deployment.md`
      }
    },
    {
      label: "Retention",
      detail: posture.retentionDays >= 1 ? `${posture.retentionDays}-day inbox retention is configured.` : "Set tenant or environment retention before collecting production incidents.",
      status: posture.retentionDays >= 1 ? "ready" : "recommended",
      action: posture.retentionDays >= 1 ? undefined : {
        env: "CAUSEHOUND_INBOX_RETENTION_DAYS",
        example: "30",
        docLabel: "Retention settings",
        docHref: `${DOCS}/deployment.md`
      }
    },
    {
      label: "Metrics",
      detail: posture.metricsToken ? "The Prometheus bearer token is configured." : "Add a metrics token to scrape queue, incident and provider gauges.",
      status: posture.metricsToken ? "ready" : "recommended",
      action: posture.metricsToken ? undefined : {
        env: "CAUSEHOUND_METRICS_TOKEN",
        command: "export CAUSEHOUND_METRICS_TOKEN=\"$(openssl rand -hex 24)\"",
        docLabel: "Metrics scraping",
        docHref: `${DOCS}/deployment.md`
      }
    },
    {
      label: "Execution provider",
      detail: posture.readyProviders > 0 ? `${posture.readyProviders} of ${posture.totalProviders} provider(s) report available.` : "No execution provider is available in this environment.",
      status: posture.readyProviders > 0 ? "ready" : "recommended",
      action: posture.readyProviders > 0 ? undefined : {
        command: "huse env providers",
        docLabel: "Provider gateway",
        docHref: `${DOCS}/provider-gateway.md`
      }
    },
    {
      label: "Huse worker",
      detail: posture.huseWorker
        ? "The application worker claims queued Huse jobs. Disable it with CAUSEHOUND_HUSE_WORKER=0 and run a separate worker if needed."
        : "Queued investigations stay idle until a worker claims them. Enable the application worker or run huse worker.",
      status: posture.huseWorker ? "ready" : "recommended",
      action: posture.huseWorker ? undefined : {
        env: "CAUSEHOUND_HUSE_WORKER",
        example: "1",
        command: "huse worker --analysis <incident.json>",
        docLabel: "Huse worker",
        docHref: `${DOCS}/deployment.md`
      }
    },
    {
      label: "Replica posture",
      detail: posture.postgres ? "Keep one replica until the remaining file-backed stores are shared or excluded." : "Use one replica. File-backed replay, session and inbox state cannot coordinate across pods.",
      status: "recommended",
      action: {
        env: "replicaCount",
        example: "1",
        docLabel: "High availability",
        docHref: `${DOCS}/deployment.md`
      }
    }
  ];
}
