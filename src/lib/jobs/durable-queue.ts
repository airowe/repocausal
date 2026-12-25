import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { acquireFileLock } from "@/lib/persistence/file-lock";
import { mapLimit } from "@/lib/concurrency";
import { storageSettings } from "@/lib/runtime/settings";

export const JobSchema = z.object({
  id: z.string(),
  type: z.string(),
  tenant: z.string(),
  payload: z.unknown(),
  priority: z.number().int().min(0).max(100).default(0),
  status: z.enum(["queued", "running", "succeeded", "failed", "dead"]),
  attempts: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive(),
  availableAt: z.string(),
  leaseUntil: z.string().nullable(),
  lockedBy: z.string().nullable(),
  lastError: z.string().nullable(),
  result: z.unknown().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
});
export type JobRecord = z.infer<typeof JobSchema>;

export interface JobQueueSnapshot {
  counts: Record<string, number>;
  jobs: JobRecord[];
}

export interface JobApprovalSummary {
  jobId: string;
  tenant: string;
  incidentId: string;
  updatedAt: string;
}

export interface JobQueueSummary {
  countsByTenant: Record<string, Record<string, number>>;
  oldestActiveByTenant: Record<string, string>;
  approvalsByTenant: Record<string, { count: number; oldestAt: string }>;
}

export interface DurableJobQueue {
  enqueue(input: { type: string; tenant: string; payload: unknown; maxAttempts?: number; availableAt?: string; priority?: number }): Promise<JobRecord>;
  list(): Promise<JobRecord[]>;
  listByIncident(options: { tenant: string; incidentId: string; statuses?: JobRecord["status"][] }): Promise<JobRecord[]>;
  snapshot(options?: { tenant?: string; limit?: number }): Promise<JobQueueSnapshot>;
  summary(): Promise<JobQueueSummary>;
  listApprovals(options?: { tenant?: string; limit?: number }): Promise<JobApprovalSummary[]>;
  get(id: string): Promise<JobRecord | null>;
  cancel(id: string, reason?: string): Promise<JobRecord | null>;
  heartbeat?(id: string, workerId: string, leaseMs?: number): Promise<JobRecord | null>;
  exportTenant(tenant: string): Promise<JobRecord[]>;
  deleteTenant(tenant: string): Promise<number>;
  pruneCompleted(retentionDays: number): Promise<number>;
  runOnce<T>(handler: (job: JobRecord) => Promise<T>, options?: WorkerOptions): Promise<{ job: JobRecord; outcome: "succeeded" | "failed" | "empty"; result?: T; error?: string }>;
}

export interface WorkerOptions {
  workerId?: string;
  leaseMs?: number;
  tenant?: string;
  now?: () => number;
}

const INDEX_VERSION = 2;
const initializedIndexes = new Set<string>();

interface JobIndexEntry {
  id: string;
  type: string;
  tenant: string;
  status: JobRecord["status"];
  attempts: number;
  priority: number;
  availableAt: string;
  leaseUntil: string | null;
  lockedBy: string | null;
  createdAt: string;
  updatedAt: string;
  stage: string | null;
  incidentId: string | null;
  awaitingApproval: boolean;
}

interface JobIndex {
  version: typeof INDEX_VERSION;
  jobs: Record<string, JobIndexEntry>;
}

const JobIndexSchema = z.object({
  version: z.literal(INDEX_VERSION),
  jobs: z.record(z.string(), JobSchema.pick({
    id: true, type: true, tenant: true, status: true, attempts: true, priority: true,
    availableAt: true, leaseUntil: true, lockedBy: true, createdAt: true, updatedAt: true
  }).extend({
    stage: z.string().nullable(),
    incidentId: z.string().nullable(),
    awaitingApproval: z.boolean()
  }))
});

export class FileJobQueue implements DurableJobQueue {
  constructor(
    private readonly root = storageSettings().jobDir,
    private readonly now: () => number = Date.now
  ) {}

