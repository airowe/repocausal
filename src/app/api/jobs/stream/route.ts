import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { FileJobQueue } from "@/lib/jobs/durable-queue";
import { jobEventStream } from "@/lib/jobs/event-stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return Response.json({ error: "Admin role required." }, { status: 403 });
  const abort = new AbortController();
  request.signal.addEventListener("abort", () => abort.abort(), { once: true });
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of jobEventStream({ queue: new FileJobQueue(), tenant: session.tenant, signal: abort.signal })) controller.enqueue(encoder.encode(event));
      } finally {
        controller.close();
      }
    },
    cancel() { abort.abort(); }
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" } });
}
