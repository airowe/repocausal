import { describe, expect, it } from "vitest";
import { createDefaultGateway } from "@/lib/execution/adapters";
import { expectExecutionEvidence } from "../contracts/provider-contract";

const enabled = process.env.CAUSEHOUND_DOCKER_CONTRACT === "1";

describe.skipIf(!enabled)("live OCI provider contract", () => {
  it("runs a command in a restricted container and cleans up", async () => {
    const evidence = await createDefaultGateway().execute({
      providerId: "oci",
      repositoryPath: "benchmarks/RC-01-config-precedence/repo",
      testCommand: "node --version",
      parameters: { image: "node:24-bookworm-slim", network: "none" }
    });
    expectExecutionEvidence(evidence, "oci");
    expect(evidence.status).toBe("completed");
    expect(evidence.cleanup).toBe("confirmed");
    expect(evidence.steps.some((step) => step.phase === "before" && step.exitCode === 0)).toBe(true);
  }, 120_000);
});
