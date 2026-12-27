import { createServer } from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";
import { isPathInside } from "../src/lib/security/path-containment";

const root = path.resolve(process.env.MARKETING_ROOT ?? "marketing");
const port = Number(process.env.MARKETING_PORT ?? 4173);
const host = process.env.MARKETING_HOST ?? "127.0.0.1";

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8"
};

const server = createServer(async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { "content-type": "text/plain; charset=utf-8", allow: "GET, HEAD" });
    response.end("Method not allowed");
    return;
  }
  const url = new URL(request.url ?? "/", `http://${host}:${port}`);
  let relative: string;
  try {
    relative = decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    response.end("Bad request");
    return;
  }
  if (relative.endsWith("/")) relative += "index.html";
  const target = path.resolve(root, `.${relative}`);
  if (!isPathInside(root, target)) {
    response.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
    response.end("Forbidden");
    return;
  }
  try {
    const stat = await fs.stat(target);
    const finalPath = stat.isDirectory() ? path.join(target, "index.html") : target;
    const content = await fs.readFile(finalPath);
    response.writeHead(200, {
      "content-type": contentTypes[path.extname(finalPath)] ?? "application/octet-stream",
      "content-length": content.length,
      "cache-control": "no-store"
    });
    response.end(request.method === "HEAD" ? undefined : content);
  } catch {
    const notFound = await fs.readFile(path.join(root, "404.html")).catch(() => Buffer.from("Not found"));
    response.writeHead(404, { "content-type": "text/html; charset=utf-8" });
    response.end(request.method === "HEAD" ? undefined : notFound);
  }
});

server.listen(port, host, () => {
  console.log(`Causehound marketing site at http://${host}:${port} serving ${root}`);
});
