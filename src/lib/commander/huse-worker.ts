import { runtimeEnvironment, type RuntimeEnvironment } from "@/lib/runtime/config";

export function huseWorkerEnabled(env: RuntimeEnvironment = runtimeEnvironment()): boolean {
  const flag = env.CAUSEHOUND_HUSE_WORKER?.trim().toLowerCase();
  if (flag === "0" || flag === "false" || flag === "off") return false;
  if (flag === "1" || flag === "true" || flag === "on") return true;
  return true;
}

export function shouldStartEmbeddedHuseWorker(env: RuntimeEnvironment = runtimeEnvironment()): boolean {
  if (!huseWorkerEnabled(env)) return false;
  if (env.NEXT_PHASE === "phase-production-build") return false;
  if (env.VITEST) return false;
  if (env.NEXT_RUNTIME && env.NEXT_RUNTIME !== "nodejs") return false;
  return true;
}
