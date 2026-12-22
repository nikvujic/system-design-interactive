import type { Node, SharedRun } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { twoServers } from "../examples";
import { designAt, momentsOf } from "./moments";

const api = twoServers.nodes.find((node) => node.id === "api-1")!;
const run: SharedRun = {
  version: 1,
  design: twoServers,
  seed: 1,
  changes: [
    // One drag of the slider, then another later.
    { type: "traffic", at: 2_000_000, node: "users", requestsPerSecond: 3000 },
    { type: "traffic", at: 2_100_000, node: "users", requestsPerSecond: 4000 },
    { type: "traffic", at: 2_200_000, node: "users", requestsPerSecond: 5000 },
    { type: "traffic", at: 9_000_000, node: "users", requestsPerSecond: 1000 },
    { type: "outage", at: 10_000_000, node: "api-1", down: true },
    { type: "outage", at: 12_000_000, node: "api-1", down: false },
    { type: "slowdown", at: 13_000_000, node: "api-2", factor: 10 },
    { type: "settings", at: 14_000_000, nodes: [{ ...api, cores: 8 } as Node] },
  ],
};

describe("momentsOf", () => {
  it("tells what happens in plain words, a drag of a slider as one moment", () => {
    expect(momentsOf(run)).toEqual([
      { seconds: 2, text: "users: 5,000 requests a second" },
      { seconds: 9, text: "users: 1,000 requests a second" },
      { seconds: 10, text: "api-1 goes down" },
      { seconds: 12, text: "api-1 is back" },
      { seconds: 13, text: "api-2 takes 10 times as long" },
      { seconds: 14, text: "api-1: cores 4 → 8" },
    ]);
  });
});

describe("designAt", () => {
  it("has the settings of that moment", () => {
    const cores = (seconds: number) =>
      designAt(run, seconds).nodes.find((node) => node.id === "api-1") as { cores: number };
    expect(cores(13.9).cores).toBe(4);
    expect(cores(14).cores).toBe(8);
  });
});
