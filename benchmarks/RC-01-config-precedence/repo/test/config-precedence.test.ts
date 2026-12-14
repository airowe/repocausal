import { afterEach, describe, expect, it } from "vitest";
import { apiEndpoint } from "../src/api/client";
import { cacheNamespace } from "../src/cache/client";
import { telemetryTags } from "../src/telemetry/tags";

describe("runtime configuration precedence", () => {
  afterEach(() => {
    delete process.env.REPO_REGION;
  });

  it("uses the environment override consistently in every subsystem", () => {
    process.env.REPO_REGION = "eu-west-1";

    expect(telemetryTags().region).toBe("eu-west-1");
    expect(apiEndpoint("/users")).toContain("/eu-west-1/");
    expect(cacheNamespace()).toBe("cache:eu-west-1");
  });
});
