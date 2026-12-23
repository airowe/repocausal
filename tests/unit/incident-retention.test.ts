import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

async function ageIncident(root: string, id: string, days: number): Promise<void> {
  const file = path.join(root, "incidents", `${id}.json`);
  const incident = JSON.parse(await fs.readFile(file, "utf8"));
  incident.lastSeenAt = new Date(Date.now() - days * 86_400_000).toISOString();
  await fs.writeFile(file, JSON.stringify(incident));
}

describe("tenant-scoped incident retention", () => {
  it("prunes only the requested tenant and records the tenant in the deletion audit", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-retention-"));
    tempDirs.push(root);
    const inbox = new IncidentInbox(root);
    const acmeOld = await inbox.ingest(normalizeIncident("generic", { id: "acme-old", title: "Acme old" }), {}, "acme");
    const betaOld = await inbox.ingest(normalizeIncident("generic", { id: "beta-old", title: "Beta old" }), {}, "beta");
    const acmeRecent = await inbox.ingest(normalizeIncident("generic", { id: "acme-recent", title: "Acme recent" }), {}, "acme");
    await ageIncident(root, acmeOld.id, 10);
    await ageIncident(root, betaOld.id, 10);

    expect(await inbox.prune(1, "acme")).toBe(1);
    expect(await inbox.get(acmeOld.id, "acme")).toBeNull();
    expect(await inbox.get(betaOld.id, "beta")).toMatchObject({ tenant: "beta", title: "Beta old" });
    expect(await inbox.get(acmeRecent.id, "acme")).toMatchObject({ tenant: "acme", title: "Acme recent" });
    const [deletion] = (await fs.readFile(path.join(root, "audit", "deletions.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
    expect(deletion).toMatchObject({ id: acmeOld.id, tenant: "acme", reason: "retention:1d" });
  });

  it("retains explicit global pruning for operator scripts while attributing each deletion", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-retention-global-"));
    tempDirs.push(root);
    const inbox = new IncidentInbox(root);
    const acme = await inbox.ingest(normalizeIncident("generic", { id: "acme-global", title: "Acme global" }), {}, "acme");
    const beta = await inbox.ingest(normalizeIncident("generic", { id: "beta-global", title: "Beta global" }), {}, "beta");
    await ageIncident(root, acme.id, 10);
    await ageIncident(root, beta.id, 10);

    expect(await inbox.prune(1)).toBe(2);
    const deletions = (await fs.readFile(path.join(root, "audit", "deletions.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
    expect(deletions.map((item) => item.tenant).sort()).toEqual(["acme", "beta"]);
  });
});
