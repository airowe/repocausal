import { RepoCausalWorkspace } from "@/components/workspace/repocausal-workspace";
import { loadDemoDataset } from "@/lib/demo/load-demo-data";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const dataset = await loadDemoDataset();
  return <RepoCausalWorkspace dataset={dataset} />;
}
