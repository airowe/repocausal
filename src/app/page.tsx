import { RepoCausalWorkspace } from "@/components/workspace/repocausal-workspace";
import { loadDemoDataset } from "@/lib/demo/load-demo-data";
import { IncidentInbox } from "@/lib/intake/store";
import type { ReplayLinkState } from "@/lib/demo/types";

export const dynamic = "force-dynamic";

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [dataset, params] = await Promise.all([loadDemoDataset(), searchParams]);
  const intakeId = single(params.intake);
  const initialIntake = intakeId ? await new IncidentInbox().get(intakeId) : null;
  const initialState: ReplayLinkState = {
    caseId: single(params.case),
    tab: single(params.tab),
    evidenceId: single(params.evidence)
  };
  return <RepoCausalWorkspace dataset={dataset} initialState={initialState} initialIntake={initialIntake} />;
}

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
