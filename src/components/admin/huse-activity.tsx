import { Badge } from "@/components/ui/badge";

export interface HuseActivityItem { id: string; stage: string; status: string; attempts: number; updatedAt: string; lastError: string | null }

export function HuseActivity({ items }: { items: HuseActivityItem[] }) {
  return (
    <section className="panel rounded-lg p-4">
      <div className="flex items-center justify-between"><h2 className="text-[12px] font-medium text-ink">Huse activity</h2><Badge variant="outline">{items.length} recent jobs</Badge></div>
      <p className="mt-1 text-[10px] text-faint">Durable stage transitions for this tenant. Failed attempts retain their last error.</p>
      <div className="mt-3 overflow-auto">
        {items.length ? (
          <table className="w-full min-w-[560px] text-left text-[9px]">
            <thead className="text-faint"><tr><th className="py-1 font-medium">Stage</th><th className="py-1 font-medium">Status</th><th className="py-1 text-right font-medium">Attempts</th><th className="py-1 text-right font-medium">Updated</th><th className="py-1 font-medium">Error</th></tr></thead>
            <tbody>{items.map((item) => <tr key={item.id} className="border-t border-line/70"><td className="mono py-1.5 text-muted">{item.stage}</td><td className="py-1.5"><Badge variant={item.status === "succeeded" ? "green" : item.status === "dead" ? "red" : item.status === "running" ? "amber" : "outline"}>{item.status}</Badge></td><td className="mono py-1.5 text-right text-faint">{item.attempts}</td><td className="mono py-1.5 text-right text-faint">{new Date(item.updatedAt).toLocaleString()}</td><td className="max-w-[220px] truncate py-1.5 text-red" title={item.lastError ?? ""}>{item.lastError ?? ""}</td></tr>)}</tbody>
          </table>
        ) : <div className="rounded border border-line bg-[#0a0d12] px-3 py-2 text-[9px] text-faint">No Huse jobs recorded for this tenant.</div>}
      </div>
    </section>
  );
}
