import { promises as fs } from "node:fs";
import path from "node:path";

export async function authorizedDebugPath(value: string, root = process.env.REPOCAUSAL_ROOT ?? process.cwd()): Promise<string> {
  const realRoot = await fs.realpath(/* turbopackIgnore: true */ root);
  const lexical = path.resolve(realRoot, value);
  const lexicalRelative = path.relative(realRoot, lexical);
  if (lexicalRelative.startsWith("..") || path.isAbsolute(lexicalRelative)) throw new Error("Debug artifact path is outside REPOCAUSAL_ROOT");
  const resolved = await fs.realpath(/* turbopackIgnore: true */ lexical);
  const relative = path.relative(realRoot, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Debug artifact path is outside REPOCAUSAL_ROOT");
  if (!(await fs.stat(/* turbopackIgnore: true */ resolved)).isFile()) throw new Error("Debug artifact path is not a regular file");
  return resolved;
}
