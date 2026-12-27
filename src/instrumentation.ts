export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startEmbeddedHuseWorker } = await import("@/lib/commander/embedded-worker");
  startEmbeddedHuseWorker();
}
