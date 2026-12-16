import { resolveSourceMap } from "./source-map";

export type CrashPlatform = "ios" | "android" | "react-native" | "flutter" | "unknown";

export interface StackFrame {
  index: number;
  raw: string;
  functionName: string;
  file: string | null;
  line: number | null;
  column: number | null;
  address: string | null;
  moduleName: string | null;
  repositoryPath: string | null;
  resolved: boolean;
  confidence: number;
  reason: string;
}

export interface SymbolicationRequirement {
  name: string;
  present: boolean;
  detail: string;
}

export interface SymbolicationResult {
  platform: CrashPlatform;
  frames: StackFrame[];
  resolvedCount: number;
  requirements: SymbolicationRequirement[];
  notes: string[];
}

export function symbolicateCrash(input: {
  stack: string;
  repositoryFiles: string[];
  platform?: CrashPlatform;
  proguardMapping?: string;
  sourceMap?: string;
}): SymbolicationResult {
  const platform = input.platform ?? detectPlatform(input.stack);
  let frames = parseStackTrace(input.stack);
  const notes: string[] = [];
  if (platform === "android" && input.proguardMapping) {
    const mapping = parseProguardMapping(input.proguardMapping);
    frames = frames.map((frame) => applyProguardMapping(frame, mapping));
    notes.push(`Applied ${mapping.classes.size} obfuscated class mappings.`);
  }
  if (platform === "react-native" && input.sourceMap) {
    let resolved = 0;
    frames = frames.map((frame) => {
      if (!frame.file || frame.line === null) return frame;
      const original = resolveSourceMap(input.sourceMap!, frame.line, frame.column ?? 0);
      if (!original) return frame;
      resolved += 1;
      return { ...frame, file: original.source, line: original.line, column: original.column, reason: "Hermes source map resolved" };
    });
    notes.push(`Hermes source map resolved ${resolved} frame(s).`);
  }
  frames = frames.map((frame) => resolveFrame(frame, input.repositoryFiles));
  return {
    platform,
    frames,
    resolvedCount: frames.filter((frame) => frame.resolved).length,
    requirements: [
      {
        name: platform === "android" ? "ProGuard/R8 mapping" : platform === "ios" ? "dSYM and app binary" : platform === "react-native" ? "Metro/Hermes source map" : platform === "flutter" ? "Flutter debug symbols" : "Debug symbols",
        present: platform === "android" ? Boolean(input.proguardMapping) : platform === "react-native" ? Boolean(input.sourceMap) : false,
        detail: platform === "ios"
          ? "Native frames require atos or dwarfdump with the matching dSYM and UUID."
          : platform === "react-native"
            ? "Hermes bytecode offsets require the exact source map from the same build."
            : platform === "flutter"
              ? "Use the --split-debug-info symbols from the same build."
              : "Provide the mapping artifact that matches this release."
      }
    ],
    notes
  };
}

export function detectPlatform(stack: string): CrashPlatform {
  if (/hermes|index\.bundle|react-native|RCT/i.test(stack)) return "react-native";
  if (/\bat\s+[\w.$<>]+\([^)]+\.(?:java|kt):\d+\)/.test(stack) || /android/i.test(stack)) return "android";
  if (/\.swift:\d+|\.m:\d+|0x[0-9a-f]+\s+.*\+\s+\d+/i.test(stack)) return "ios";
  if (/\.dart:\d+|flutter/i.test(stack)) return "flutter";
  return "unknown";
}

