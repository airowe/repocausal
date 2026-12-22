export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const originHost = normalizedUrlHost(origin);
  if (!originHost) return false;
  const requestHost = normalizedHostHeader(request.headers.get("host")) ?? normalizedUrlHost(request.url);
  return requestHost !== null && originHost === requestHost;
}

export function isLoopbackOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const target = new URL(origin);
    return ["http:", "https:"].includes(target.protocol)
      && ["localhost", "127.0.0.1"].includes(target.hostname)
      && target.host === request.headers.get("host");
  } catch {
    return false;
  }
}

function normalizedUrlHost(value: string): string | null {
  try {
    const url = new URL(value);
    return `${url.hostname.toLowerCase()}${url.port ? `:${url.port}` : ""}`;
  } catch {
    return null;
  }
}

function normalizedHostHeader(value: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(`http://${trimmed}`);
    const port = url.port === "80" || url.port === "443" ? "" : url.port;
    return `${url.hostname.toLowerCase()}${port ? `:${port}` : ""}`;
  } catch {
    return null;
  }
}
