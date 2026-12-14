import { describe, expect, it } from "vitest";
import { getUserResponse } from "../src/api/user-controller";
import type { Database } from "../src/db/schema";

describe("user schema contract", () => {
  it("reads the post-migration contact_email column through the API", () => {
    const db: Database = {
      users: [{ id: "u-1", contact_email: "ada@example.com", display_name: "Ada" }]
    };
    expect(getUserResponse(db, "u-1")).toEqual({ email: "ada@example.com" });
  });
});
