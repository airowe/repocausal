import { redirect } from "next/navigation";
import { CausehoundWorkspace } from "@/components/workspace/causehound-workspace";
import { getSession } from "@/lib/auth/server";
import { loadDemoDataset } from "@/lib/demo/load-demo-data";
import { getIncidentStore } from "@/lib/intake/store-factory";
import type { StoredIncident } from "@/lib/intake/types";
import type { ReplayLinkState } from "@/lib/demo/types";

export const dynamic = "force-dynamic";

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const intakeId = single(params.intake);
  let initialIntake: StoredIncident | null = null;
  if (intakeId) {
    const session = await getSession();
    if (!session) {
      const requested = `/?intake=${encodeURIComponent(intakeId)}`;
      redirect(`/login?next=${encodeURIComponent(requested)}`);
    }
    initialIntake = await (await getIncidentStore(session.tenant)).get(intakeId, session.tenant);
  }
  const dataset = await loadDemoDataset();
  const initialState: ReplayLinkState = {
    caseId: single(params.case),
    tab: single(params.tab),
    evidenceId: single(params.evidence)
  };
  return <CausehoundWorkspace dataset={dataset} initialState={initialState} initialIntake={initialIntake} />;
}

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