  async enqueue(input: { type: string; tenant: string; payload: unknown; maxAttempts?: number; availableAt?: string; priority?: number }): Promise<JobRecord> {
    const now = new Date(this.now()).toISOString();
    const job: JobRecord = {
      id: randomUUID(),
      type: input.type,
      tenant: input.tenant,
      payload: input.payload,
      priority: input.priority ?? 0,
      status: "queued",
      attempts: 0,
      maxAttempts: input.maxAttempts ?? 3,
      availableAt: input.availableAt ?? now,
      leaseUntil: null,
      lockedBy: null,
      lastError: null,
      result: null,
      createdAt: now,
      updatedAt: now
    };
    await this.write(job);
    return job;
  }

  async claim(input: WorkerOptions = {}): Promise<JobRecord | null> {
    const workerId = input.workerId ?? `worker-${process.pid}`;
    const leaseMs = input.leaseMs ?? 60_000;
    const now = this.now();
    const candidates = Object.values((await this.readIndex()).jobs)
      .filter((job) => (!input.tenant || job.tenant === input.tenant)
        && ["queued", "running"].includes(job.status)
        && Date.parse(job.availableAt) <= now
        && !(job.status === "running" && job.leaseUntil && Date.parse(job.leaseUntil) > now))
      .sort((left, right) => effectivePriority(right, now) - effectivePriority(left, now) || left.createdAt.localeCompare(right.createdAt));
    for (const candidate of candidates) {
      const release = await this.lock(candidate.id);
      try {
        const current = await this.read(candidate.id);
        if (!current || !["queued", "running"].includes(current.status)) continue;
        if (current.status === "running" && current.leaseUntil && Date.parse(current.leaseUntil) > now) continue;
        if (current.attempts >= current.maxAttempts) {
          await this.write({ ...current, status: "dead", lastError: current.lastError ?? "maximum attempts exhausted", leaseUntil: null, lockedBy: null, updatedAt: new Date(now).toISOString() });
          continue;
        }
        const claimed: JobRecord = {
          ...current,
          status: "running",
          attempts: current.attempts + 1,
          lockedBy: workerId,
          leaseUntil: new Date(now + leaseMs).toISOString(),
          updatedAt: new Date(now).toISOString()
        };
        await this.write(claimed);
        return claimed;
      } finally {
        await release();
      }
    }
    return null;
  }

  async heartbeat(id: string, workerId: string, leaseMs = 60_000): Promise<JobRecord | null> {
    return this.mutate(id, (job) => job.status === "running" && job.lockedBy === workerId
      ? { ...job, leaseUntil: new Date(this.now() + leaseMs).toISOString(), updatedAt: new Date(this.now()).toISOString() }
      : null);
  }

  async succeed(id: string, workerId: string, result: unknown = null): Promise<JobRecord | null> {
    return this.mutate(id, (job) => job.status === "running" && job.lockedBy === workerId
      ? { ...job, status: "succeeded", result, lockedBy: null, leaseUntil: null, updatedAt: new Date(this.now()).toISOString() }
      : null);
  }

  async fail(id: string, workerId: string, error: string): Promise<JobRecord | null> {
    return this.mutate(id, (job) => {
      if (job.status !== "running" || job.lockedBy !== workerId) return null;
      const dead = job.attempts >= job.maxAttempts;
      const delayMs = Math.min(60_000, 1_000 * 2 ** Math.max(0, job.attempts - 1));
      return {
        ...job,
        status: dead ? "dead" : "queued",
        availableAt: dead ? job.availableAt : new Date(this.now() + delayMs).toISOString(),
        leaseUntil: null,
        lockedBy: null,
        lastError: error.slice(0, 4_000),
        updatedAt: new Date(this.now()).toISOString()
      };
    });
  }

