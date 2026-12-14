import { beforeEach, describe, expect, it } from "vitest";
import { userStore } from "../src/store/user-store";
import { getUser, updateUser } from "../src/services/user-service";

describe("user service cache coherence", () => {
  beforeEach(() => {
    userStore.seed({ id: "u-1", email: "old@example.com", displayName: "Ada" });
  });

  it("does not return a stale cached user after a mutation", () => {
    expect(getUser("u-1")?.email).toBe("old@example.com");
    const updated = updateUser("u-1", { email: "new@example.com" });
    expect(updated?.email).toBe("new@example.com");
    expect(getUser("u-1")?.email).toBe("new@example.com");
  });
});
