import { getRuntimeConfig } from "../config";

export function apiEndpoint(path: string): string {
  const { apiBaseUrl, region } = getRuntimeConfig();
  return `${apiBaseUrl}/${region}${path}`;
}
