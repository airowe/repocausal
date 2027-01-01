#!/usr/bin/env node
import { Command } from "commander";
import { registerAgentCommands } from "./cli/agent";
import { registerInvestigationCommands } from "./cli/investigation";
import { registerOnboardingCommands } from "./cli/onboarding";
import { registerOperationsCommands } from "./cli/operations";

const program = new Command()
  .name("huse")
  .description("Repository-scale causal debugging with SubQ Savant")
  .version("0.1.0");

registerOnboardingCommands(program);
registerInvestigationCommands(program);
registerOperationsCommands(program);
registerAgentCommands(program);

await program.parseAsync(process.argv).catch((error: unknown) => {
  console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
