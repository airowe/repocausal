import { promises as fs } from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import { buildOnboardReport, formatOnboardReport } from "../../src/lib/onboarding/sdlc";

const WORKFLOW_SOURCE = path.join(process.cwd(), "examples/github/causehound-investigate.yml");

export function registerOnboardingCommands(program: Command): void {
  program
    .command("onboard")
    .description("Check local readiness and print the next SDLC commands for a developer, team or company")
    .option("--repo <path>", "repository to scan locally", ".")
    .option("--bug <report>", "bug report used in the printed investigate command")
    .option("--test-command <command>", "trusted test command used in the printed investigate command")
    .option("--json", "print machine-readable output")
    .option("--write-workflow <file>", "copy the sample GitHub Actions workflow to this path")
    .option("--force", "overwrite an existing workflow file")
    .action(async (options: { repo: string; bug?: string; testCommand?: string; json?: boolean; writeWorkflow?: string; force?: boolean }) => {
      if (options.writeWorkflow) {
        const destination = path.resolve(options.writeWorkflow);
        const exists = await fs.stat(destination).catch(() => null);
        if (exists && !options.force) throw new Error(`${destination} already exists. Pass --force to overwrite it.`);
        await fs.mkdir(path.dirname(destination), { recursive: true });
        await fs.copyFile(WORKFLOW_SOURCE, destination);
        if (!options.json) console.log(`Wrote ${destination}`);
      }
      const report = await buildOnboardReport({
        repositoryPath: options.repo,
        bugReport: options.bug,
        testCommand: options.testCommand
      });
      if (options.json) {
        console.log(JSON.stringify({ ...report, wroteWorkflow: options.writeWorkflow ? path.resolve(options.writeWorkflow) : null }, null, 2));
        return;
      }
      process.stdout.write(formatOnboardReport(report));
    });
}
