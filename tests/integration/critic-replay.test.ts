import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import { PatchCritiqueSchema } from "@/lib/contracts";
import { sha256 } from "@/lib/hash";

describe("cached Savant patch critiques", () => {
  it("are schema-valid, tied to the candidate diff, and recorded as replayable", async () => {
    for (const caseId of ["RC-01", "RC-02", "RC-03", "RC-04", "RC-05", "ZOD-01"]) {
      const critic = PatchCritiqueSchema.parse(JSON.parse(await fs.readFile(path.join(process.cwd(), "data", "critics", `${caseId}.json`), "utf8")));
      const source = JSON.parse(await fs.readFile(path.join(process.cwd(), caseId === "ZOD-01" ? "data/scale/full-context.json" : `data/demo/${caseId}.json`), "utf8"));
      const incident = caseId === "ZOD-01" ? source.analysis : source;
      expect(critic.caseId).toBe(caseId);
      expect(critic.candidateHash).toBe(sha256(incident.patch.diff));
      expect(critic.verdict).toBe("accept");
      expect(critic.provenance).toBe("live");
      expect(critic.usage.inputTokens).toBeGreaterThan(0);
    }
  });
});
