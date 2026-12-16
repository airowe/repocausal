export interface SourceMapResolution {
  source: string;
  line: number;
  column: number;
  name: string | null;
}

interface Segment {
  generatedColumn: number;
  sourceIndex: number;
  originalLine: number;
  originalColumn: number;
  nameIndex: number | null;
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function resolveSourceMap(map: string | object, generatedLine: number, generatedColumn: number): SourceMapResolution | null {
  const parsed = typeof map === "string" ? JSON.parse(map) as SourceMapJson : map as SourceMapJson;
  if (parsed.version !== 3 || !Array.isArray(parsed.sources) || typeof parsed.mappings !== "string") return null;
  const lines = decodeMappings(parsed.mappings);
  const segments = lines[generatedLine - 1];
  if (!segments?.length) return null;
  let match: Segment | null = null;
  for (const segment of segments) {
    if (segment.generatedColumn > generatedColumn) break;
    match = segment;
  }
  if (!match) return null;
  const source = parsed.sources[match.sourceIndex];
  if (!source) return null;
  const prefix = parsed.sourceRoot ? parsed.sourceRoot.replace(/\/$/, "") + "/" : "";
  return {
    source: normalizeSource(prefix + source),
    line: match.originalLine + 1,
    column: match.originalColumn,
    name: match.nameIndex === null ? null : parsed.names?.[match.nameIndex] ?? null
  };
}

interface SourceMapJson {
  version?: number;
  sources?: string[];
  sourceRoot?: string;
  names?: string[];
  mappings?: string;
}

function decodeMappings(mappings: string): Segment[][] {
  const lines: Segment[][] = [];
  let sourceIndex = 0;
  let originalLine = 0;
  let originalColumn = 0;
  let nameIndex = 0;
  for (const line of mappings.split(";")) {
    let generatedColumn = 0;
    const segments: Segment[] = [];
    for (const raw of line.split(",")) {
      if (!raw) continue;
      const values = decodeVlqSegment(raw);
      generatedColumn += values[0] ?? 0;
      if (values.length >= 4) {
        sourceIndex += values[1];
        originalLine += values[2];
        originalColumn += values[3];
        if (values.length >= 5) nameIndex += values[4];
        segments.push({ generatedColumn, sourceIndex, originalLine, originalColumn, nameIndex: values.length >= 5 ? nameIndex : null });
      }
    }
    lines.push(segments.sort((left, right) => left.generatedColumn - right.generatedColumn));
  }
  return lines;
}

function decodeVlqSegment(segment: string): number[] {
  const values: number[] = [];
  let value = 0;
  let shift = 0;
  for (const char of segment) {
    const digit = BASE64.indexOf(char);
    if (digit < 0) throw new Error("Invalid source-map VLQ");
    const continuation = digit & 32;
    value += (digit & 31) << shift;
    if (continuation) shift += 5;
    else {
      const negative = value & 1;
      value >>>= 1;
      values.push(negative ? -value : value);
      value = 0;
      shift = 0;
    }
  }
  return values;
}

function normalizeSource(source: string): string {
  return source.replace(/^webpack:\/\//, "").replace(/^metro:\/\//, "").replace(/^\.\//, "");
}
