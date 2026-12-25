export function safeInternalPath(value: string | undefined, fallback = "/inbox"): string {
  if (!value) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.includes("://")) return fallback;
  try {
    const url = new URL(value, "https://causehound.invalid");
    if (url.origin !== "https://causehound.invalid" || url.username || url.password) return fallback;
    return `${url.pathname}${url.search}${url.hash}` || fallback;
  } catch {
    return fallback;
  }
}
