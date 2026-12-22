import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { buildCycloneDx } from "../src/lib/supply-chain/sbom";

const execute = promisify(execFile);
const { stdout } = await execute("pnpm", ["list", "--json", "--depth", "Infinity"], { maxBuffer: 256_000_000 });
const document = buildCycloneDx(JSON.parse(stdout), { name: "causehound", version: "0.1.0" });
process.stdout.write(`${JSON.stringify(document, null, 2)}\n`);
