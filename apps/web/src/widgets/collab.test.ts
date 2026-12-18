import { describe, expect, it } from "vitest";
import { edit, SCENARIOS } from "./collab";

const scenario = (id: string) => SCENARIOS.find((s) => s.id === id)!;

describe("concurrent edits", () => {
  it("leaves the two copies different when edits are applied as sent", () => {
    expect(edit(scenario("differentPlaces"), false)).toMatchObject({
      ana: "the cats",
      ben: "thes cat",
      converged: false,
    });
    expect(edit(scenario("deleteBefore"), false).converged).toBe(false);
  });

  it("brings both copies to the same text with transformation", () => {
    expect(edit(scenario("differentPlaces"), true)).toMatchObject({ ana: "the cats", ben: "the cats" });
    expect(edit(scenario("samePlace"), true)).toMatchObject({ ana: "big fat cat", ben: "big fat cat" });
    expect(edit(scenario("deleteBefore"), true)).toMatchObject({ ana: "the cats sat", ben: "the cats sat" });
  });

  it("orders text typed at the same place differently on each side without transformation", () => {
    expect(edit(scenario("samePlace"), false)).toMatchObject({ ana: "fat big cat", ben: "big fat cat" });
  });
});
