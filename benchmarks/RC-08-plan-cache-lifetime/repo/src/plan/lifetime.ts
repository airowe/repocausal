import { plainVar } from "../config/vars";
import type { Env } from "../env";
export const DEFAULT_PLAN_CACHE_DAYS = 30;
const MAX_PLAN_CACHE_DAYS = 3650;
export const PLAN_PRUNE_GRACE_DAYS = 1;
const MS_PER_DAY = 86_400_000;
type LifetimeEnv = Pick<Env, "PLAN_CACHE_DAYS">;
export const planCacheDays = (env: LifetimeEnv): number => {
  const raw = plainVar(env.PLAN_CACHE_DAYS);
  const days = Number(raw);
  return raw !== "" && Number.isInteger(days) && days > 0 && days <= MAX_PLAN_CACHE_DAYS ? days : DEFAULT_PLAN_CACHE_DAYS;
};
const daysBefore = (now: Date, days: number): string => new Date(now.getTime() - days * MS_PER_DAY).toISOString();
export const planFreshSince = (env: LifetimeEnv, now: Date): string => daysBefore(now, planCacheDays(env));
export const planPruneBefore = (env: LifetimeEnv, now: Date): string => daysBefore(now, planCacheDays(env));
