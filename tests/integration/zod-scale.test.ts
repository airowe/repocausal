import { it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import { z } from "zod";

it("reproduces the seeded Zod quantifier error and checks the upstream behavior", async () => {
  const source = await readFile("node_modules/zod/src/v4/core/regexes.ts","utf8");
  expect(source).toContain('return new RegExp(`^[a-zA-Z0-9_-]{${length}}$`);');
  const length = 8;
  const seeded = new RegExp(`^[a-zA-Z0-9_-]{${length + 1}}$`);
  const upstream = z.nanoid({length});
  expect(seeded.test("abcd1234")).toBe(false);
  expect(seeded.test("abcd12345")).toBe(true);
  expect(upstream.safeParse("abcd1234").success).toBe(true);
  expect(upstream.safeParse("abcd12345").success).toBe(false);
});
