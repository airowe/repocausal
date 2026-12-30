export type ProviderCapability =
  | "checkout"
  | "apply-patch"
  | "run-command"
  | "browser-e2e"
  | "mobile-build"
  | "ios-simulator"
  | "android-emulator"
  | "physical-device"
  | "network-isolation"
  | "interactive-debug"
  | "ci";

export type IsolationLevel = "process" | "container" | "vm" | "managed-sandbox";
export type ProviderKind = "local" | "container" | "ci" | "mobile-build" | "device-cloud" | "unsupported";

export interface ProviderDescriptor {
  id: string;
  label: string;
  kind: ProviderKind;
  capabilities: ProviderCapability[];
  isolation: IsolationLevel;
  available: boolean;
  unavailableReason: string | null;
}

export interface ExecutionRequest {
  providerId?: string;
  requiredCapabilities?: ProviderCapability[];
  repositoryPath: string;
  patch?: string;
  testCommand?: string;
  timeoutMs?: number;
  allowExternal?: boolean;
  allowedProviderIds?: string[];
  parameters?: Record<string, string | boolean | string[] | Record<string, string>>;
}

export interface EvidenceStep {
  phase: "provider" | "before" | "after" | "full-suite" | "trigger" | "wait" | "artifact";
  command: string[];
  exitCode: number;
  durationMs: number;
  stdout: string;
  stderr: string;
}

export interface ExecutionEvidence {
  environmentId: string;
  provider: Pick<ProviderDescriptor, "id" | "label" | "kind" | "isolation">;
  status: "verified" | "completed" | "failed" | "capability-unavailable" | "infrastructure-error";
  steps: EvidenceStep[];
  artifacts: Array<{ name: string; path: string | null; url: string | null; digest: string | null }>;
  startedAt: string;
  completedAt: string;
  cleanup: "confirmed" | "not-required" | "failed";
  metadata: Record<string, string>;
}

export interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface CommandOptions {
  cwd: string;
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
  maxBuffer?: number;
}

export interface CommandRunner {
  run(executable: string, args: string[], options: CommandOptions): Promise<CommandResult>;
}

export interface ProviderAdapter {
  descriptor: Omit<ProviderDescriptor, "available" | "unavailableReason">;
  availability(runner: CommandRunner): Promise<{ available: boolean; reason?: string }>;
  execute(request: ExecutionRequest, runner: CommandRunner): Promise<ExecutionEvidence>;
}
