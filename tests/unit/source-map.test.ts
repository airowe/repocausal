import { describe, expect, it } from "vitest";
import { resolveSourceMap } from "@/lib/mobile/source-map";
import { symbolicateCrash } from "@/lib/mobile/symbolicate";

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function vlq(value: number): string {
  let v = value < 0 ? ((-value) << 1) | 1 : value << 1;
  let out = "";
  do {
    let digit = v & 31;
    v >>>= 5;
    if (v > 0) digit |= 32;
    out += BASE64[digit];
  } while (v > 0);
  return out;
}
const map = JSON.stringify({ version: 3, sources: ["src/app.ts"], names: [], mappings: `;${vlq(5)}${vlq(0)}${vlq(9)}${vlq(2)}` });

describe("Hermes source maps", () => {
  it("resolves a generated line and column to original source", () => {
    expect(resolveSourceMap(map, 2, 5)).toEqual({ source: "src/app.ts", line: 10, column: 2, name: null });
    expect(resolveSourceMap(map, 1, 5)).toBeNull();
  });

  it("uses the source map before repository frame resolution", () => {
    const result = symbolicateCrash({ stack: "at render (index.bundle:2:5)", repositoryFiles: ["src/app.ts"], platform: "react-native", sourceMap: map });
    expect(result.frames[0]).toMatchObject({ file: "src/app.ts", line: 10, repositoryPath: "src/app.ts", resolved: true });
    expect(result.requirements[0].present).toBe(true);
    expect(result.notes.join(" ")).toContain("resolved 1 frame");
  });
});
