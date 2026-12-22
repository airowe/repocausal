import { describe, expect, it } from "vitest";
import worker from "../../deploy/cloudflare/causehound-marketing-worker";

function createEnv() {
  const requests: Request[] = [];
  return {
    env: {
      ASSETS: {
        fetch: async (request: Request) => {
          requests.push(request);
          return new Response("asset", { status: 200 });
        }
      }
    },
    requests
  };
}

describe("Causehound marketing worker", () => {
  it("redirects HTTP requests on the apex domain to HTTPS", async () => {
    const { env, requests } = createEnv();
    const response = await worker.fetch(new Request("http://causehound.com/how-it-works.html?ref=test"), env);
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe("https://causehound.com/how-it-works.html?ref=test");
    expect(requests).toHaveLength(0);
  });

  it("redirects www requests to the apex domain over HTTPS", async () => {
    const { env, requests } = createEnv();
    const response = await worker.fetch(new Request("https://www.causehound.com/evidence.html"), env);
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe("https://causehound.com/evidence.html");
    expect(requests).toHaveLength(0);
  });

  it("redirects HTTP www requests directly to the HTTPS apex domain", async () => {
    const { env, requests } = createEnv();
    const response = await worker.fetch(new Request("http://www.causehound.com/docs.html?x=1"), env);
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe("https://causehound.com/docs.html?x=1");
    expect(requests).toHaveLength(0);
  });

  it("maps the site root to index.html", async () => {
    const { env, requests } = createEnv();
    const response = await worker.fetch(new Request("https://causehound.com/?ref=test"), env);
    expect(response.status).toBe(200);
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe("https://causehound.com/index.html?ref=test");
  });

  it("passes canonical HTML paths through without rewriting", async () => {
    const { env, requests } = createEnv();
    const request = new Request("https://causehound.com/how-it-works.html");
    const response = await worker.fetch(request, env);
    expect(response.status).toBe(200);
    expect(requests).toEqual([request]);
  });

  it("serves static assets on the workers.dev hostname", async () => {
    const { env, requests } = createEnv();
    const response = await worker.fetch(new Request("https://causehound-site.adaminsley.workers.dev/"), env);
    expect(response.status).toBe(200);
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe("https://causehound-site.adaminsley.workers.dev/index.html");
  });
});
