import { sha256 } from "@/lib/hash";

export interface CycloneDxComponent {
  type: "library";
  name: string;
  version: string;
  purl: string;
  "bom-ref": string;
}

export interface CycloneDxDocument {
  bomFormat: "CycloneDX";
  specVersion: "1.5";
  version: 1;
  metadata: {
    timestamp: string;
    component: { type: "application"; name: string; version: string };
  };
  components: CycloneDxComponent[];
}

export function buildCycloneDx(input: unknown, project: { name: string; version: string }, timestamp = new Date().toISOString()): CycloneDxDocument {
  const packages = new Map<string, string>();
  walk(input, packages);
  const components = [...packages.entries()].map(([name, version]) => ({
    type: "library" as const,
    name,
    version,
    purl: `pkg:npm/${name}@${version}`,
    "bom-ref": `pkg:npm/${name}@${version}`
  })).sort((left, right) => left.purl.localeCompare(right.purl));
  return {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    version: 1,
    metadata: { timestamp, component: { type: "application", name: project.name, version: project.version } },
    components
  };
}

export function sbomDigest(document: CycloneDxDocument): string {
  return sha256(JSON.stringify(document));
}

function walk(value: unknown, packages: Map<string, string>): void {
  if (Array.isArray(value)) {
    for (const item of value) walk(item, packages);
    return;
  }
  if (!value || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  for (const key of ["dependencies", "devDependencies", "optionalDependencies"]) {
    const dependencies = record[key];
    if (!dependencies || typeof dependencies !== "object" || Array.isArray(dependencies)) continue;
    for (const [name, metadata] of Object.entries(dependencies as Record<string, unknown>)) {
      if (metadata && typeof metadata === "object" && typeof (metadata as Record<string, unknown>).version === "string") {
        packages.set(name, String((metadata as Record<string, unknown>).version));
      }
      walk(metadata, packages);
    }
  }
}
