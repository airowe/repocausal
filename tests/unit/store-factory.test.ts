import { afterEach, describe, expect, it } from "vitest";
import { IncidentInbox } from "@/lib/intake/store";
import { getIncidentStore } from "@/lib/intake/store-factory";

const previous = process.env.REPOCAUSAL_POSTGRES_URL;
afterEach(() => { if (previous === undefined) delete process.env.REPOCAUSAL_POSTGRES_URL; else process.env.REPOCAUSAL_POSTGRES_URL = previous; });

describe("incident store factory", () => {
  it("uses the filesystem store when PostgreSQL is not configured", async () => {
    delete process.env.REPOCAUSAL_POSTGRES_URL;
    expect(await getIncidentStore()).toBeInstanceOf(IncidentInbox);
  });
});
