import { checkDesign } from "@sdi/engine";
import { parseDesign, parseScenario, ruleViolations, unreachedNodes } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { GLOSSARY, termsIn } from "../glossary";
import { testSteps } from "../steps.testing";
import { PROBLEMS } from "./index";

/**
 * Content validation: every problem must be solvable and must start unsolved. The starting design
 * misses its targets in the visible scenario, and every reference solution keeps to the problem's
 * rules and meets every target in every scenario with every seed.
 */
describe.each(PROBLEMS.map((problem) => [problem.id, problem] as const))("%s", (_id, problem) => {
  const scenarios = [problem.visibleScenario, ...problem.hiddenScenarios];

  it("has scenarios that fit its starting design", () => {
    for (const scenario of scenarios)
      expect(parseScenario(scenario, problem.startingDesign)).toMatchObject({ ok: true });
  });

  it("starts with a design that keeps to the rules but cannot run yet or misses the targets", () => {
    expect(ruleViolations(problem, problem.startingDesign)).toEqual([]);
    if (!parseDesign(problem.startingDesign).ok) return;
    const result = checkDesign(problem.startingDesign, {
      scenarios: [problem.visibleScenario],
      seeds: problem.seeds,
      targets: problem.targets,
    });
    expect(result.passed).toBe(false);
  });

  it.each(problem.referenceSolutions.map((design, i) => [i + 1, design] as const))(
    "is solved by reference solution %i",
    (_n, design) => {
      expect(ruleViolations(problem, design)).toEqual([]);
      expect(unreachedNodes(problem, design)).toEqual([]);
      const result = checkDesign(design, { scenarios, seeds: problem.seeds, targets: problem.targets });
      const missed = result.scenarios.flatMap((s) =>
        s.targets.filter((t) => !t.met).map((t) => `${s.name}: ${t.metric} ${t.value} (max ${t.max})`),
      );
      expect(missed).toEqual([]);
    },
  );
});

describe.each(
  PROBLEMS.filter((problem) => problem.guide.length > 0).map((problem) => [problem.id, problem] as const),
)("%s guide", (_id, problem) => {
  testSteps(problem.startingDesign, problem.guide, (design) => ruleViolations(problem, design));
});

describe("PROBLEMS", () => {
  it("only refers to glossary terms that exist", () => {
    for (const problem of PROBLEMS) {
      for (const text of [problem.story, problem.debrief, ...problem.hints]) {
        for (const id of termsIn(text)) expect(GLOSSARY, `${problem.id}: [[${id}]]`).toHaveProperty(id);
      }
    }
  });

  it("gives every problem its own id", () => {
    const ids = PROBLEMS.map((problem) => problem.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
