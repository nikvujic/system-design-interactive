import { checkDesign } from "@sdi/engine";
import type { Design, Problem } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { PROBLEMS } from "./index";

const problemOf = (id: string) => PROBLEMS.find((problem) => problem.id === id)!;

/** Whether the problem's first reference solution still passes with these settings changed, by node. */
function passes(problem: Problem, changes: Record<string, object>): boolean {
  const solution = problem.referenceSolutions[0]!;
  const nodes = solution.nodes.map((node) => ({ ...node, ...changes[node.id] })) as Design["nodes"];
  return checkDesign(
    { ...solution, nodes },
    {
      scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
      seeds: problem.seeds,
      targets: problem.targets,
    },
  ).passed;
}

describe("found-45-told-more-than-once", () => {
  const problem = problemOf("found-45-told-more-than-once");

  it.each([
    ["a failed booking that is not tried again", { events: { retries: 0 } }],
    ["a worker that only just keeps up", { booker: { cores: 55 } }],
    ["a worker that sends more than the warehouse accepts", { booker: { cores: 200 } }],
    ["more retries for the calls that are refused", { booker: { cores: 200 }, events: { retries: 10 } }],
  ])("is not passed with %s", (_, changes) => {
    expect(passes(problem, changes)).toBe(false);
  });
});

describe("found-46-three-drills", () => {
  const problem = problemOf("found-46-three-drills");

  it.each([
    ["no health checks", { lb: { healthCheckIntervalMs: 0 } }],
    ["slow health checks", { lb: { healthCheckIntervalMs: 5000 } }],
    ["pages that fail without reviews", { reviews: { onFailure: "fail_request" } }],
    [
      "a timeout without a breaker, which one server alone cannot afford",
      { reviews: { breakerFailures: 0 } },
    ],
    ["mails given up when the mailer is down", { mailer: { timeoutMs: 1000 } }],
  ])("is not passed with %s", (_, changes) => {
    expect(passes(problem, changes)).toBe(false);
  });

  it("is not passed when the checkout still waits for the mailer", () => {
    const solution = problem.referenceSolutions[0]!;
    const direct = {
      ...solution,
      nodes: solution.nodes.filter((node) => node.type !== "queue" && node.type !== "worker"),
      edges: [
        ...solution.edges.filter(
          (edge) => !["mails", "sender"].some((id) => edge.from === id || edge.to === id),
        ),
        { from: "checkout", to: "mailer" },
      ],
    };
    const { scenarios } = checkDesign(direct, {
      scenarios: [problem.visibleScenario],
      seeds: problem.seeds,
      targets: problem.targets,
    });
    expect(scenarios[0]!.targets.find((target) => target.metric === "errorRate")!.met).toBe(false);
  });
});
