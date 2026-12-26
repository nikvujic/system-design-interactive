import { checkDesign } from "@sdi/engine";
import { describe, expect, it } from "vitest";
import { PROBLEMS } from "./index";

/** Whether a problem's starting design passes its check once its NoSQL database has these settings. */
const passesWithStore = (id: string, settings: object) => {
  const problem = PROBLEMS.find((p) => p.id === id)!;
  const start = problem.startingDesign as Parameters<typeof checkDesign>[0];
  const nodes = start.nodes.map((node) => (node.type === "nosql_database" ? { ...node, ...settings } : node));
  return checkDesign(
    { ...start, nodes },
    {
      scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
      seeds: problem.seeds,
      targets: problem.targets,
    },
  ).passed;
};

describe("found-37-carts-that-survive", () => {
  // Two copies cannot lose one of a quorum; asking one copy reads old carts from the machine that returned;
  // waiting for all stops writes; and with less room, the machine that returns is too busy to catch up.
  it.each([
    ["two copies", { copies: 2, machines: 7 }],
    [
      "one copy asked for reads and writes",
      { copies: 3, machines: 7, readConsistency: "one", writeConsistency: "one" },
    ],
    ["writes that wait for all", { copies: 3, machines: 7, readConsistency: "one", writeConsistency: "all" }],
    ["no room to catch up", { copies: 3, machines: 5 }],
    ["more machines than the budget allows", { copies: 3, machines: 9 }],
  ])("is not passed with %s", (_, settings) => {
    expect(passesWithStore("found-37-carts-that-survive", settings)).toBe(false);
  });
});

describe("found-38-everyone-wants-one-product", () => {
  // The hot item stays on three machines; one copy asked without waiting for all writes reads old prices.
  it.each([
    ["as many machines as the budget allows", { machines: 7 }],
    ["reads that ask one copy, with writes left at a quorum", { readConsistency: "one" }],
    ["only as many machines as copies", { machines: 3, readConsistency: "one", writeConsistency: "all" }],
  ])("is not passed with %s", (_, settings) => {
    expect(passesWithStore("found-38-everyone-wants-one-product", settings)).toBe(false);
  });
});
