import { acquireTree, type DeviceScreen, type SnapshotNode } from "./device";
import { presentSnapshot } from "./presentation";

export function snapshot(screen: DeviceScreen): { nodes: SnapshotNode[]; extraDeviceCalls: number } {
  const start = screen.extraDeviceCalls;
  return {
    nodes: presentSnapshot(acquireTree(screen)),
    extraDeviceCalls: screen.extraDeviceCalls - start
  };
}
