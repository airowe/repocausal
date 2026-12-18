export interface MetricSample {
  name: string;
  help: string;
  type: "gauge" | "counter";
  labels?: Record<string, string>;
  value: number;
}

export function formatPrometheus(samples: MetricSample[]): string {
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const sample of samples) {
    if (!seen.has(sample.name)) {
      lines.push(`# HELP ${sample.name} ${escapeHelp(sample.help)}`);
      lines.push(`# TYPE ${sample.name} ${sample.type}`);
      seen.add(sample.name);
    }
    lines.push(`${sample.name}${formatLabels(sample.labels ?? {})} ${Number.isFinite(sample.value) ? sample.value : 0}`);
  }
  return `${lines.join("\n")}\n`;
}

function formatLabels(labels: Record<string, string>): string {
  const entries = Object.entries(labels).sort(([a], [b]) => a.localeCompare(b));
  return entries.length ? `{${entries.map(([key, value]) => `${key}="${escapeLabel(value)}"`).join(",")}}` : "";
}

function escapeLabel(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("\n", "\\n").replaceAll('"', '\\"');
}

function escapeHelp(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("\n", "\\n");
}