export function parseStackTrace(stack: string): StackFrame[] {
  const frames: StackFrame[] = [];
  for (const raw of stack.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    let functionName = "";
    let file: string | null = null;
    let lineNumber: number | null = null;
    let column: number | null = null;
    let address: string | null = null;
    let moduleName: string | null = null;

    const jsParenthesized = /^at\s+(.+?)\s+\((.+?):(\d+):(\d+)\)$/.exec(line);
    const jsBare = /^at\s+(.+?):(\d+):(\d+)$/.exec(line);
    const android = /^at\s+([\w.$<>]+)\(([^:()]+)(?::(\d+))?\)$/.exec(line);
    const ios = /^(?:\d+\s+)?([^\s]+)\s+(0x[0-9a-f]+)\s+(.+?)\s+\+\s+\d+(?:\s+\((.+?):(\d+)\))?$/i.exec(line);
    const flutter = /^#\d+\s+(.+?)\s+\((.+?\.dart):(\d+):(\d+)\)$/.exec(line);

    if (jsParenthesized) { functionName = jsParenthesized[1]; file = jsParenthesized[2]; lineNumber = Number(jsParenthesized[3]); column = Number(jsParenthesized[4]); }
    else if (jsBare) { functionName = "<anonymous>"; file = jsBare[1]; lineNumber = Number(jsBare[2]); column = Number(jsBare[3]); }
    else if (android) { functionName = android[1]; file = android[2]; lineNumber = android[3] ? Number(android[3]) : null; }
    else if (ios) { moduleName = ios[1]; address = ios[2]; functionName = ios[3]; file = ios[4] ?? null; lineNumber = ios[5] ? Number(ios[5]) : null; }
    else if (flutter) { functionName = flutter[1]; file = flutter[2]; lineNumber = Number(flutter[3]); column = Number(flutter[4]); }
    else continue;

    frames.push({
      index: frames.length,
      raw,
      functionName,
      file,
      line: lineNumber,
      column,
      address,
      moduleName,
      repositoryPath: null,
      resolved: false,
      confidence: 0,
      reason: "not resolved"
    });
  }
  return frames;
}

export function parseProguardMapping(mapping: string): { classes: Map<string, string>; methods: Map<string, string> } {
  const classes = new Map<string, string>();
  const methods = new Map<string, string>();
  let currentObfuscated = "";
  for (const raw of mapping.split("\n")) {
    const classMatch = /^(\S+)\s+->\s+(\S+):$/.exec(raw.trim());
    if (classMatch) {
      currentObfuscated = classMatch[2].replace(/:$/, "");
      classes.set(currentObfuscated, classMatch[1]);
      continue;
    }
    const methodMatch = /^\s+(?:[\d:]+:)?(?:[^()\s]+\s+)*([^()\s]+)\([^)]*\)(?::\d+)?\s+->\s+(\S+)$/.exec(raw);
    if (methodMatch && currentObfuscated) methods.set(`${currentObfuscated}.${methodMatch[2]}`, methodMatch[1]);
  }
  return { classes, methods };
}

function applyProguardMapping(frame: StackFrame, mapping: ReturnType<typeof parseProguardMapping>): StackFrame {
  const parts = frame.functionName.split(".");
  const method = parts.pop() ?? "";
  const obfuscatedClass = parts.join(".");
  const realClass = mapping.classes.get(obfuscatedClass);
  if (!realClass) return frame;
  const realMethod = mapping.methods.get(`${obfuscatedClass}.${method}`) ?? method;
  return { ...frame, functionName: `${realClass}.${realMethod}`, reason: "ProGuard class mapping applied" };
}

function resolveFrame(frame: StackFrame, repositoryFiles: string[]): StackFrame {
  const normalized = repositoryFiles.map((file) => file.replaceAll("\\", "/"));
  if (frame.file) {
    const candidate = frame.file.replaceAll("\\", "/").replace(/^\.\//, "");
    const exact = normalized.find((file) => file === candidate);
    const suffix = normalized.filter((file) => file.endsWith(`/${candidate}`) || file.endsWith(candidate));
    const matches = exact ? [exact] : suffix;
    if (matches.length === 1) return { ...frame, repositoryPath: matches[0], resolved: Boolean(frame.line), confidence: frame.line ? 0.96 : 0.7, reason: frame.line ? "source path and line resolved" : "source path resolved; line missing" };
    if (matches.length > 1) return { ...frame, reason: `ambiguous source match: ${matches.slice(0, 3).join(", ")}` };
  }
  const className = frame.functionName.split(".").at(-2) ?? "";
  if (className) {
    const candidates = normalized.filter((file) => new RegExp(`(?:^|/)${escapeRegex(className)}\\.(?:kt|java|swift|m|mm|ts|tsx|js|jsx|dart)$`).test(file));
    if (candidates.length === 1) return { ...frame, repositoryPath: candidates[0], resolved: false, confidence: 0.4, reason: "class-name hint only; line unknown" };
  }
  return frame;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