  async runOnce<T>(handler: (job: JobRecord) => Promise<T>, options: WorkerOptions = {}): Promise<{ job: JobRecord; outcome: "succeeded" | "failed" | "empty"; result?: T; error?: string }> {
    const job = await this.claim(options);
    if (!job) return { job: null as never, outcome: "empty" };
    const stopHeartbeat = heartbeatLease(this, job, options.leaseMs ?? 60_000);
    try {
      const result = await handler(job);
      const completed = await this.succeed(job.id, job.lockedBy!, result);
      return completed
        ? { job: completed, outcome: "succeeded", result }
        : { job, outcome: "failed", error: "Job lease was lost before completion" };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const failed = await this.fail(job.id, job.lockedBy!, message);
      return { job: failed ?? job, outcome: "failed", error: message };
    } finally {
      await stopHeartbeat();
    }
  }

  async cancel(id: string, reason = "cancelled by operator"): Promise<JobRecord | null> {
    const release = await this.lock(id);
    try {
      const job = await this.read(id);
      if (!job || !["queued", "running"].includes(job.status)) return null;
      const next: JobRecord = { ...job, status: "dead", lastError: reason.slice(0, 4_000), leaseUntil: null, lockedBy: null, updatedAt: new Date(this.now()).toISOString() };
      await this.write(next);
      return next;
    } finally { await release(); }
  }

  async exportTenant(tenant: string): Promise<JobRecord[]> {
    const entries = Object.values((await this.readIndex()).jobs).filter((job) => job.tenant === tenant);
    return (await mapLimit(entries, 16, (entry) => this.read(entry.id))).filter((job): job is JobRecord => Boolean(job));
  }

  async deleteTenant(tenant: string): Promise<number> {
    let removed = 0;
    const removedIds: string[] = [];
    for (const job of await this.exportTenant(tenant)) {
      const release = await this.lock(job.id);
      try {
        const current = await this.read(job.id);
        if (!current || current.tenant !== tenant) continue;
        await fs.rm(path.join(this.root, `${job.id}.json`), { force: true });
        removed += 1;
        removedIds.push(job.id);
      } finally { await release(); }
    }
    if (removedIds.length > 0) await this.updateIndex((index) => { for (const id of removedIds) delete index.jobs[id]; });
    return removed;
  }

  async pruneCompleted(retentionDays: number): Promise<number> {
    if (!Number.isFinite(retentionDays) || retentionDays < 1) throw new Error("Retention must be at least one day");
    const cutoff = this.now() - retentionDays * 86_400_000;
    let removed = 0;
    const expired = Object.values((await this.readIndex()).jobs).filter((job) => ["succeeded", "dead"].includes(job.status) && Date.parse(job.updatedAt) < cutoff && !(job.awaitingApproval && job.status === "succeeded"));
    const removedIds: string[] = [];
    for (const indexed of expired) {
      const release = await this.lock(indexed.id);
      try {
        const current = await this.read(indexed.id);
        if (!current || !["succeeded", "dead"].includes(current.status) || Date.parse(current.updatedAt) >= cutoff || (indexed.awaitingApproval && current.status === "succeeded")) continue;
        await fs.rm(path.join(this.root, `${indexed.id}.json`), { force: true });
        removed += 1;
        removedIds.push(indexed.id);
      } finally { await release(); }
    }
    if (removedIds.length > 0) await this.updateIndex((index) => { for (const id of removedIds) delete index.jobs[id]; });
    return removed;
  }

  async list(): Promise<JobRecord[]> {
    const entries = Object.values((await this.readIndex()).jobs);
    const jobs = (await mapLimit(entries, 16, (entry) => this.read(entry.id))).filter((job): job is JobRecord => Boolean(job));
    return jobs.sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
  }

  async listByIncident(options: { tenant: string; incidentId: string; statuses?: JobRecord["status"][] }): Promise<JobRecord[]> {
    const statuses = options.statuses ? new Set(options.statuses) : null;
    const entries = Object.values((await this.readIndex()).jobs).filter((job) =>
      job.tenant === options.tenant && job.incidentId === options.incidentId && (!statuses || statuses.has(job.status))
    );
    const jobs = (await mapLimit(entries, 16, (entry) => this.read(entry.id))).filter((job): job is JobRecord => Boolean(job));
    return jobs.sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
  }

