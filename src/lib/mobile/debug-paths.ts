import { promises as fs } from "node:fs";
import { resolveContainedPath } from "@/lib/security/path-containment";
import { storageSettings } from "@/lib/runtime/settings";

export async function authorizedDebugPath(value: string, root = storageSettings().debugRoot): Promise<string> {
  if (!root?.trim()) throw new Error("CAUSEHOUND_DEBUG_ROOT or CAUSEHOUND_ROOT is required for native symbolication");
  const resolved = await resolveContainedPath(root, value, "Debug artifact path");
  if (!(await fs.stat(/* turbopackIgnore: true */ resolved)).isFile()) throw new Error("Debug artifact path is not a regular file");
  return resolved;
}
