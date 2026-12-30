import { describe, expect, it } from "vitest";
import { snapshot } from "../src/snapshot";
import type { DeviceScreen } from "../src/device";

function wrappedFocusedScreen(proven: boolean): DeviceScreen {
  return {
    extraDeviceCalls: 0,
    hiddenFocusedInput: {
      id: "password-input",
      parentId: "password-field",
      type: "SecureTextField",
      label: "Password",
      proven
    },
    nodes: [
      { id: "app", parentId: null, type: "Application", label: "Demo" },
      { id: "password-field", parentId: "app", type: "Other", label: "Password", focused: true },
      { id: "email", parentId: "app", type: "TextField", label: "Email", focused: false, editable: true }
    ]
  };
}

describe("snapshot recovery", () => {
  it("shows a proven hidden focused input once under its parent", () => {
    const result = snapshot(wrappedFocusedScreen(true));
    const matches = result.nodes.filter((node) => node.id === "password-input");
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ parentId: "password-field", focused: true });
    expect(result.nodes.filter((node) => node.focused)).toHaveLength(1);
    expect(result.extraDeviceCalls).toBeGreaterThan(0);
    expect(result.extraDeviceCalls).toBeLessThanOrEqual(8);
  });

  it("does not invent an unproven hidden input", () => {
    const result = snapshot(wrappedFocusedScreen(false));
    expect(result.nodes.some((node) => node.id === "password-input")).toBe(false);
    expect(result.extraDeviceCalls).toBe(0);
  });

  it("leaves a normal focused field unchanged and makes no extra device calls", () => {
    const screen: DeviceScreen = {
      extraDeviceCalls: 0,
      hiddenFocusedInput: null,
      nodes: [
        { id: "app", parentId: null, type: "Application", label: "Demo" },
        { id: "email", parentId: "app", type: "TextField", label: "Email", focused: true, editable: true }
      ]
    };
    const result = snapshot(screen);
    expect(result.nodes.find((node) => node.id === "email")).toMatchObject({ focused: true, parentId: "app" });
    expect(result.extraDeviceCalls).toBe(0);
  });

  it("still promotes an unfocused row title", () => {
    const result = snapshot({
      extraDeviceCalls: 0,
      hiddenFocusedInput: null,
      nodes: [
        { id: "app", parentId: null, type: "Application", label: "Demo" },
        { id: "row", parentId: "app", type: "Cell", label: "" },
        { id: "title", parentId: "row", type: "StaticText", label: "Book Club" }
      ]
    });
    expect(result.nodes.find((node) => node.id === "row")?.label).toBe("Book Club");
    expect(result.nodes.some((node) => node.id === "title")).toBe(false);
  });
});
