export interface MarketingWorkerEnv {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

export function canonicalRedirect(request: Request): Response | null {
  const url = new URL(request.url);
  if (url.protocol === "https:" && url.hostname !== "www.causehound.com") return null;
  url.protocol = "https:";
  if (url.hostname === "www.causehound.com") url.hostname = "causehound.com";
  return Response.redirect(url.toString(), 301);
}

const worker = {
  async fetch(request: Request, env: MarketingWorkerEnv): Promise<Response> {
    const redirect = canonicalRedirect(request);
    if (redirect) return redirect;
    const url = new URL(request.url);
    if (url.pathname === "/") {
      url.pathname = "/index.html";
      return env.ASSETS.fetch(new Request(url.toString(), request));
    }
    return env.ASSETS.fetch(request);
  }
};

export default worker;
