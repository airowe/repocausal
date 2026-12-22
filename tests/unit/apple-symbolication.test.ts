import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { symbolicateAppleAddresses } from "@/lib/mobile/apple-symbolication";
import type { CommandResult, CommandRunner } from "@/lib/execution/types";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

class FakeRunner implements CommandRunner {
  calls: string[][] = [];
  constructor(private readonly result: Partial<CommandResult>) {}
  async run(_executable: string, args: string[]): Promise<CommandResult> {
    this.calls.push(args);
    return { exitCode: this.result.exitCode ?? 0, stdout: this.result.stdout ?? "", stderr: this.result.stderr ?? "", durationMs: 3 };
  }
}

describe("Apple symbolication", () => {
  it("runs atos with an argv array and parses source locations", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-atos-"));
    tempDirs.push(root);
    const binary = path.join(root, "Checkout");
    await fs.writeFile(binary, "binary");
    const runner = new FakeRunner({ stdout: "CheckoutView.render (in Checkout) (CheckoutView.swift:88)\n-[Cart update] (in Checkout) + 12 (Cart.swift:42)\n" });
    const symbols = await symbolicateAppleAddresses({ binaryPath: binary, architecture: "arm64", loadAddress: "0x100000000", addresses: ["0x100001234", "0x100005678"], runner });
    expect(runner.calls[0]).toEqual(["-o", await fs.realpath(binary), "-arch", "arm64", "-l", "0x100000000", "0x100001234", "0x100005678"]);
    expect(symbols).toEqual([
      { address: "0x100001234", symbol: "CheckoutView.render", file: "CheckoutView.swift", line: 88 },
      { address: "0x100005678", symbol: "-[Cart update]", file: "Cart.swift", line: 42 }
    ]);
  });

  it("rejects malformed addresses, architectures and failed atos runs", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-atos-"));
    tempDirs.push(root);
    const binary = path.join(root, "Checkout");
    await fs.writeFile(binary, "binary");
    await expect(symbolicateAppleAddresses({ binaryPath: binary, architecture: "mips", loadAddress: "0x1", addresses: ["0x2"] })).rejects.toThrow("architecture");
    await expect(symbolicateAppleAddresses({ binaryPath: binary, architecture: "arm64", loadAddress: "nope", addresses: ["0x2"] })).rejects.toThrow("Load address");
    await expect(symbolicateAppleAddresses({ binaryPath: binary, architecture: "arm64", loadAddress: "0x1", addresses: ["0x2"], runner: new FakeRunner({ exitCode: 1, stderr: "bad binary" }) })).rejects.toThrow("atos failed");
  });
});
