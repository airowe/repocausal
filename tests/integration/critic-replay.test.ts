import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import { PatchCritiqueSchema } from "@/lib/contracts";
import { sha256 } from "@/lib/hash";

describe("cached Savant patch critiques", () => {
  it("are schema-valid, tied to the candidate diff, and recorded as replayable", async () => {
    for (const caseId of ["RC-02", "RC-04"]) {
      const critic = PatchCritiqueSchema.parse(JSON.parse(await fs.readFile(path.join(process.cwd(), "data", "critics", `${caseId}.json`), "utf8")));
      const incident = JSON.parse(await fs.readFile(path.join(process.cwd(), "data", "demo", `${caseId}.json`), "utf8"));
      expect(critic.caseId).toBe(caseId);
      expect(critic.candidateHash).toBe(sha256(incident.patch.diff));
      expect(critic.verdict).toBe("accept");
      expect(critic.provenance).toBe("live");
      expect(critic.usage.inputTokens).toBeGreaterThan(0);
    }
  });
});
