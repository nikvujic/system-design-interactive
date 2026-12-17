import { describe, expect, it } from "vitest";
import { EXPECTED_BALANCE, interleave } from "./lost-update";

const finalBalance = (protection: Parameters<typeof interleave>[0]) => interleave(protection).at(-1)!.stored;

describe("interleave", () => {
  it("loses an update when both transactions read before either writes", () => {
    // 100 + 50 + 20 should be 170; without protection the later write is based on the stale 100.
    expect(EXPECTED_BALANCE).toBe(170);
    expect(finalBalance("none")).toBe(120);
  });

  it("keeps both updates under every protection", () => {
    for (const protection of ["atomic", "lock", "version"] as const)
      expect(finalBalance(protection)).toBe(170);
  });

  it("makes the second transaction wait under a lock, and retry under a version check", () => {
    expect(interleave("lock").some((e) => e.by === "B" && e.action.includes("waits"))).toBe(true);
    expect(interleave("version").some((e) => e.by === "B" && e.action.includes("refused"))).toBe(true);
  });
});
