export interface ContainerFinding {
  rule: string;
  severity: "error" | "warn" | "info";
  message: string;
}

export interface ContainerAssessment {
  passed: boolean;
  findings: ContainerFinding[];
}

export function assessDockerfile(content: string): ContainerAssessment {
  const lines = content.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
  const findings: ContainerFinding[] = [];
  const users = lines.filter((line) => /^USER\s+/i.test(line));
  const finalUser = users.at(-1)?.replace(/^USER\s+/i, "").trim() ?? "";
  if (!finalUser || /^(root|0)(?::|$)/.test(finalUser)) findings.push({ rule: "non-root", severity: "error", message: "The final USER must be non-root." });
  if (lines.some((line) => /--privileged\b/.test(line))) findings.push({ rule: "privileged", severity: "error", message: "Privileged container execution is not allowed." });
  if (lines.some((line) => /chmod\s+777/.test(line))) findings.push({ rule: "world-writable", severity: "error", message: "World-writable paths are not allowed." });
  if (lines.some((line) => /(?:curl|wget)[^|]*\|\s*(?:ba)?sh\b/.test(line))) findings.push({ rule: "remote-shell", severity: "error", message: "Piping a remote script into a shell is not allowed." });
  const secretArg = lines.find((line) => /^(?:ARG|ENV)\s+(?:\w+\s*=?\s*)?[^\s=]*(?:SECRET|TOKEN|PASSWORD|API_KEY|PRIVATE_KEY)/i.test(line) && !/=$|=\s*$/.test(line));
  if (secretArg) findings.push({ rule: "secret-build-arg", severity: "error", message: "Secrets must not be baked into ARG or ENV values." });
  if (!lines.some((line) => /pnpm install --frozen-lockfile/.test(line))) findings.push({ rule: "frozen-install", severity: "warn", message: "Use a frozen lockfile install." });
  const from = lines.filter((line) => /^FROM\s+/i.test(line)).at(-1) ?? "";
  if (/:latest\s*$/.test(from) || /\s$/.test(from)) findings.push({ rule: "mutable-base", severity: "warn", message: "Pin the base image tag or digest." });
  if (!lines.some((line) => /^HEALTHCHECK\s+/i.test(line))) findings.push({ rule: "healthcheck", severity: "warn", message: "Add a container HEALTHCHECK where the runtime does not provide one." });
  return { passed: !findings.some((finding) => finding.severity === "error"), findings };
}

export interface ScannerCommand { executable: string; args: string[] }
export interface ScannerPlan { commands: ScannerCommand[]; missing: string[] }

export function planContainerSecurity(input: { trivy: boolean; cosign: boolean; image?: string | null; scan: boolean; verifyImage: boolean }): ScannerPlan {
  const commands: ScannerCommand[] = [];
  const missing: string[] = [];
  if (input.scan) {
    if (input.trivy) commands.push({ executable: "trivy", args: input.image ? ["image", "--exit-code", "1", "--severity", "HIGH,CRITICAL", input.image] : ["fs", "--exit-code", "1", "--severity", "HIGH,CRITICAL", "."] });
    else missing.push("trivy");
  }
  if (input.verifyImage) {
    if (!input.image) missing.push("image");
    if (!input.cosign) missing.push("cosign");
    if (input.image && input.cosign) commands.push({ executable: "cosign", args: ["verify", input.image] });
  }
  return { commands, missing };
}
