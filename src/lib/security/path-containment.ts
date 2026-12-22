import { promises as fs } from "node:fs";
import path from "node:path";

export function isPathInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

export async function resolveContainedPath(root: string, value: string, label = "Path"): Promise<string> {
  const realRoot = await fs.realpath(/* turbopackIgnore: true */ root);
  const lexical = path.resolve(realRoot, value);
  if (!isPathInside(realRoot, lexical)) throw new Error(`${label} is outside CAUSEHOUND_ROOT`);
  const resolved = await fs.realpath(/* turbopackIgnore: true */ lexical);
  if (!isPathInside(realRoot, resolved)) throw new Error(`${label} is outside CAUSEHOUND_ROOT`);
  return resolved;
}
