import { promises as fs } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const root = path.join(process.cwd(), ".next", "static", "chunks");
const budgetKb = Number(process.env.REPOCAUSAL_BUNDLE_BUDGET_KB ?? 430);
const files = await fs.readdir(root, { recursive: true, withFileTypes: true }).catch(() => []);
const chunks = [];
for (const entry of files) {
  if (!entry.isFile() || !entry.name.endsWith(".js")) continue;
  const file = path.join(entry.parentPath, entry.name);
  const bytes = await fs.readFile(file);
  chunks.push({ file: path.relative(root, file), gzip: gzipSync(bytes, { level: 9 }).length, raw: bytes.length });
}
if (chunks.length === 0) {
  console.error("No client chunks found. Run pnpm build first.");
  process.exit(1);
}
chunks.sort((left, right) => right.gzip - left.gzip);
const total = chunks.reduce((sum, chunk) => sum + chunk.gzip, 0);
const totalKb = total / 1024;
console.log(`Client JavaScript: ${totalKb.toFixed(1)} KB gzip across ${chunks.length} chunks (budget ${budgetKb} KB)`);
for (const chunk of chunks.slice(0, 8)) console.log(`  ${(chunk.gzip / 1024).toFixed(1).padStart(7)} KB  ${chunk.file}`);
if (totalKb > budgetKb) {
  console.error(`Bundle budget exceeded by ${(totalKb - budgetKb).toFixed(1)} KB`);
  process.exit(1);
}
