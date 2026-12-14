import { describe, expect, it } from "vitest";
import { looksLikeSecretPath, redactSecrets } from "@/lib/ingestion/redact";

describe("secret handling", () => {
  it("redacts common credentials without removing surrounding code", () => {
    const input = [
      'const key = "sk-abcdefghijklmnopqrstuvwxyz123456";',
      "Authorization: Bearer abcdefghijklmnopqrstuvwxyz",
      "DATABASE_PASSWORD=supersecretvalue",
      "postgres://user:hunter2@db.internal/app"
    ].join("\n");
    const result = redactSecrets(input);
    expect(result.redactions).toBeGreaterThanOrEqual(4);
    expect(result.content).not.toContain("sk-abcdefghijklmnopqrstuvwxyz123456");
    expect(result.content).not.toContain("supersecretvalue");
    expect(result.content).not.toContain("hunter2");
    expect(result.content).toContain("[REDACTED]");
  });

  it("excludes secret-bearing paths but permits an env example", () => {
    expect(looksLikeSecretPath(".env")).toBe(true);
    expect(looksLikeSecretPath("config/.env.production")).toBe(true);
    expect(looksLikeSecretPath("certs/server.pem")).toBe(true);
    expect(looksLikeSecretPath(".env.example")).toBe(false);
    expect(looksLikeSecretPath("src/config.ts")).toBe(false);
  });
});

it("preserves evidence line numbers across multiline keys and handles quoted credentials", () => {
  const source = [
    "-----BEGIN ENCRYPTED PRIVATE KEY-----",
    "private-material",
    "-----END ENCRYPTED PRIVATE KEY-----",
    `{"password":"contains spaces", "apiKey": "short"}`,
    "Authorization: Basic Zm9vOmJhcg==",
    "const visible = true;"
  ].join("\n");
  const { content } = redactSecrets(source);
  expect(content).not.toMatch(/private-material|contains spaces|short|Zm9v/);
  expect(content.split("\n")[5]).toBe("const visible = true;");
  for (const filename of [".aws/config", ".ssh/config", "secrets/.env.example", "prod.env", ".git-credentials"]) {
    expect(looksLikeSecretPath(filename)).toBe(true);
  }
});
