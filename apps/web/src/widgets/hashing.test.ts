import { describe, expect, it } from "vitest";
import { assignModulo, assignRing, loadShares, movedShare, sampleKeys } from "./hashing";

const keys = sampleKeys(10_000);

describe("adding a server", () => {
  it("moves most keys with modulo hashing", () => {
    // A key stays only if hash mod 4 equals hash mod 5, which holds for about 1 key in 5.
    const moved = movedShare(assignModulo(keys, 4), assignModulo(keys, 5));
    expect(moved).toBeGreaterThan(0.75);
    expect(moved).toBeLessThan(0.85);
  });

  it("moves only the keys the new server takes over on a hash ring", () => {
    // The new server takes about a fifth of the ring from the others; every other key stays put.
    const before = assignRing(keys, 4, 100);
    const after = assignRing(keys, 5, 100);
    const moved = movedShare(before, after);
    expect(moved).toBeGreaterThan(0.15);
    expect(moved).toBeLessThan(0.25);
    // Every moved key moved to the new server, never between old ones.
    for (let i = 0; i < keys.length; i++) if (before[i] !== after[i]) expect(after[i]).toBe(4);
  });
});

describe("virtual nodes", () => {
  it("spread keys more evenly than one position per server", () => {
    const spread = (points: number) => {
      const shares = loadShares(assignRing(keys, 5, points), 5);
      return Math.max(...shares) / Math.min(...shares);
    };
    expect(spread(100)).toBeLessThan(spread(1));
    // With 100 positions each, no server holds more than about 1.5 times what another does.
    expect(spread(100)).toBeLessThan(1.5);
  });

  it("put every key on exactly one server", () => {
    const shares = loadShares(assignRing(keys, 5, 100), 5);
    expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });
});
