import { savantSettings } from "@/lib/runtime/settings";

const REDACTION = "[REDACTED]";

interface RedactionRule {
  name: string;
  pattern: RegExp;
}

const RULES: RedactionRule[] = [
  {
    name: "private-key",
    pattern: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----|$)/g
  },
  {
    name: "bearer-token",
    pattern: /\b(?:Bearer|Basic)[ \t]+[A-Za-z0-9._~+/=-]+/gi
  },
  {
    name: "common-api-key",
    pattern: /\b(?:sk|rk|pk|subq|ghp|github_pat|xox[baprs])[-_][A-Za-z0-9_-]{16,}\b/g
  },
  {
    name: "aws-access-key",
    pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g
  },
  {
    name: "assigned-secret",
    pattern: /\b([\w-]*(?:api[_-]?key|secret|token|password|passwd|private[_-]?key|credentials?|access[_-]?key)["']?[ \t]*[:=][ \t]*)(?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|`[^`\r\n]*`|[^\s"',;]+)/gi
  },
  {
    name: "url-credential",
    pattern: /([a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)([^\s@/]+)(@)/gi
  }
];

export function redactSecrets(input: string): { content: string; redactions: number } {
  let content = input;
  let redactions = 0;
  const providerKey = savantSettings().apiKey;
  if (providerKey && content.includes(providerKey)) {
    const parts = content.split(providerKey);
    redactions += parts.length - 1;
    content = parts.join(REDACTION);
  }
  for (const rule of RULES) {
    content = content.replace(rule.pattern, (...args) => {
      redactions += 1;
      const groups = args.slice(0, -2);
      if (rule.name === "assigned-secret") return `${groups[1]}${REDACTION}`;
      if (rule.name === "url-credential") return `${groups[1]}${REDACTION}${groups[3]}`;
      return REDACTION + "\n".repeat(groups[0].split("\n").length - 1);
    });
  }
  return { content, redactions };
}

export function looksLikeSecretPath(path: string): boolean {
  const normalized = path.toLowerCase();
  const base = normalized.split("/").at(-1) ?? normalized;
  if (/(?:^|\/)(?:\.ssh|\.aws|\.gnupg|\.kube|\.docker|\.azure|\.config\/gcloud|secrets?|credentials?)(?:\/|$)/.test(normalized)) return true;
  if (base === ".env.example") return false;
  return (
    /(?:^|\.)env(?:\.|$)/.test(base) && !/\.(?:ts|js|py|go|rs)$/.test(base) ||
    /^(?:\.git-credentials|\.envrc|\.yarnrc(?:\.yml)?|\.htpasswd|\.pgpass|kubeconfig|auth\.json|service[-_]?account.*\.json)$/.test(base) ||
    base.startsWith(".env.") ||
    /(?:^|\/)(?:secrets?|credentials?)(?:\.|\/|$)/.test(normalized) ||
    /\.(?:pem|p12|pfx|key|jks|keystore)$/.test(normalized) ||
    /(?:id_rsa|id_ed25519|netrc|npmrc|pypirc)$/.test(normalized)
  );
}
