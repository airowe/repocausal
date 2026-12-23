import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ getSession: mocks.getSession }));
vi.mock("@/lib/jobs/event-stream", () => ({
  jobEventStream: vi.fn(async function* () {
    yield "event: jobs\ndata: {\"counts\":{}}\n\n";
  })
}));

import { GET } from "@/app/api/jobs/stream/route";

const previous = { inbox: process.env.CAUSEHOUND_INBOX_DIR, job: process.env.CAUSEHOUND_JOB_DIR };

describe("jobs stream route", () => {
  afterEach(() => {
    if (previous.inbox === undefined) delete process.env.CAUSEHOUND_INBOX_DIR; else process.env.CAUSEHOUND_INBOX_DIR = previous.inbox;
    if (previous.job === undefined) delete process.env.CAUSEHOUND_JOB_DIR; else process.env.CAUSEHOUND_JOB_DIR = previous.job;
    mocks.getSession.mockReset();
  });

  it("requires an admin session and streams events", async () => {
    delete process.env.CAUSEHOUND_POSTGRES_URL;
    process.env.CAUSEHOUND_INBOX_DIR = "/tmp/causehound-stream-inbox";
    process.env.CAUSEHOUND_JOB_DIR = "/tmp/causehound-stream-jobs";

    mocks.getSession.mockResolvedValueOnce(null);
    expect((await GET(new Request("http://localhost/api/jobs/stream"))).status).toBe(401);
    mocks.getSession.mockResolvedValueOnce({ sub: "viewer", role: "viewer", tenant: "acme", exp: 1 });
    expect((await GET(new Request("http://localhost/api/jobs/stream"))).status).toBe(403);

    mocks.getSession.mockResolvedValueOnce({ sub: "admin", role: "admin", tenant: "acme", exp: 1 });
    const response = await GET(new Request("http://localhost/api/jobs/stream"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const text = await response.text();
    expect(text).toContain("retry: 5000");
    expect(text).toContain("event: jobs");
  });
});
