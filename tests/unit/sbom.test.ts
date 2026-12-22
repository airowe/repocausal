import { describe, expect, it } from "vitest";
import { buildCycloneDx, sbomDigest } from "@/lib/supply-chain/sbom";

describe("CycloneDX SBOM", () => {
  it("walks resolved pnpm dependencies, deduplicates and sorts them", () => {
    const input = [{ name: "causehound", version: "0.1.0", dependencies: {
      next: { version: "16.5.1", dependencies: { react: { version: "19.3.1" } } },
      zod: { version: "4.6.7" }
    }, devDependencies: {
      vitest: { version: "5.1.2", dependencies: { react: { version: "19.3.1" } } }
    } }];
    const document = buildCycloneDx(input, { name: "causehound", version: "0.1.0" }, "2026-12-15T00:00:00.000Z");
    expect(document.components.map((item) => item.purl)).toEqual([
      "pkg:npm/next@16.5.1",
      "pkg:npm/react@19.3.1",
      "pkg:npm/vitest@5.1.2",
      "pkg:npm/zod@4.6.7"
    ]);
    expect(document.metadata.timestamp).toBe("2026-12-15T00:00:00.000Z");
    expect(sbomDigest(document)).toMatch(/^[a-f0-9]{64}$/);
  });
});
