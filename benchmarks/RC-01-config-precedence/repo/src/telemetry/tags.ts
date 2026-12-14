import { getRuntimeConfig } from "../config";

export function telemetryTags(): Record<string, string> {
  return { region: getRuntimeConfig().region, service: "atlas-gateway" };
}
