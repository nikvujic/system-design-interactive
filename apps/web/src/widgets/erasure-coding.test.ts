import { describe, expect, it } from "vitest";
import { type SchemeId, storeObject } from "./erasure-coding";

const stopped = (...machines: number[]) => new Set(machines);

describe("an object of 24 MB kept on several machines", () => {
  it("takes three times its size as copies, and one and a half times as pieces", () => {
    const sizes = (["copies", "fourAndTwo", "eightAndFour"] as SchemeId[]).map((id) => {
      const { pieceMb, storedMb } = storeObject(id, stopped());
      return [pieceMb, storedMb];
    });
    expect(sizes).toEqual([
      [24, 72],
      [6, 36],
      [3, 36],
    ]);
  });

  it("is lost with the third copy", () => {
    expect(storeObject("copies", stopped(0, 1)).readable).toBe(true);
    expect(storeObject("copies", stopped(0, 1, 2)).readable).toBe(false);
  });

  it("comes back from any 4 of 6 pieces, computed ones included, and not from 3", () => {
    expect(storeObject("fourAndTwo", stopped(0, 1))).toMatchObject({ left: 4, readable: true });
    expect(storeObject("fourAndTwo", stopped(0, 5))).toMatchObject({ left: 4, readable: true });
    expect(storeObject("fourAndTwo", stopped(0, 1, 4))).toMatchObject({ left: 3, readable: false });
  });

  it("comes back with any 4 of 12 machines away, and not with 5", () => {
    expect(storeObject("eightAndFour", stopped(0, 3, 8, 11)).readable).toBe(true);
    expect(storeObject("eightAndFour", stopped(0, 3, 5, 8, 11)).readable).toBe(false);
  });

  it("does not mind stopped machines that hold nothing of it", () => {
    expect(storeObject("copies", stopped(3, 7, 11))).toMatchObject({ left: 3, readable: true });
  });
});
