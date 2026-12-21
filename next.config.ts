import type { NextConfig } from "next";

const runtimeTraceExcludes = [
  "./.github/**/*",
  "./.repocausal/**/*",
  "./artifacts/**/*",
  "./benchmarks/**/*",
  "./deploy/**/*",
  "./dist/**/*",
  "./docs/**/*",
  "./extensions/**/*",
  "./playwright-report/**/*",
  "./scripts/**/*",
  "./test-results/**/*",
  "./tests/**/*",
  "./next-env.d.ts",
  "./pnpm-lock.yaml",
  "./pnpm-workspace.yaml",
  "./tsconfig.json",
  "./tsconfig.tsbuildinfo"
];

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingExcludes: {
    "/*": runtimeTraceExcludes,
    "next-server": runtimeTraceExcludes
  },
  outputFileTracingIncludes: {
    "/*": ["./node_modules/next/dist/compiled/next-server/*.runtime.prod.js"]
  },
  allowedDevOrigins: ["127.0.0.1"],
  turbopack: {
    root: process.cwd()
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "16mb"
    }
  }
};

export default nextConfig;
