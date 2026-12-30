export interface SnapshotNode {
  id: string;
  parentId: string | null;
  type: string;
  label: string;
  focused?: boolean;
  editable?: boolean;
}

export interface HiddenFocusedInput {
  id: string;
  parentId: string;
  type: string;
  label: string;
  proven: boolean;
}

export interface DeviceScreen {
  nodes: SnapshotNode[];
  hiddenFocusedInput: HiddenFocusedInput | null;
  extraDeviceCalls: number;
}

export const RECOVERY_LIMIT = 8;

export function acquireTree(screen: DeviceScreen): SnapshotNode[] {
  return screen.nodes.map((node) => ({ ...node }));
}
