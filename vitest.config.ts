import { defineConfig } from "vitest/config";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const testMemoryDir = path.join(os.tmpdir(), `causehound-vitest-memory-${process.pid}`);
if (!process.env.CAUSEHOUND_MEMORY_FILE) process.env.CAUSEHOUND_MEMORY_FILE = path.join(testMemoryDir, "causal-memory.json");
if (!process.env.CAUSEHOUND_OPERATOR_MEMORY_FILE) process.env.CAUSEHOUND_OPERATOR_MEMORY_FILE = path.join(testMemoryDir, "operator-memory.json");

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(fileURLToPath(new URL(".", import.meta.url)), "src")
    }
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: ["src/lib/**/*.ts", "src/app/api/**/route.ts"],
      thresholds: {
        statements: 88,
        branches: 75,
        functions: 91,
        lines: 95
      }
    }
  }
});
