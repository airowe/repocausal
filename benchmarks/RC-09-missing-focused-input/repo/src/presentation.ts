import type { SnapshotNode } from "./device";

export function presentSnapshot(nodes: SnapshotNode[]): SnapshotNode[] {
  const suppressed = new Set<string>();
  const presented = nodes.map((node) => ({ ...node }));
  for (const node of presented) {
    if (node.focused || !node.label.trim()) continue;
    const parent = presented.find((candidate) => candidate.id === node.parentId);
    if (!parent || parent.label.trim()) continue;
    parent.label = node.label;
    suppressed.add(node.id);
  }
  return presented.filter((node) => !suppressed.has(node.id));
}