  async snapshot(options: { tenant?: string; limit?: number } = {}): Promise<JobQueueSnapshot> {
    const entries = Object.values((await this.readIndex()).jobs).filter((job) => !options.tenant || job.tenant === options.tenant);
    const counts: Record<string, number> = {};
    for (const job of entries) counts[job.status] = (counts[job.status] ?? 0) + 1;
    const limit = Math.max(1, Math.min(500, options.limit ?? 100));
    const recent = entries.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id)).slice(0, limit);
    const jobs = (await mapLimit(recent, 16, (entry) => this.read(entry.id))).filter((job): job is JobRecord => Boolean(job));
    return {
      counts,
      jobs
    };
  }

  async summary(): Promise<JobQueueSummary> {
    const countsByTenant: Record<string, Record<string, number>> = {};
    const oldestActiveByTenant: Record<string, string> = {};
    const approvalsByTenant: Record<string, { count: number; oldestAt: string }> = {};
    for (const job of Object.values((await this.readIndex()).jobs)) {
      const counts = countsByTenant[job.tenant] ?? {};
      counts[job.status] = (counts[job.status] ?? 0) + 1;
      countsByTenant[job.tenant] = counts;
      if (["queued", "running"].includes(job.status)) {
        const oldest = oldestActiveByTenant[job.tenant];
        if (!oldest || job.createdAt < oldest) oldestActiveByTenant[job.tenant] = job.createdAt;
      }
      if (job.awaitingApproval && job.status !== "dead") {
        const approval = approvalsByTenant[job.tenant] ?? { count: 0, oldestAt: job.createdAt };
        approval.count += 1;
        if (job.createdAt < approval.oldestAt) approval.oldestAt = job.createdAt;
        approvalsByTenant[job.tenant] = approval;
      }
    }
    return { countsByTenant, oldestActiveByTenant, approvalsByTenant };
  }

  async listApprovals(options: { tenant?: string; limit?: number } = {}): Promise<JobApprovalSummary[]> {
    const limit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 200)));
    return Object.values((await this.readIndex()).jobs)
      .filter((job) => (!options.tenant || job.tenant === options.tenant) && job.awaitingApproval && job.status !== "dead" && job.incidentId)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id))
      .slice(0, limit)
      .map((job) => ({ jobId: job.id, tenant: job.tenant, incidentId: job.incidentId!, updatedAt: job.updatedAt }));
  }

  async get(id: string): Promise<JobRecord | null> { return this.read(id); }

  private async mutate(id: string, change: (job: JobRecord) => JobRecord | null): Promise<JobRecord | null> {
    const release = await this.lock(id);
    try {
      const job = await this.read(id);
      if (!job) return null;
      const next = change(job);
      if (!next) return null;
      await this.write(next);
      return next;
    } finally {
      await release();
    }
  }

  private async read(id: string): Promise<JobRecord | null> {
    if (!/^[a-f0-9-]{36}$/.test(id)) return null;
    try { return JobSchema.parse(JSON.parse(await fs.readFile(path.join(this.root, `${id}.json`), "utf8"))); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
  }

  private async write(job: JobRecord): Promise<void> {
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    const target = path.join(this.root, `${job.id}.json`);
    const temp = `${target}.${process.pid}.${this.now()}.tmp`;
    await fs.writeFile(temp, `${JSON.stringify(JobSchema.parse(job), null, 2)}\n`, { mode: 0o600 });
    await fs.rename(temp, target);
    try {
      await this.updateIndex((index) => { index.jobs[job.id] = toIndexEntry(job); });
    } catch {
      initializedIndexes.delete(this.root);
      // The job file is authoritative and already durable. Rebuild if possible,
      // but do not report enqueue failure after the job exists on disk.
      await this.ensureIndex().catch(() => undefined);
    }
  }

  private async lock(id: string): Promise<() => Promise<void>> {
    const file = path.join(this.root, `${id}.lock`);
    return acquireFileLock(file);
  }

  private async readIndex(): Promise<JobIndex> {
    await this.ensureIndex();
    try {
      return parseIndex(JSON.parse(await fs.readFile(this.indexPath(), "utf8")));
    } catch {
      initializedIndexes.delete(this.root);
      await this.ensureIndex();
      return parseIndex(JSON.parse(await fs.readFile(this.indexPath(), "utf8")));
    }
  }

  private async ensureIndex(): Promise<void> {
    if (initializedIndexes.has(this.root)) return;
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    const release = await acquireFileLock(this.indexLockPath());
    try {
      if (initializedIndexes.has(this.root)) return;
      await this.writeIndex(await this.buildIndex());
      initializedIndexes.add(this.root);
    } finally { await release(); }
  }

  private async updateIndex(update: (index: JobIndex) => void): Promise<void> {
    await this.ensureIndex();
    const release = await acquireFileLock(this.indexLockPath());
    try {
      let index: JobIndex;
      try { index = parseIndex(JSON.parse(await fs.readFile(this.indexPath(), "utf8"))); }
      catch { index = await this.buildIndex(); }
      update(index);
      await this.writeIndex(index);
    } finally { await release(); }
  }

  private async writeIndex(index: JobIndex): Promise<void> {
    const target = this.indexPath();
    const temp = `${target}.${process.pid}.${this.now()}.tmp`;
    await fs.writeFile(temp, `${JSON.stringify(parseIndex(index), null, 2)}\n`, { mode: 0o600 });
    await fs.rename(temp, target);
  }

  private async buildIndex(): Promise<JobIndex> {
    const names = (await fs.readdir(this.root)).filter((name) => /^[a-f0-9-]{36}\.json$/.test(name));
    const jobs = (await mapLimit(names, 16, async (name) => {
      try { return JobSchema.parse(JSON.parse(await fs.readFile(path.join(this.root, name), "utf8"))); }
      catch { return null; }
    })).filter((job): job is JobRecord => Boolean(job));
    return { version: INDEX_VERSION, jobs: Object.fromEntries(jobs.map((job) => [job.id, toIndexEntry(job)])) };
  }

  private indexPath(): string { return path.join(this.root, "jobs.index.json"); }
  private indexLockPath(): string { return path.join(this.root, "jobs.index.lock"); }
}

