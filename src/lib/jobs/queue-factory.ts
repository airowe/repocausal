import { FileJobQueue, type DurableJobQueue } from "./durable-queue";
import { PostgresJobQueue } from "./postgres-queue";
import { getSqlClient } from "@/lib/db/postgres";
import { storageSettings } from "@/lib/runtime/settings";

const migrated = new Set<string>();

export async function getJobQueue(): Promise<DurableJobQueue> {
  const url = storageSettings().postgresUrl;
  if (!url) return new FileJobQueue();
  const client = await getSqlClient(url);
  if (!client) return new FileJobQueue();
  const queue = new PostgresJobQueue(client);
  if (!migrated.has(url)) { await queue.migrate(); migrated.add(url); }
  return queue;
}
