import type { NextConfig } from "next";

const runtimeTraceExcludes = [
  "./.github/**/*",
  "./.causehound/**/*",
  "./artifacts/**/*",
  "./benchmarks/**/*",
  "./deploy/**/*",
  "./dist/**/*",
  "./docs/**/*",
  "./extensions/**/*",
  "./marketing/**/*",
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

// `pg` is loaded dynamically and its pnpm-linked dependencies (especially pg-protocol) are not fully traced.
const postgresRuntimeIncludes = [
  "./node_modules/.pnpm/pg@*/node_modules/pg/**/*",
  "./node_modules/.pnpm/pg-pool@*/node_modules/pg-pool/**/*",
  "./node_modules/.pnpm/pg-protocol@*/node_modules/pg-protocol/**/*",
  "./node_modules/.pnpm/pg-types@*/node_modules/pg-types/**/*",
  "./node_modules/.pnpm/pg-connection-string@*/node_modules/pg-connection-string/**/*",
  "./node_modules/.pnpm/pg-int8@*/node_modules/pg-int8/**/*",
  "./node_modules/.pnpm/pgpass@*/node_modules/pgpass/**/*",
  "./node_modules/.pnpm/pg-cloudflare@*/node_modules/pg-cloudflare/**/*",
  "./node_modules/.pnpm/postgres-array@*/node_modules/postgres-array/**/*",
  "./node_modules/.pnpm/postgres-bytea@*/node_modules/postgres-bytea/**/*",
  "./node_modules/.pnpm/postgres-date@*/node_modules/postgres-date/**/*",
  "./node_modules/.pnpm/postgres-interval@*/node_modules/postgres-interval/**/*",
  "./node_modules/.pnpm/xtend@*/node_modules/xtend/**/*",
  "./node_modules/.pnpm/split2@*/node_modules/split2/**/*"
];

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingExcludes: {
    "/*": runtimeTraceExcludes,
    "next-server": runtimeTraceExcludes
  },
  outputFileTracingIncludes: {
    "/*": ["./node_modules/next/dist/compiled/next-server/*.runtime.prod.js", ...postgresRuntimeIncludes]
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