function toIndexEntry(job: JobRecord): JobIndexEntry {
  const payload = job.payload && typeof job.payload === "object" && !Array.isArray(job.payload) ? job.payload as Record<string, unknown> : {};
  const stage = typeof payload.stage === "string" ? payload.stage : null;
  const incidentId = typeof payload.incidentId === "string" ? payload.incidentId : null;
  return {
    id: job.id,
    type: job.type,
    tenant: job.tenant,
    status: job.status,
    attempts: job.attempts,
    priority: job.priority,
    availableAt: job.availableAt,
    leaseUntil: job.leaseUntil,
    lockedBy: job.lockedBy,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    stage,
    incidentId,
    awaitingApproval: stage === "awaiting-approval" && Boolean(incidentId)
  };
}

function parseIndex(value: unknown): JobIndex {
  const parsed = JobIndexSchema.safeParse(value);
  if (!parsed.success) throw new Error("Invalid job index");
  return parsed.data;
}


export function effectivePriority(job: Pick<JobRecord, "priority" | "createdAt">, now = Date.now()): number {
  const waitHours = Math.max(0, (now - Date.parse(job.createdAt)) / 3_600_000);
  return job.priority + Math.min(20, Math.floor(waitHours));
}

export function heartbeatLease(queue: DurableJobQueue, job: JobRecord, leaseMs: number): () => Promise<void> {
  if (!queue.heartbeat || !job.lockedBy) return async () => undefined;
  let renewing = false;
  let pending: Promise<unknown> | null = null;
  const timer = setInterval(() => {
    if (renewing) return;
    renewing = true;
    pending = queue.heartbeat!(job.id, job.lockedBy!, leaseMs)
      .catch(() => null)
      .finally(() => { renewing = false; pending = null; });
  }, Math.max(25, Math.floor(leaseMs / 3)));
  timer.unref?.();
  return async () => { clearInterval(timer); await pending; };
}
