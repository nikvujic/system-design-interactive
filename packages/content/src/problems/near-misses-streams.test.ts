import { checkDesign } from "@sdi/engine";
import { parseDesign, ruleViolations, workSettings } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { countedInWindows } from "../lessons/designs";
import { PROBLEMS } from "./index";

/** Answers that look right but leave out part of what the problem asks for must not pass. */
describe("found-42-votes-on-air", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-42-votes-on-air")!;
  type Options = NonNullable<Parameters<typeof countedInWindows>[0]>;
  const counted = (options: Options) => {
    const result = parseDesign(countedInWindows({ ...options, users: "viewers", stream: "votes" }));
    if (!result.ok) throw new Error(result.errors.join("\n"));
    return result.design;
  };
  const enough = { partitions: 12, cores: 12 };

  it.each([
    ["the average delay as the wait", { wait: 4, ...enough }, "An ordinary show"],
    ["a wait a little too short", { wait: 5, ...enough }, "An ordinary show"],
    ["a wait that takes all the time there is", { wait: 8, ...enough }, "An ordinary show"],
    ["too few partitions", { wait: 6, partitions: 8, cores: 12 }, "The final"],
    ["too few cores", { wait: 6, partitions: 12, cores: 8 }, "The final"],
  ])("is not passed with %s", (_, options: Options, failsIn) => {
    const check = checkDesign(counted(options), {
      scenarios: [problem.visibleScenario, ...problem.hiddenScenarios].filter(({ name }) => name === failsIn),
      seeds: problem.seeds,
      targets: problem.targets,
    });
    expect(check.passed).toBe(false);
  });

  it("fixes the length of a round and how late votes come, for added counters too", () => {
    const { nodes, edges } = counted({ wait: 6, ...enough });
    const changed = nodes.map((node) => {
      if (node.type === "worker") return { ...node, windowSeconds: 60 };
      return node.type === "clients" ? { ...node, lateShare: 0 } : node;
    });
    const design = { ...counted({}), nodes: changed, edges };
    expect(ruleViolations(problem, design)).toHaveLength(2);
    expect(workSettings(problem, "worker")).toMatchObject({ windowSeconds: 10 });
  });
});
