import { describe, expect, it } from "vitest";
import { parseSharedRun } from "./shared-run";

const design = {
  schemaVersion: 2,
  nodes: [
    { id: "users", type: "clients", requestsPerSecond: 100, writeShare: 0 },
    { id: "api", type: "server", cores: 1, queueCapacity: 10, serviceTime: { kind: "constant", ms: 2 } },
    { id: "lb", type: "load_balancer" },
  ],
  edges: [
    { from: "users", to: "lb" },
    { from: "lb", to: "api" },
  ],
};
const errorsOf = (changes: unknown[]) => {
  const result = parseSharedRun({ version: 1, design, seed: 1, changes });
  return result.ok ? [] : result.errors;
};

describe("parseSharedRun", () => {
  it("accepts a design alone, and one with changes in time order", () => {
    expect(parseSharedRun({ version: 1, design, seed: 1 })).toMatchObject({ ok: true, run: { changes: [] } });
    expect(
      errorsOf([
        { type: "traffic", at: 1_000_000, node: "users", requestsPerSecond: 500 },
        { type: "outage", at: 2_000_000, node: "api", down: true },
        { type: "slowdown", at: 2_000_000, node: "api", factor: 10 },
        { type: "settings", at: 3_000_000, nodes: [{ ...design.nodes[1], cores: 4 }] },
      ]),
    ).toEqual([]);
  });

  it("refuses changes out of order, or to something that cannot change that way", () => {
    expect(
      errorsOf([
        { type: "outage", at: 5, node: "api", down: true },
        { type: "outage", at: 4, node: "api", down: false },
      ]),
    ).toEqual(["changes[1]: Changes must be listed in time order"]);
    expect(errorsOf([{ type: "outage", at: 5, node: "lb", down: true }])).toHaveLength(1);
    expect(errorsOf([{ type: "traffic", at: 5, node: "api", requestsPerSecond: 5 }])).toHaveLength(1);
    expect(errorsOf([{ type: "settings", at: 5, nodes: [{ ...design.nodes[1], id: "new" }] }])).toHaveLength(
      1,
    );
    expect(errorsOf([{ type: "outage", at: 0.5, node: "api", down: true }])).toHaveLength(1);
  });

  it("refuses anything that is not a run", () => {
    expect(parseSharedRun("text").ok).toBe(false);
    expect(parseSharedRun({ version: 2, design, seed: 1 }).ok).toBe(false);
  });
});
