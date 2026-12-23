// Deliberately uses only the JSON Schema keywords documented by SubQ for
// structured outputs. Keep every property required and close every object.
const string = { type: "string" } as const;
const boolean = { type: "boolean" } as const;
const positiveInteger = { type: "integer" } as const;
const certainty = { type: "string", enum: ["confirmed", "likely", "unverified"] } as const;

const evidence = {
  type: "object",
  properties: {
    filePath: string,
    startLine: positiveInteger,
    endLine: positiveInteger,
    quote: string
  },
  required: ["filePath", "startLine", "endLine", "quote"],
  additionalProperties: false
} as const;

const finding = {
  type: "object",
  properties: {
    id: string,
    title: string,
    detail: string,
    certainty,
    notFound: boolean,
    howToCheck: string,
    evidence: { type: "array", items: evidence }
  },
  required: ["id", "title", "detail", "certainty", "notFound", "howToCheck", "evidence"],
  additionalProperties: false
} as const;

const section = {
  type: "object",
  properties: {
    summary: string,
    findings: { type: "array", items: finding }
  },
  required: ["summary", "findings"],
  additionalProperties: false
} as const;

const question = {
  type: "object",
  properties: {
    question: string,
    answer: string,
    certainty,
    evidence: { type: "array", items: evidence }
  },
  required: ["question", "answer", "certainty", "evidence"],
  additionalProperties: false
} as const;

export const MODEL_DIRECTORY_REPORT_JSON_SCHEMA = {
  type: "object",
  properties: {
    summary: string,
    questions: { type: "array", items: question },
    sections: {
      type: "object",
      properties: {
        inventory: section,
        architecture: section,
        behavior: section,
        data: section,
        operations: section,
        quality: section,
        security: section,
        documentation: section,
        dependencies: section,
        gaps: section
      },
      required: [
        "inventory",
        "architecture",
        "behavior",
        "data",
        "operations",
        "quality",
        "security",
        "documentation",
        "dependencies",
        "gaps"
      ],
      additionalProperties: false
    }
  },
  required: ["summary", "questions", "sections"],
  additionalProperties: false
} as const;
