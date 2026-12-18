import { describe, expect, it } from "vitest";
import { replicate, staleFollowers } from "./replica-lag";

// The leader commits in 2 ms; one follower is 10 ms behind, the other 60 ms.
const LAGS = [10, 60];

describe("replicate", () => {
  it("confirms an asynchronous write as soon as the leader has it", () => {
    expect(replicate("async", LAGS, 2)).toEqual({ confirmedAtMs: 2, appliedAtMs: [12, 62] });
  });

  it("waits for the first follower with semi-synchronous replication", () => {
    expect(replicate("semiSync", LAGS, 2).confirmedAtMs).toBe(12);
  });

  it("waits for every follower with synchronous replication", () => {
    expect(replicate("sync", LAGS, 2).confirmedAtMs).toBe(62);
  });
});

describe("staleFollowers", () => {
  it("lists the followers that have not applied the write when a read arrives", () => {
    const write = replicate("async", LAGS, 2);
    expect(staleFollowers(write, 0)).toEqual([0, 1]);
    expect(staleFollowers(write, 20)).toEqual([1]);
    expect(staleFollowers(write, 100)).toEqual([]);
  });

  it("finds none after a synchronous write, however soon the read comes", () => {
    expect(staleFollowers(replicate("sync", LAGS, 2), 0)).toEqual([]);
  });
});
