// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { clampWidth, PANEL_WIDTH, useLayoutStore } from "./layout-store";

describe("clampWidth", () => {
  it("keeps a panel within its range and in whole pixels", () => {
    expect(clampWidth("left", 300.6)).toBe(301);
    expect(clampWidth("left", 50)).toBe(PANEL_WIDTH.left.min);
    expect(clampWidth("right", 5000)).toBe(PANEL_WIDTH.right.max);
  });
});

describe("theme", () => {
  /** The theme after saving `saved` on the device and visiting again. */
  const restored = async (saved: unknown) => {
    localStorage.setItem("sdi.layout", JSON.stringify({ state: saved, version: 0 }));
    await useLayoutStore.persist.rehydrate();
    return useLayoutStore.getState().theme;
  };

  it("is dark until another is chosen", async () => {
    localStorage.clear();
    await useLayoutStore.persist.rehydrate();
    expect(useLayoutStore.getState().theme).toBe("dark");
  });

  it("is saved on the device and restored on the next visit", async () => {
    useLayoutStore.getState().setTheme("light");
    const saved = JSON.parse(localStorage.getItem("sdi.layout") ?? "{}");
    expect(await restored(saved.state)).toBe("light");
  });

  it("falls back to dark when the saved value is not a theme", async () => {
    expect(await restored({ theme: "sepia" })).toBe("dark");
  });
});
