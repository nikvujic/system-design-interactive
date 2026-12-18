import { describe, expect, it } from "vitest";
import { buildIndex, search } from "./inverted-index";

describe("inverted index", () => {
  it("lists, for each word, the posts that contain it", () => {
    const index = buildIndex(["Long run", "A long day", "Run"]);
    expect(index.get("long")).toEqual([0, 1]);
    expect(index.get("run")).toEqual([0, 2]);
  });

  it("keeps the posts that have every word of the query", () => {
    expect(search("long run").matches).toEqual([0, 4]);
    expect(search("coffee").matches).toEqual([0, 1, 3]);
    expect(search("old phone").matches).toEqual([5]);
  });

  it("finds nothing for a word no post has", () => {
    expect(search("tea").matches).toEqual([]);
  });

  it("reads only the query words' lists, not every post", () => {
    const result = search("old phone");
    expect(result.indexReads).toBe(4);
    expect(result.scanReads).toBe(6);
  });
});
