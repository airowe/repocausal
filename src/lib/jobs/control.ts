import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";

const ControlSchema = z.object({
  paused: z.boolean(),
  reason: z.string().nullable(),
  actor: z.string().nullable(),
  updatedAt: z.string()
});
export type QueueControl = z.infer<typeof ControlSchema>;

export async function getQueueControl(file = process.env.REPOCAUSAL_JOB_CONTROL_FILE ?? path.join(process.cwd(), ".repocausal", "jobs", "control.json")): Promise<QueueControl> {
  try { return ControlSchema.parse(JSON.parse(await fs.readFile(/* turbopackIgnore: true */ file, "utf8"))); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return { paused: false, reason: null, actor: null, updatedAt: new Date(0).toISOString() }; throw error; }
}

export async function setQueueControl(input: { paused: boolean; reason?: string | null }, actor: string, file = process.env.REPOCAUSAL_JOB_CONTROL_FILE ?? path.join(process.cwd(), ".repocausal", "jobs", "control.json")): Promise<QueueControl> {
  const control: QueueControl = { paused: input.paused, reason: input.reason?.slice(0, 500) ?? null, actor, updatedAt: new Date().toISOString() };
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(control, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temp, file);
  return control;
}
