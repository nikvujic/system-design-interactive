import { describe, expect, it } from "vitest";
import { compact, emptyLsm, type LsmTree, read, write } from "./lsm";

const writeAll = (tree: LsmTree, entries: [string, number][]) =>
  entries.reduce((t, [key, value]) => write(t, key, value), tree);

describe("LSM tree", () => {
  it("keeps writes in memory until the memory table is full, then writes it out as one sorted file", () => {
    const tree = writeAll(emptyLsm(3), [
      ["c", 1],
      ["a", 1],
    ]);
    expect(tree.files).toEqual([]);
    const flushed = write(tree, "b", 1);
    expect(flushed.memory).toEqual([]);
    expect(flushed.files).toEqual([
      [
        ["a", 1],
        ["b", 1],
        ["c", 1],
      ],
    ]);
  });

  it("reads the newest value, checking memory first and then files from newest to oldest", () => {
    const tree = writeAll(emptyLsm(2), [
      ["a", 1],
      ["b", 1], // first file: a1 b1
      ["a", 2],
      ["c", 1], // second file: a2 c1
      ["d", 1], // in memory
    ]);
    expect(read(tree, "a", false)).toEqual({ value: 2, checked: ["memory", 0] });
    expect(read(tree, "b", false)).toEqual({ value: 1, checked: ["memory", 0, 1] });
    expect(read(tree, "d", false)).toEqual({ value: 1, checked: ["memory"] });
  });

  it("checks every file for a key that was never written, unless filters rule files out", () => {
    const tree = writeAll(emptyLsm(2), [
      ["a", 1],
      ["b", 1],
      ["c", 1],
      ["d", 1],
    ]);
    expect(read(tree, "z", false)).toEqual({ value: undefined, checked: ["memory", 0, 1] });
    expect(read(tree, "z", true)).toEqual({ value: undefined, checked: ["memory"] });
  });

  it("merges every file into one on compaction, keeping only the newest value of each key", () => {
    const tree = compact(
      writeAll(emptyLsm(2), [
        ["a", 1],
        ["b", 1],
        ["a", 2],
        ["c", 1],
      ]),
    );
    expect(tree.files).toEqual([
      [
        ["a", 2],
        ["b", 1],
        ["c", 1],
      ],
    ]);
    expect(read(tree, "b", false).checked).toEqual(["memory", 0]);
  });

  it("counts entries written to disk, so rewriting during compaction shows as extra disk writes", () => {
    const flushedOnly = writeAll(emptyLsm(2), [
      ["a", 1],
      ["b", 1],
      ["a", 2],
      ["c", 1],
    ]);
    expect(flushedOnly.writes).toBe(4);
    expect(flushedOnly.diskWrites).toBe(4);
    expect(compact(flushedOnly).diskWrites).toBe(4 + 3);
  });
});
