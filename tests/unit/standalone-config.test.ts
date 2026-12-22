import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

describe("standalone runtime configuration", () => {
  it("includes the Next server runtime files and excludes repository-only material", () => {
    expect(nextConfig.output).toBe("standalone");
    expect(nextConfig.outputFileTracingIncludes?.["/*"]).toContain("./node_modules/next/dist/compiled/next-server/*.runtime.prod.js");
    const excludes = nextConfig.outputFileTracingExcludes?.["/*"] ?? [];
    expect(excludes).toContain("./tests/**/*");
    expect(excludes).toContain("./benchmarks/**/*");
    expect(excludes).toContain("./marketing/**/*");
    expect(excludes).toContain("./.causehound/**/*");
    const includes = nextConfig.outputFileTracingIncludes?.["/*"] ?? [];
    expect(includes).toContain("./node_modules/.pnpm/pg@*/node_modules/pg/**/*");
    expect(includes).toContain("./node_modules/.pnpm/pg-protocol@*/node_modules/pg-protocol/**/*");
  });
});
