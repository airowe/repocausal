import { z } from "zod";
import type { DurableJobQueue, JobRecord, WorkerOptions } from "@/lib/jobs/durable-queue";

export const COMMANDER_STAGES = ["received", "grouped", "analyzing", "criticized", "patching", "verifying", "awaiting-approval", "publishing", "resolved", "failed"] as const;
export type CommanderStage = (typeof COMMANDER_STAGES)[number];

const NEXT_STAGES: Record<CommanderStage, CommanderStage[]> = {
  received: ["grouped", "failed"],
  grouped: ["analyzing", "failed"],
  analyzing: ["criticized", "failed"],
  criticized: ["patching", "failed"],
  patching: ["verifying", "failed"],
  verifying: ["awaiting-approval", "failed"],
  "awaiting-approval": ["publishing", "failed"],
  publishing: ["resolved", "failed"],
  resolved: [],
  failed: []
};

const PayloadSchema = z.object({
  tenant: z.string(),
  incidentId: z.string(),
  stage: z.enum(COMMANDER_STAGES),
  data: z.record(z.string(), z.unknown()).default({})
});
export type CommanderPayload = z.infer<typeof PayloadSchema>;

export interface StageContext {
  tenant: string;
  incidentId: string;
  stage: CommanderStage;
  attempt: number;
  data: Record<string, unknown>;
}

export type StageOutcome =
  | { action: "advance"; nextStage: CommanderStage; data?: Record<string, unknown> }
  | { action: "wait"; reason?: string }
  | { action: "approval"; reason?: string }
  | { action: "complete"; data?: Record<string, unknown> }
  | { action: "fail"; reason: string };

export type StageHandler = (context: StageContext) => Promise<StageOutcome>;

export interface CommanderRunResult {
  job: JobRecord;
  outcome: "advanced" | "waiting" | "approval" | "completed" | "failed" | "empty";
  stage?: CommanderStage;
  nextJobId?: string;
  reason?: string;
}

export class IncidentCommander {
  constructor(
    private readonly queue: DurableJobQueue,
    private readonly handlers: Partial<Record<CommanderStage, StageHandler>>
  ) {}

  async start(input: { tenant: string; incidentId: string; data?: Record<string, unknown>; maxAttempts?: number }): Promise<JobRecord> {
    return this.queue.enqueue({
      type: "incident-commander",
      tenant: input.tenant,
      maxAttempts: input.maxAttempts,
      payload: { tenant: input.tenant, incidentId: input.incidentId, stage: "received", data: input.data ?? {} }
    });
  }

  async approve(incidentId: string, actor: string, tenant: string): Promise<JobRecord | null> {
    const jobs = await this.queue.list();
    const existing = jobs.find((job) => {
      try { const payload = PayloadSchema.parse(job.payload); return payload.incidentId === incidentId && payload.tenant === tenant && payload.stage === "publishing" && ["queued", "running"].includes(job.status); }
      catch { return false; }
    });
    if (existing) return existing;
    const approval = jobs
      .filter((job) => {
        try { const payload = PayloadSchema.parse(job.payload); return payload.incidentId === incidentId && payload.tenant === tenant && payload.stage === "awaiting-approval" && !["dead", "failed"].includes(job.status); }
        catch { return false; }
      })
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
    if (!approval) return null;
    const payload = PayloadSchema.parse(approval.payload);
    return this.queue.enqueue({
      type: "incident-commander",
      tenant,
      payload: { ...payload, stage: "publishing", data: { ...payload.data, approvedBy: actor, approvedAt: new Date().toISOString() } }
    });
  }

  async runOnce(options: WorkerOptions = {}): Promise<CommanderRunResult> {
    const run = await this.queue.runOnce(async (job) => {
      const payload = PayloadSchema.parse(job.payload);
      const handler = this.handlers[payload.stage];
      if (!handler) throw new Error(`No commander handler registered for ${payload.stage}`);
      const outcome = await handler({ tenant: payload.tenant, incidentId: payload.incidentId, stage: payload.stage, attempt: job.attempts, data: payload.data });
      if (outcome.action === "fail") throw new Error(outcome.reason);
      if (outcome.action === "wait") return { outcome: "waiting" as const, stage: payload.stage, reason: outcome.reason };
      if (outcome.action === "approval") {
        const next = await this.enqueueStage(payload, "awaiting-approval", outcome.reason ? { approvalReason: outcome.reason } : {});
        return { outcome: "approval" as const, stage: payload.stage, nextJobId: next.id };
      }
      if (outcome.action === "complete") return { outcome: "completed" as const, stage: payload.stage };
      if (!NEXT_STAGES[payload.stage].includes(outcome.nextStage)) throw new Error(`Invalid commander transition ${payload.stage} -> ${outcome.nextStage}`);
      const next = await this.enqueueStage(payload, outcome.nextStage, outcome.data);
      return { outcome: "advanced" as const, stage: payload.stage, nextJobId: next.id };
    }, options);
    if (run.outcome === "empty") return { job: null as never, outcome: "empty" };
    if (run.outcome === "failed") return { job: run.job, outcome: "failed", reason: run.error };
    return { job: run.job, ...(run.result as Omit<CommanderRunResult, "job">) };
  }

  private async enqueueStage(current: CommanderPayload, stage: CommanderStage, data: Record<string, unknown> = {}): Promise<JobRecord> {
    const mergedData = { ...current.data, ...data };
    const priority = typeof mergedData.riskScore === "number" ? Math.max(0, Math.min(100, Math.round(mergedData.riskScore))) : 0;
    return this.queue.enqueue({
      type: "incident-commander",
      tenant: current.tenant,
      priority,
      payload: { tenant: current.tenant, incidentId: current.incidentId, stage, data: mergedData }
    });
  }
}
