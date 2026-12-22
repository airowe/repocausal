import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("incident splitting", () => {
  it("detaches selected events into a new auditable incident", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-split-"));
    tempDirs.push(root);
    const inbox = new IncidentInbox(root);
    const signal = normalizeIncident("generic", { id: "split-1", title: "Repeated crash" });
    const first = await inbox.ingest(signal, { n: 1 }, "acme");
    const second = await inbox.ingest(signal, { n: 2 }, "acme");
    expect(second.events).toHaveLength(2);
    const detached = await inbox.split(first.id, [first.events[0].id], "responder@example.com", "acme");
    expect(detached?.occurrences).toBe(1);
    expect(detached?.statusHistory[0].by).toContain(first.id);
    expect((await inbox.get(first.id, "acme"))?.occurrences).toBe(1);
    expect((await inbox.list(20, { tenant: "acme" }))).toHaveLength(2);
    expect(await inbox.split(first.id, [first.events[0].id], "x", "other")).toBeNull();
  });
});
