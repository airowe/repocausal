import { defaults } from "./defaults";
import { fileConfig } from "./file-config";

export interface RuntimeConfig {
  region: string;
  apiBaseUrl: string;
  cacheTtlSeconds: number;
}

export function getRuntimeConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  return {
    region: env.REPO_REGION ?? fileConfig.region ?? defaults.region,
    apiBaseUrl: env.REPO_API_URL ?? fileConfig.apiBaseUrl ?? defaults.apiBaseUrl,
    cacheTtlSeconds: Number(env.REPO_CACHE_TTL ?? fileConfig.cacheTtlSeconds ?? defaults.cacheTtlSeconds)
  };
}
