import { z } from "zod";
import { runtimeEnvironment } from "./config";

const HostMapSchema = z.record(z.string(), z.string().min(1));
export interface RegionRedirect { region: string; url: string }

export function resolveRegionRedirect(input: { url: URL; method: string; env?: Record<string, string | undefined> }): RegionRedirect | null {
  const env = input.env ?? runtimeEnvironment();
  if (env.REPOCAUSAL_REGION_ROUTING !== "redirect") return null;
  if (!["GET", "HEAD"].includes(input.method.toUpperCase())) return null;
  if (input.url.pathname.startsWith("/_next/") || input.url.pathname === "/api/health") return null;
  try {
    const hosts = HostMapSchema.parse(JSON.parse(env.REPOCAUSAL_REGION_HOSTS ?? "{}"));
    const aliases = HostMapSchema.parse(JSON.parse(env.REPOCAUSAL_HOST_REGION_ALIASES ?? "{}"));
    const region = aliases[input.url.host.toLowerCase()];
    const targetHost = region ? hosts[region] : undefined;
    if (!region || !targetHost || targetHost.toLowerCase() === input.url.host.toLowerCase()) return null;
    const target = new URL(input.url);
    target.host = targetHost;
    return { region, url: target.toString() };
  } catch {
    return null;
  }
}
