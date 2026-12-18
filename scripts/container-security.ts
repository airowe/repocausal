import { promises as fs } from "node:fs";
import { spawn } from "node:child_process";
import { assessDockerfile, planContainerSecurity } from "../src/lib/supply-chain/container-policy";

const requireScanner = process.argv.includes("--require-scanner");
const image = process.argv[process.argv.indexOf("--image") + 1] && process.argv.includes("--image") ? process.argv[process.argv.indexOf("--image") + 1] : null;
const assessment = assessDockerfile(await fs.readFile("Dockerfile", "utf8"));
for (const finding of assessment.findings) console.log(`${finding.severity.toUpperCase().padEnd(5)} ${finding.rule.padEnd(20)} ${finding.message}`);
async function available(command: string): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(command, ["--version"], { stdio: "ignore", shell: false });
    child.on("error", () => resolve(false));
    child.on("exit", (code) => resolve(code === 0));
  });
}
const trivy = await available("trivy");
const cosign = await available("cosign");
console.log(`\nScanners: trivy=${trivy ? "available" : "missing"} cosign=${cosign ? "available" : "missing"}${image ? ` image=${image}` : ""}`);
const plan = planContainerSecurity({ trivy, cosign, image, scan: process.argv.includes("--scan"), verifyImage: process.argv.includes("--verify-image") });
for (const missing of plan.missing) console.log(`MISSING ${missing}`);
if (requireScanner && plan.missing.length > 0) process.exitCode = 2;
for (const command of plan.commands) {
  console.log(`RUN ${command.executable} ${command.args.join(" ")}`);
  const code = await run(command.executable, command.args);
  if (code !== 0) process.exitCode = code;
}
if (!assessment.passed) process.exitCode = 1;
async function run(executable: string, args: string[]): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(executable, args, { stdio: "inherit", shell: false });
    child.on("error", () => resolve(127));
    child.on("exit", (code) => resolve(code ?? 1));
  });
}
