import { describe, expect, it } from "vitest";
import { compareVersions, emptyCart, sync, writeOn } from "./version-vectors";

describe("compareVersions", () => {
  it("tells a newer version from concurrent ones", () => {
    expect(compareVersions({ A: 1, B: 0 }, { A: 1, B: 0 })).toBe("equal");
    expect(compareVersions({ A: 1, B: 0 }, { A: 2, B: 1 })).toBe("before");
    expect(compareVersions({ A: 2, B: 1 }, { A: 1, B: 0 })).toBe("after");
    expect(compareVersions({ A: 1, B: 0 }, { A: 0, B: 1 })).toBe("concurrent");
  });
});

describe("a cart on two replicas", () => {
  it("keeps both versions when writes on each replica did not see each other", () => {
    let cart = emptyCart();
    cart = writeOn(cart, "A", "book");
    cart = writeOn(cart, "B", "lamp");
    cart = sync(cart, "A", "B", false);
    expect(cart.B.map((v) => v.items)).toEqual([["lamp"], ["book"]]);
  });

  it("keeps only the later write with last write wins, losing the other item", () => {
    let cart = emptyCart();
    cart = writeOn(cart, "A", "book");
    cart = writeOn(cart, "B", "lamp");
    cart = sync(cart, "A", "B", true);
    expect(cart.B.map((v) => v.items)).toEqual([["lamp"]]);
  });

  it("replaces an older version with one that saw it", () => {
    let cart = emptyCart();
    cart = writeOn(cart, "A", "book");
    cart = sync(cart, "A", "B", false);
    cart = writeOn(cart, "B", "lamp"); // B has seen the book
    cart = sync(cart, "B", "A", false);
    expect(cart.A).toHaveLength(1);
    expect(cart.A[0]!.items).toEqual(["book", "lamp"]);
    expect(cart.A[0]!.vector).toEqual({ A: 1, B: 1 });
  });

  it("merges siblings when the next write on a replica reads them both", () => {
    let cart = emptyCart();
    cart = writeOn(cart, "A", "book");
    cart = writeOn(cart, "B", "lamp");
    cart = sync(cart, "A", "B", false);
    cart = writeOn(cart, "B", "mug");
    expect(cart.B).toHaveLength(1);
    expect(cart.B[0]!.items).toEqual(["lamp", "book", "mug"]);
    expect(cart.B[0]!.vector).toEqual({ A: 1, B: 2 });
  });
});
