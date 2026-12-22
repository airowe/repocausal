import { promises as fs } from "node:fs";
import path from "node:path";
import { storageSettings } from "@/lib/runtime/settings";

export type ServiceMap = Record<string, string>;

export async function loadServiceMap(root = process.cwd()): Promise<ServiceMap> {
  const configured = storageSettings().serviceMap;
  if (configured) {
    const parsed = JSON.parse(configured) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("CAUSEHOUND_SERVICE_MAP must be a JSON object");
    return normalizeMap(parsed as Record<string, unknown>);
  }
  try {
    const parsed = JSON.parse(await fs.readFile(path.join(root, "data", "service-map.json"), "utf8")) as Record<string, unknown>;
    return normalizeMap(parsed);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

export function resolveRepositoryHint(service: string | null | undefined, mapping: ServiceMap): string | null {
  if (!service) return null;
  const normalized = service.toLowerCase();
  const exact = Object.entries(mapping).find(([key]) => key.toLowerCase() === normalized);
  if (exact) return exact[1];
  const prefix = Object.entries(mapping)
    .filter(([key]) => normalized.startsWith(`${key.toLowerCase()}/`) || normalized.startsWith(`${key.toLowerCase()}-`))
    .sort((left, right) => right[0].length - left[0].length)[0];
  return prefix?.[1] ?? null;
}

function normalizeMap(value: Record<string, unknown>): ServiceMap {
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string" && Boolean(entry[1].trim())));
}
