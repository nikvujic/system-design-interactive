import { describe, expect, it } from "vitest";
import { loadTwoPages, rowsRead } from "./pagination";

describe("loadTwoPages", () => {
  it("gives the same two pages either way when nothing changes", () => {
    expect(loadTwoPages("offset", "none").second).toEqual([15, 14, 13, 12, 11]);
    expect(loadTwoPages("cursor", "none").second).toEqual([15, 14, 13, 12, 11]);
  });

  it("repeats posts with an offset when new posts push the list down", () => {
    // Two new posts on top shift everything by two, so "skip 5" lands two posts earlier.
    const pages = loadTwoPages("offset", "newPosts");
    expect(pages.second).toEqual([17, 16, 15, 14, 13]);
    expect(pages.repeated).toEqual([17, 16]);
  });

  it("skips a post with an offset when a post on an earlier page is deleted", () => {
    const pages = loadTwoPages("offset", "deleted");
    expect(pages.second).toEqual([14, 13, 12, 11, 10]);
    expect(pages.skipped).toEqual([15]);
  });

  it("continues from the last post seen with a cursor, whatever changed", () => {
    for (const change of ["newPosts", "deleted"] as const) {
      const pages = loadTwoPages("cursor", change);
      expect(pages.second).toEqual([15, 14, 13, 12, 11]);
      expect(pages.repeated).toEqual([]);
      expect(pages.skipped).toEqual([]);
    }
  });
});

describe("rowsRead", () => {
  it("grows with the page number for an offset, and stays at one page for a cursor", () => {
    expect(rowsRead("offset", 1000)).toBe(5000);
    expect(rowsRead("cursor", 1000)).toBe(5);
  });
});
