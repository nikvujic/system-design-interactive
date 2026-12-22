import { checkDesign } from "@sdi/engine";
import { type Design, parseDesign, problemPhase, ruleViolations, workSettings } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { PROBLEMS } from "./index";

/** Answers that are fresh enough but dear, or cheap but late, must not pass. */
describe("found-43-fresh-or-cheap", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-43-fresh-or-cheap")!;
  const withLoader = (design: unknown, settings: { cores: number; runEverySeconds?: number }): Design => {
    const result = parseDesign(design);
    if (!result.ok) throw new Error(result.errors.join("\n"));
    const change = { runEverySeconds: 0, ...settings };
    const nodes = result.design.nodes.map((node) => (node.type === "worker" ? { ...node, ...change } : node));
    return { ...result.design, nodes };
  };
  /** The targets a loader misses in one phase, in any scenario. */
  const missed = (phase: number, settings: { cores: number; runEverySeconds?: number }) => {
    const phased = problemPhase(problem, phase);
    const check = checkDesign(withLoader(phased.referenceSolutions[0], settings), {
      scenarios: [phased.visibleScenario, ...phased.hiddenScenarios],
      seeds: [1],
      targets: phased.targets,
    });
    return [...new Set(check.scenarios.flatMap((s) => s.targets.filter((t) => !t.met).map((t) => t.metric)))];
  };

  it.each([
    ["a small loader that is always on", { cores: 6 }, ["monthlyCost"]],
    ["an even smaller one", { cores: 4 }, ["jobWaitMs"]],
    ["a run every minute, paying for every start", { cores: 16, runEverySeconds: 60 }, ["monthlyCost"]],
    ["a run every ten minutes", { cores: 16, runEverySeconds: 600 }, ["jobWaitMs"]],
    ["too few cores for a plane", { cores: 8, runEverySeconds: 300 }, ["jobWaitMs"]],
  ])("does not accept %s for the reports", (_, settings, targets) => {
    expect(missed(0, settings)).toEqual(targets);
  });

  it.each([
    ["a run every second", { cores: 50, runEverySeconds: 1 }],
    ["the cores that were enough before December", { cores: 36 }],
    ["cores for an ordinary December plane only", { cores: 40 }],
  ])("does not accept %s for the gate", (_, settings) => {
    expect(missed(1, settings)).toContain("jobWaitMs");
  });

  it("does not accept a design without the queue, in which no scan is ever loaded", () => {
    const { nodes, edges, ...rest } = withLoader(problem.referenceSolutions[0], { cores: 16 });
    const kept = nodes.filter((node) => node.id === "scanners" || node.id === "api");
    const design = { ...rest, nodes: kept, edges: edges.filter((edge) => edge.to === "api") };
    expect(ruleViolations(problem, design)).toEqual(["scans: is set by the problem and cannot be removed"]);
  });

  it("fixes how long a loader takes to start, for added ones too", () => {
    const design = withLoader(problem.referenceSolutions[0], { cores: 16, runEverySeconds: 300 });
    const nodes = design.nodes.map((node) =>
      node.type === "worker" ? { ...node, startupSeconds: 0 } : node,
    );
    expect(ruleViolations(problem, { ...design, nodes })).toHaveLength(1);
    expect(workSettings(problem, "worker")).toMatchObject({ startupSeconds: 20 });
  });
});
