// Deliberately uses only the JSON Schema keywords documented by SubQ for
// structured outputs. Keep every property required and close every object.
const string = { type: "string" } as const;
const number01 = { type: "number" } as const;
const positiveInteger = { type: "integer" } as const;
const nonnegativeInteger = { type: "integer" } as const;

const evidenceKind = { type: "string", enum: ["source", "config", "test", "documentation", "schema", "dependency"] } as const;
const nodeKind = { type: "string", enum: ["symptom", "mechanism", "root-cause", "contributor", "evidence", "repair"] } as const;
const edgeRelation = { type: "string", enum: ["causes", "enables", "correlates", "contradicts", "repairs"] } as const;
const hypothesisStatus = { type: "string", enum: ["supported", "rejected", "open"] } as const;
const risk = { type: "string", enum: ["low", "medium", "high"] } as const;

const evidence = {
  type: "object",
  properties: {
    id: string,
    filePath: string,
    startLine: positiveInteger,
    endLine: positiveInteger,
    kind: evidenceKind,
    claim: string,
    relevance: number01
  },
  required: ["id", "filePath", "startLine", "endLine", "kind", "claim", "relevance"],
  additionalProperties: false
} as const;

const causalNode = {
  type: "object",
  properties: {
    id: string,
    label: string,
    kind: nodeKind,
    summary: string,
    filePath: string,
    startLine: nonnegativeInteger,
    confidence: number01
  },
  required: ["id", "label", "kind", "summary", "filePath", "startLine", "confidence"],
  additionalProperties: false
} as const;

const causalEdge = {
  type: "object",
  properties: {
    id: string,
    source: string,
    target: string,
    relation: edgeRelation,
    rationale: string
  },
  required: ["id", "source", "target", "relation", "rationale"],
  additionalProperties: false
} as const;

const hypothesis = {
  type: "object",
  properties: {
    id: string,
    statement: string,
    confidence: number01,
    status: hypothesisStatus,
    supportingEvidenceIds: { type: "array", items: string },
    falsificationCheck: string,
    result: string
  },
  required: ["id", "statement", "confidence", "status", "supportingEvidenceIds", "falsificationCheck", "result"],
  additionalProperties: false
} as const;

const regressionTest = {
  type: "object",
  properties: {
    name: string,
    filePath: string,
    rationale: string
  },
  required: ["name", "filePath", "rationale"],
  additionalProperties: false
} as const;

export const MODEL_ANALYSIS_JSON_SCHEMA = {
  type: "object",
  properties: {
    summary: string,
    rootCause: {
      type: "object",
      properties: {
        title: string,
        explanation: string,
        confidence: number01,
        filePath: string,
        startLine: positiveInteger,
        endLine: positiveInteger
      },
      required: ["title", "explanation", "confidence", "filePath", "startLine", "endLine"],
      additionalProperties: false
    },
    causalChain: {
      type: "object",
      properties: {
        nodes: { type: "array", items: causalNode },
        edges: { type: "array", items: causalEdge }
      },
      required: ["nodes", "edges"],
      additionalProperties: false
    },
    evidence: { type: "array", items: evidence },
    hypotheses: { type: "array", items: hypothesis },
    patch: {
      type: "object",
      properties: {
        summary: string,
        diff: string,
        touchedFiles: { type: "array", items: string },
        risk,
        rationale: string
      },
      required: ["summary", "diff", "touchedFiles", "risk", "rationale"],
      additionalProperties: false
    },
    testPatch: {
      type: "object",
      properties: {
        summary: string,
        diff: string,
        touchedFiles: { type: "array", items: string },
        risk,
        rationale: string
      },
      required: ["summary", "diff", "touchedFiles", "risk", "rationale"],
      additionalProperties: false
    },
    regressionTests: { type: "array", items: regressionTest },
    unknowns: { type: "array", items: string }
  },
  required: ["summary", "rootCause", "causalChain", "evidence", "hypotheses", "patch", "testPatch", "regressionTests", "unknowns"],
  additionalProperties: false
} as const;
