export type CodeHostCapability = "draft-pull-request" | "inline-comment" | "check-run" | "labels";

export interface CodeHostDescriptor {
  id: string;
  label: string;
  capabilities: CodeHostCapability[];
}

export interface PullRequestPublication {
  kind: "pull-request";
  repository: string;
  base: string;
  head: string;
  title: string;
  body: string;
  draft?: boolean;
  labels?: string[];
}

export interface InlineCommentPublication {
  kind: "inline-comment";
  repository: string;
  pullNumber: number;
  commitId: string;
  path: string;
  line: number;
  body: string;
  position?: {
    baseSha: string;
    startSha: string;
    headSha: string;
  };
}

export interface CheckRunPublication {
  kind: "check-run";
  repository: string;
  headSha: string;
  name: string;
  conclusion: "success" | "failure" | "neutral";
  title: string;
  summary: string;
  detailsUrl?: string;
}

export type CodeHostPublication = PullRequestPublication | InlineCommentPublication | CheckRunPublication;

export interface PublicationResult {
  ok: boolean;
  kind: CodeHostPublication["kind"];
  provider: string;
  id: string | null;
  url: string | null;
  output: string;
  error: string | null;
}

export interface CodeHostAvailability {
  available: boolean;
  reason: string | null;
}

export interface CodeHost {
  descriptor: CodeHostDescriptor;
  availability(): Promise<CodeHostAvailability>;
  publish(publication: CodeHostPublication): Promise<PublicationResult>;
}
