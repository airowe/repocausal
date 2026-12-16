import { describe, expect, it } from "vitest";
import { blastRadius, buildCrossRepoGraph, findDependencyPath } from "@/lib/graph/cross-repo-graph";

const manifest = { repositories: [
  { id: "mobile", service: "mobile-app", tenant: "acme", dependsOn: ["auth"] },
  { id: "checkout", service: "checkout-api", tenant: "acme", dependsOn: ["auth", "payments"] },
  { id: "auth", service: "identity", tenant: "acme", dependsOn: [] },
  { id: "payments", service: "payments", tenant: "acme", dependsOn: ["ledger"] },
  { id: "ledger", service: "ledger", tenant: "acme", dependsOn: [] },
  { id: "other", service: "other", tenant: "other", dependsOn: ["auth"] }
] };

describe("cross-repository graph", () => {
  it("builds tenant-scoped nodes and edges", () => {
    const graph = buildCrossRepoGraph(manifest, "acme");
    expect(graph.nodes).toHaveLength(5);
    expect(graph.edges).toContainEqual({ from: "checkout", to: "payments" });
    expect(graph.edges.some((edge) => edge.from === "other")).toBe(false);
  });

  it("finds dependency paths and reverse blast radius", () => {
    const graph = buildCrossRepoGraph(manifest, "acme");
    expect(findDependencyPath(graph, "mobile", "ledger")).toBeNull();
    expect(findDependencyPath(graph, "checkout", "ledger")).toEqual(["checkout", "payments", "ledger"]);
    expect(blastRadius(graph, "auth")).toEqual(["checkout", "mobile"]);
    expect(blastRadius(graph, "ledger")).toEqual(["checkout", "payments"]);
  });

  it("reports cycles without hanging traversal", () => {
    const graph = buildCrossRepoGraph({ repositories: [
      { id: "a", service: "a", dependsOn: ["b"] },
      { id: "b", service: "b", dependsOn: ["a"] }
    ] });
    expect(graph.cycles.length).toBeGreaterThan(0);
    expect(findDependencyPath(graph, "a", "b")).toEqual(["a", "b"]);
  });
});
