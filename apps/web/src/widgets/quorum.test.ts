import { describe, expect, it } from "vitest";
import { quorum } from "./quorum";

describe("quorum", () => {
  it("guarantees overlap when reads and writes together ask more replicas than there are", () => {
    // N = 3, W = 2, R = 2: any 2 and any 2 of 3 share at least 1, and one replica can be down.
    expect(quorum(3, 2, 2)).toEqual({
      overlap: 1,
      readsSeeLatestWrite: true,
      writesSurvive: 1,
      readsSurvive: 1,
    });
  });

  it("lets a read miss the latest write when R + W is not above N", () => {
    // N = 3, W = 1, R = 1: the write may land on one replica and the read ask another.
    expect(quorum(3, 1, 1)).toMatchObject({ overlap: 0, readsSeeLatestWrite: false });
    expect(quorum(4, 2, 2)).toMatchObject({ overlap: 0, readsSeeLatestWrite: false });
  });

  it("trades availability between reads and writes", () => {
    // N = 5, W = 5, R = 1: reads see every write, but a single down replica stops all writes.
    expect(quorum(5, 5, 1)).toEqual({
      overlap: 1,
      readsSeeLatestWrite: true,
      writesSurvive: 0,
      readsSurvive: 4,
    });
  });
});
