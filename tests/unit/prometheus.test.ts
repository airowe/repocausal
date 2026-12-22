import { describe, expect, it } from "vitest";
import { formatPrometheus } from "@/lib/metrics/prometheus";

describe("Prometheus exposition", () => {
  it("emits typed headers once and escapes labels", () => {
    const text = formatPrometheus([
      { name: "causehound_jobs", help: "Jobs.\nCount.", type: "gauge", labels: { tenant: 'a"b', status: "queued" }, value: 2 },
      { name: "causehound_jobs", help: "Jobs.", type: "gauge", labels: { tenant: "acme", status: "dead" }, value: 1 }
    ]);
    expect(text.match(/# TYPE causehound_jobs/g)).toHaveLength(1);
    expect(text).toContain('tenant="a\\"b"');
    expect(text).toContain('causehound_jobs{status="dead",tenant="acme"} 1');
  });
});
