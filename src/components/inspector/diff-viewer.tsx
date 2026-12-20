import { cn } from "@/lib/utils";

interface DiffRow {
  line: string;
  oldNumber: number | null;
  newNumber: number | null;
  kind: "header" | "add" | "remove" | "context";
}

export function DiffViewer({ diff, className }: { diff: string; className?: string }) {
  const rows = buildRows(diff);
  return (
    <div role="region" aria-label="Proposed patch diff" tabIndex={0} className={cn("overflow-auto rounded-md border border-line bg-[#080b0f]", className)}>
      <div className="sticky top-0 z-10 flex h-9 items-center justify-between border-b border-line bg-panel px-3">
        <span className="mono text-[11px] text-muted">proposed.patch</span>
        <span className="mono text-[10px] text-faint">{rows.filter((row) => row.kind === "add" || row.kind === "remove").length} changed lines</span>
      </div>
      <pre className="mono min-w-max py-2 text-[12px] leading-5">
        {rows.map((row, index) => (
          <div
            key={index}
            className={cn(
              "grid grid-cols-[44px_44px_minmax(0,1fr)] border-l-2 border-transparent",
              row.kind === "add" && "border-green bg-green/[0.08]",
              row.kind === "remove" && "border-red bg-red/[0.08]",
              row.kind === "header" && "bg-white/[0.025] text-faint"
            )}
          >
            <span className="select-none pr-2 text-right text-[10px] text-faint">{row.oldNumber ?? ""}</span>
            <span className="select-none pr-2 text-right text-[10px] text-faint">{row.newNumber ?? ""}</span>
            <span className={cn("whitespace-pre pr-5 text-[#c7ced9]", row.kind === "add" && "text-green", row.kind === "remove" && "text-red", row.kind === "header" && "text-faint")}>{row.line || " "}</span>
          </div>
        ))}
      </pre>
    </div>
  );
}

function buildRows(diff: string): DiffRow[] {
  const rows: DiffRow[] = [];
  let oldLine = 0;
  let newLine = 0;
  for (const line of diff.split("\n")) {
    const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      rows.push({ line, oldNumber: null, newNumber: null, kind: "header" });
      continue;
    }
    if (line.startsWith("diff ") || line.startsWith("---") || line.startsWith("+++") || line.startsWith("index ")) {
      rows.push({ line, oldNumber: null, newNumber: null, kind: "header" });
      continue;
    }
    if (line.startsWith("+")) {
      rows.push({ line, oldNumber: null, newNumber: newLine++, kind: "add" });
      continue;
    }
    if (line.startsWith("-")) {
      rows.push({ line, oldNumber: oldLine++, newNumber: null, kind: "remove" });
      continue;
    }
    rows.push({ line, oldNumber: oldLine++, newNumber: newLine++, kind: "context" });
  }
  return rows;
}
