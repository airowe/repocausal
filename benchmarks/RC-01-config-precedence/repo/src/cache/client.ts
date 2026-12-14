import { defaults } from "../config/defaults";

export function cacheNamespace(): string {
  return `cache:${defaults.region}`;
}

export function cacheTtl(): number {
  return defaults.cacheTtlSeconds;
}
