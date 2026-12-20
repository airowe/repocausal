export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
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
