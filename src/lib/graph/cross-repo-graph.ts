import { z } from "zod";

export const CrossRepoManifestSchema = z.object({
  repositories: z.array(z.object({
    id: z.string().min(1),
    service: z.string().min(1),
    tenant: z.string().default("default"),
    dependsOn: z.array(z.string()).default([])
  }))
});
export type CrossRepoManifest = z.infer<typeof CrossRepoManifestSchema>;

export interface CrossRepoGraph {
  nodes: Array<{ id: string; service: string; tenant: string }>;
  edges: Array<{ from: string; to: string }>;
  cycles: string[][];
}

export function buildCrossRepoGraph(input: unknown, tenant?: string): CrossRepoGraph {
  const manifest = CrossRepoManifestSchema.parse(input);
  const filtered = tenant ? manifest.repositories.filter((repo) => repo.tenant === tenant) : manifest.repositories;
  const nodes = filtered.map((repo) => ({ id: repo.id, service: repo.service, tenant: repo.tenant }));
  const ids = new Set(nodes.map((node) => node.id));
  const edges = filtered.flatMap((repo) => repo.dependsOn.filter((dependency) => ids.has(dependency)).map((dependency) => ({ from: repo.id, to: dependency })));
  return { nodes, edges, cycles: findCycles(nodes.map((node) => node.id), edges) };
}

export function findDependencyPath(graph: CrossRepoGraph, from: string, to: string, maxDepth = 8): string[] | null {
  if (!graph.nodes.some((node) => node.id === from) || !graph.nodes.some((node) => node.id === to)) return null;
  const queue: string[][] = [[from]];
  const seen = new Set([from]);
  while (queue.length) {
    const current = queue.shift()!;
    const last = current.at(-1)!;
    if (last === to) return current;
    if (current.length >= maxDepth + 1) continue;
    for (const edge of graph.edges.filter((edge) => edge.from === last)) {
      if (seen.has(edge.to)) continue;
      seen.add(edge.to);
      queue.push([...current, edge.to]);
    }
  }
  return null;
}

export function blastRadius(graph: CrossRepoGraph, target: string): string[] {
  const affected = new Set<string>();
  const queue = [target];
  while (queue.length) {
    const current = queue.shift()!;
    for (const edge of graph.edges.filter((edge) => edge.to === current)) {
      if (affected.has(edge.from)) continue;
      affected.add(edge.from);
      queue.push(edge.from);
    }
  }
  return [...affected].sort();
}

function findCycles(ids: string[], edges: Array<{ from: string; to: string }>): string[][] {
  const adjacency = new Map(ids.map((id) => [id, edges.filter((edge) => edge.from === id).map((edge) => edge.to)]));
  const cycles = new Set<string>();
  const visit = (node: string, path: string[], stack: Set<string>): void => {
    if (stack.has(node)) {
      const cycle = [...path.slice(path.indexOf(node)), node];
      const canonical = cycle.slice(0, -1).sort();
      cycles.add(canonical.join(" -> "));
      return;
    }
    stack.add(node);
    for (const next of adjacency.get(node) ?? []) visit(next, [...path, node], new Set(stack));
  };
  for (const id of ids) visit(id, [], new Set());
  return [...cycles].map((cycle) => cycle.split(" -> "));
}
